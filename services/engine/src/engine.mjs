// The FBNEX Cloud Engine: claims queued deployments, builds each one into a container image,
// starts it, checks its health, switches traffic to it and only then stops the previous one.
// A deployment that fails leaves the previous one serving (zero-downtime, automatic rollback).
import { mkdtempSync, rmSync, readFileSync, readdirSync, statSync, statfsSync, writeFileSync, mkdirSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { detectBuild, pickAppFolder, APP_PORT } from './detect.mjs';
import { createLogWriter } from './logs.mjs';
import { createRuntime, containerLimits, DATABASE_KINDS, envFile } from './runtime.mjs';
import { siteLiveEmail, deployFailedEmail } from './email.mjs';

const execFileP = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Windows ships bsdtar here; a GNU tar from Git Bash would read "C:\..." as a remote host.
const PYTHON = process.platform === 'win32' ? 'python' : 'python3';
// Uploaded sites: at most this much once unzipped, so a crafted ZIP cannot fill the disk.
const MAX_UNZIPPED_BYTES = 500 * 1024 * 1024;
const TAR = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

// Variables a front end reads while it is built; public by design, as they end up in the browser.
export const PUBLIC_BUILD_VAR = /^(VITE_|NEXT_PUBLIC_|REACT_APP_|PUBLIC_|NUXT_PUBLIC_|GATSBY_|EXPO_PUBLIC_|VUE_APP_)[A-Z0-9_]+$/;
/** Declares the build variables in a generated Dockerfile, so its RUN steps (npm run build) see them. */
export function withBuildArgs(dockerfile, keys) {
  if (!keys.length) return dockerfile;
  return dockerfile.replace(/^WORKDIR .*$/m, (line) => [line, ...keys.map((key) => `ARG ${key}`)].join('\n'));
}

// The first address of a service, and the base of its container names (stable forever).
export const legacyRoute = (service) => `${service.name}-${service.project_id.slice(0, 8)}`.toLowerCase();
// The public address: the site's unique name (https://<slug>.fbnex.com), like Netlify's site names.
export const routeFor = (service) => service.slug ?? legacyRoute(service);
// Databases keep one container (and its volume) across deployments; apps get one per deployment.
export const containerFor = (service, deploymentId) => (DATABASE_KINDS.includes(service.kind)
  ? `fbnex-db-${legacyRoute(service)}`
  : `fbnex-${legacyRoute(service)}-${deploymentId.slice(0, 8)}`);

/** Name candidates for a site: its service name, then name-2, name-3..., then name-<project>. */
export function slugCandidates(service) {
  const base = service.name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'site';
  const name = /^[a-z]/.test(base) ? base : `site-${base}`;
  return [name, ...Array.from({ length: 18 }, (_, i) => `${name}-${i + 2}`), legacyRoute(service)];
}

export function createEngine({ sb, docker, dockerStream, followLogs, github, proxy, config, mailer = null }) {
  const runtimeLogs = new Map(); // service id -> { stop }

  /** Emails the owner of a site (src/email.mjs); never fails a deployment. */
  async function notifyOwner(service, makeEmail) {
    if (!mailer?.enabled) return;
    try {
      const [owner] = await sb.rpc('owner_contact', { p_service: service.id });
      if (owner?.email) await mailer.send({ to: owner.email, ...makeEmail(owner) });
    } catch (error) {
      console.error(`[email] ${error.message}`);
    }
  }
  const runtime = createRuntime({ sb, docker, config, proxy, routeFor: legacyRoute });

  /** Gives a web service its public name on its first deployment; the database keeps names unique. */
  async function ensureSlug(service) {
    if (service.slug || service.kind !== 'web') return service;
    for (const candidate of slugCandidates(service)) {
      try {
        await sb.update('services', `id=eq.${service.id}&slug=is.null`, { slug: candidate });
        const [fresh] = await sb.select('services', `id=eq.${service.id}&select=slug`);
        if (fresh?.slug) return { ...service, slug: fresh.slug };
      } catch (error) {
        if (!/23505|23514|duplicate|check constraint|409|400/.test(error.message)) throw error;
      }
    }
    return service;
  }

  /** Routes both the public name and the first address of a web service to its container. */
  function routeService(service, port) {
    proxy.set(routeFor(service), port, service.id);
    proxy.set(legacyRoute(service), port, service.id);
  }

  const publicUrl = (route) => config.urlTemplate.replace('{route}', route);

  async function setDeployment(id, patch) {
    await sb.update('deployments', `id=eq.${id}`, patch);
  }

  async function setService(id, status) {
    await sb.update('services', `id=eq.${id}`, { status });
  }

  /** The repository a service builds from: its own field, or the repository selected for its project. */
  async function repositoryFor(service) {
    const selected = await sb.select('github_repositories', `project_id=eq.${service.project_id}&selected=eq.true&select=full_name,default_branch,installation_id,private`);
    if (service.repository) {
      const match = selected.find((r) => r.full_name.toLowerCase() === service.repository.toLowerCase());
      return match ?? { full_name: service.repository, default_branch: null, installation_id: null, private: false };
    }
    if (selected.length === 1) return selected[0];
    if (!selected.length) throw new Error('This service has no repository. Set one on the service, or select a repository for the project in Settings.');
    throw new Error('The project has several repositories; set the repository on the service.');
  }

  async function hostPort(container) {
    const out = await docker(['port', container, String(APP_PORT)]);
    const port = Number(out.split('\n')[0].split(':').pop());
    if (!port) throw new Error('The container did not publish its port.');
    return port;
  }

  async function running(container) {
    try { return (await docker(['inspect', '-f', '{{.State.Running}}', container])) === 'true'; } catch { return false; }
  }

  async function waitHealthy(service, container, log) {
    if (service.kind !== 'web') {
      await sleep(config.workerSettleMs);
      if (!(await running(container))) throw new Error('The worker stopped right after starting.');
      return null;
    }
    const port = await hostPort(container);
    const deadline = Date.now() + config.healthTimeoutMs;
    log.system(`Waiting for the service to answer on port ${APP_PORT} (PORT environment variable)...`);
    while (Date.now() < deadline) {
      if (!(await running(container))) throw new Error('The container stopped before it answered. Check the runtime logs above.');
      try {
        const response = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(5000), redirect: 'manual' });
        if (response.status < 500) { log.system(`Health check passed (HTTP ${response.status}).`); return port; }
      } catch { /* not listening yet */ }
      await sleep(config.healthIntervalMs);
    }
    throw new Error(`The service did not answer on port ${APP_PORT} within ${Math.round(config.healthTimeoutMs / 1000)} s. It must listen on 0.0.0.0 and the port in the PORT environment variable.`);
  }

  function attachRuntimeLogs(service, deploymentId, container) {
    runtimeLogs.get(service.id)?.stop();
    const writer = createLogWriter(sb, deploymentId, { limit: config.runtimeLogLimit });
    const follower = followLogs(container, (line) => writer.write('runtime', line));
    runtimeLogs.set(service.id, { stop: () => { follower.stop(); writer.flush(); } });
  }

  /** Files uploaded from the dashboard (a ZIP in the private "uploads" bucket), unpacked for the build. */
  async function fetchUpload(deployment, workDir, log) {
    log.system('Source: uploaded files');
    const zip = join(workDir, 'upload.zip');
    writeFileSync(zip, await sb.storageDownload('uploads', deployment.source_path));
    const size = Number((await execFileP(PYTHON, ['-c', 'import sys, zipfile; print(sum(i.file_size for i in zipfile.ZipFile(sys.argv[1]).infolist()))', zip], { windowsHide: true })).stdout);
    if (!(size > 0)) throw new Error('The uploaded ZIP is empty or damaged.');
    if (size > MAX_UNZIPPED_BYTES) throw new Error('The uploaded files are larger than 500 MB once unzipped.');
    const unpacked = join(workDir, 'src');
    mkdirSync(unpacked);
    // Python's extractor drops absolute paths and "..", so files cannot land outside the folder.
    await execFileP(PYTHON, ['-m', 'zipfile', '-e', zip, unpacked], { windowsHide: true });
    // A ZIP of a folder holds that folder; build from inside it.
    const entries = readdirSync(unpacked).filter((name) => name !== '__MACOSX');
    const context = entries.length === 1 && statSync(join(unpacked, entries[0])).isDirectory() ? join(unpacked, entries[0]) : unpacked;
    return { sha: `upload${deployment.id.replaceAll('-', '').slice(0, 6)}`, context };
  }

  async function fetchSource(deployment, service, workDir, log) {
    // A site published from uploaded files (no repository) is published again from its last upload,
    // for example after its variables or its database change.
    if (!deployment.source_path && !service.repository) {
      const [last] = await sb.select('deployments', `service_id=eq.${service.id}&source_path=not.is.null&select=source_path&order=created_at.desc&limit=1`);
      if (last?.source_path) {
        deployment.source_path = last.source_path;
        await setDeployment(deployment.id, { source_path: last.source_path });
      }
    }
    if (deployment.source_path) return fetchUpload(deployment, workDir, log);
    const repo = await repositoryFor(service);
    const token = await github.installationToken(repo.installation_id);
    const sha = deployment.commit_sha ?? await github.resolveCommit(repo.full_name, repo.default_branch ?? 'HEAD', token);
    if (!deployment.commit_sha) await setDeployment(deployment.id, { commit_sha: sha });
    log.system(`Source: ${repo.full_name} at ${sha.slice(0, 7)}`);
    const tarball = join(workDir, 'source.tar.gz');
    const context = join(workDir, 'src');
    mkdirSync(context);
    await github.downloadTarball(repo.full_name, sha, token, tarball);
    await execFileP(TAR, ['-xzf', tarball, '-C', context, '--strip-components=1'], { windowsHide: true });
    return { sha, context };
  }

  function readFrom(dir) {
    return (path) => {
      try { return statSync(join(dir, path)).isFile() ? readFileSync(join(dir, path), 'utf8') : null; } catch { return null; }
    };
  }

  /** The owner's plan and the memory their sites may use (profiles.memory_mb, or the engine default). */
  async function ownerPlan(service) {
    const [project] = await sb.select('projects', `id=eq.${service.project_id}&select=owner_id`);
    if (!project) return { plan: null, memory: config.memory };
    const [profile] = await sb.select('profiles', `id=eq.${project.owner_id}&select=plan,memory_mb`);
    return { plan: profile?.plan ?? null, memory: profile?.memory_mb ? `${profile.memory_mb}m` : config.memory };
  }

  async function deploy(deployment) {
    const log = createLogWriter(sb, deployment.id);
    const [found] = await sb.select('services', `id=eq.${deployment.service_id}&select=id,name,kind,repository,root_dir,project_id,status,slug`);
    if (!found) return;
    const service = await ensureSlug(found);
    const route = routeFor(service);
    const container = containerFor(service, deployment.id);
    const workDir = mkdtempSync(join(tmpdir(), 'fbnex-build-'));
    let started = false;
    try {
      log.system(`Deployment ${deployment.id.slice(0, 8)} of ${service.name} started.`);
      if (service.status !== 'running') await setService(service.id, 'building');
      if (DATABASE_KINDS.includes(service.kind)) {
        await runtime.provisionDatabase(service, container, log);
        started = true;
        attachRuntimeLogs(service, deployment.id, container);
        const previous = await sb.select('deployments', `service_id=eq.${service.id}&status=eq.live&id=neq.${deployment.id}&select=id`);
        for (const old of previous) await setDeployment(old.id, { status: 'superseded' });
        await setDeployment(deployment.id, { status: 'live', finished_at: new Date().toISOString(), error: null });
        await setService(service.id, 'running');
        return;
      }
      // A full disk would fail half-way through the build; refuse early with a clear reason.
      const disk = (config.diskStat ?? (() => statfsSync(tmpdir())))();
      if (disk.bavail / disk.blocks < (config.minFreeDisk ?? 0.1)) throw new Error('The server is low on disk space, so new builds are paused. The running services keep working.');
      const source = await fetchSource(deployment, service, workDir, log);
      const { sha } = source;
      // The app may sit in one folder of the repository (site/, frontend/…): build from there.
      let context = source.context;
      if (service.root_dir) {
        // The folder the owner chose; it must stay inside the repository, even through links.
        const base = realpathSync(context);
        const chosen = join(context, service.root_dir);
        const real = existsSync(chosen) ? realpathSync(chosen) : null;
        if (!real || !statSync(real).isDirectory() || !(real === base || real.startsWith(base + sep))) {
          throw new Error(`The folder ${service.root_dir}/ is not in the repository. Check the app folder of the site.`);
        }
        context = real;
        log.system(`Building from the folder ${service.root_dir}/, as set on the site.`);
      } else {
        const rootNames = readdirSync(context);
        const dirs = rootNames.filter((n) => !n.startsWith('.') && statSync(join(context, n)).isDirectory()).map((n) => ({ name: n, names: readdirSync(join(context, n)) }));
        const folder = pickAppFolder(rootNames, dirs);
        if (folder) { context = join(context, folder); log.system(`Building from the folder ${folder}/, where the app is.`); }
      }

      const plan = detectBuild(readFrom(context), readdirSync(context));
      log.system(plan.dockerfile ? `Detected a ${plan.runtime} application; using a generated Dockerfile.` : 'Using the Dockerfile in the repository.');
      const owner = await ownerPlan(service);
      // The Site plan (4 EUR) publishes simple sites only: HTML, CSS, images. Apps need Starter.
      if (owner.plan === 'site' && plan.runtime !== 'static') {
        throw new Error('The Site plan publishes simple sites (HTML, CSS and images). This one is an app, so it needs the Starter plan or above: change it on the Plans page.');
      }
      // Variables a front end reads while it is built (VITE_API_URL, NEXT_PUBLIC_…) reach the build,
      // like on Vercel and Netlify. Only these public names: they end up in the browser code anyway,
      // so a secret such as DATABASE_URL never goes into the build or the image.
      const variables = await runtime.variablesFor(service);
      const buildVars = Object.entries(variables).filter(([key]) => PUBLIC_BUILD_VAR.test(key));
      const dockerfile = plan.dockerfile ? join(workDir, 'Dockerfile.fbnex') : join(context, 'Dockerfile');
      if (plan.dockerfile) writeFileSync(dockerfile, withBuildArgs(plan.dockerfile, buildVars.map(([key]) => key)));
      if (buildVars.length) log.system(`Variables given to the build: ${buildVars.map(([key]) => key).sort().join(', ')}`);

      const image = `fbnex/${route}:${sha.slice(0, 12)}`;
      const buildArgs = buildVars.flatMap(([key, value]) => ['--build-arg', `${key}=${value}`]);
      const code = await dockerStream(['build', '--progress=plain', '-t', image, '--label', `fbnex.service=${service.id}`, ...buildArgs, '-f', dockerfile, context], (line) => log.write('build', line));
      if (code !== 0) throw new Error(`The build failed (exit code ${code}). See the build logs.`);

      await setDeployment(deployment.id, { status: 'deploying' });
      log.system('Starting the new container next to the current one...');
      const publish = service.kind === 'web' ? ['-p', `127.0.0.1::${APP_PORT}`] : [];
      const network = await runtime.ensureNetwork(service.project_id);
      // Variables go through a file, so their values never appear in the process list.
      const envPath = join(workDir, 'service.env');
      writeFileSync(envPath, envFile(variables), { mode: 0o600 });
      if (Object.keys(variables).length) log.system(`Environment variables: ${Object.keys(variables).sort().join(', ')}`);
      const memory = owner.memory;
      log.system(`Memory for this site: ${memory.replace(/m$/, ' MB')} (from the plan).`);
      await docker(['run', '-d', '--name', container,
        '--label', `fbnex.service=${service.id}`, '--label', `fbnex.deployment=${deployment.id}`,
        '--network', network, '--env-file', envPath,
        '-e', `PORT=${APP_PORT}`, ...containerLimits({ memory, cpus: config.cpus }),
        ...publish, image]);
      started = true;
      attachRuntimeLogs(service, deployment.id, container);

      const port = await waitHealthy(service, container, log);
      if (port) routeService(service, port);
      const url = port ? publicUrl(route) : null;

      // The first time a site goes live its owner gets an email; later versions do not.
      const earlier = await sb.select('deployments', `service_id=eq.${service.id}&status=in.(live,superseded)&id=neq.${deployment.id}&select=id`);
      // Traffic now goes to the new container; retire the previous deployments of this service.
      const previous = await sb.select('deployments', `service_id=eq.${service.id}&status=eq.live&id=neq.${deployment.id}&select=id`);
      for (const old of previous) {
        await setDeployment(old.id, { status: 'superseded' });
        await docker(['rm', '-f', containerFor(service, old.id)]).catch(() => {});
      }
      await setDeployment(deployment.id, { status: 'live', url, finished_at: new Date().toISOString(), error: null });
      await setService(service.id, 'running');
      log.system(url ? `Live at ${url}` : 'Worker is running.');
      if (url && !earlier.length) await notifyOwner(service, (owner) => siteLiveEmail({ name: owner.display_name, site: service.name, url }));
      await pruneImages(service, image);
    } catch (error) {
      log.system(`Deployment failed: ${error.message}`);
      if (started && !DATABASE_KINDS.includes(service.kind)) {
        runtimeLogs.get(service.id)?.stop();
        runtimeLogs.delete(service.id);
        await docker(['rm', '-f', container]).catch(() => {});
        await reattachLive(service);
      }
      await setDeployment(deployment.id, { status: 'failed', error: error.message.slice(0, 1000), finished_at: new Date().toISOString() });
      const live = await sb.select('deployments', `service_id=eq.${service.id}&status=eq.live&select=id`);
      await setService(service.id, live.length ? 'running' : 'failed');
      if (live.length) log.system('The previous deployment keeps serving traffic.');
      if (!DATABASE_KINDS.includes(service.kind)) {
        await notifyOwner(service, (owner) => deployFailedEmail({ name: owner.display_name, site: service.name, reason: error.message.slice(0, 300), deploymentId: deployment.id, stillLive: live.length > 0 }));
      }
    } finally {
      await log.flush();
      rmSync(workDir, { recursive: true, force: true });
    }
  }

  /** Follows the logs of the live deployment again after a failed attempt replaced the follower. */
  async function reattachLive(service) {
    const [live] = await sb.select('deployments', `service_id=eq.${service.id}&status=eq.live&select=id`);
    if (live) attachRuntimeLogs(service, live.id, containerFor(service, live.id));
  }

  /** Keeps the current image and the one before it (for a fast rollback); removes older ones. */
  async function pruneImages(service, current) {
    const out = await docker(['images', '--filter', `label=fbnex.service=${service.id}`, '--format', '{{.Repository}}:{{.Tag}}']).catch(() => '');
    const images = out.split('\n').filter(Boolean).filter((i) => i !== current);
    for (const image of images.slice(1)) await docker(['rmi', image]).catch(() => {});
  }

  /** After a restart: fail interrupted deployments and route traffic to the live containers again. */
  async function reconcile() {
    const interrupted = await sb.select('deployments', 'status=in.(building,deploying)&select=id,service_id');
    for (const d of interrupted) {
      await setDeployment(d.id, { status: 'failed', error: 'The engine stopped during this deployment.', finished_at: new Date().toISOString() });
      const leftovers = await docker(['ps', '-aq', '--filter', `label=fbnex.deployment=${d.id}`]).catch(() => '');
      for (const id of leftovers.split('\n').filter(Boolean)) await docker(['rm', '-f', id]).catch(() => {});
    }
    const live = await sb.select('deployments', 'status=eq.live&select=id,service:services(id,name,kind,project_id,slug)');
    for (const d of live) {
      if (!d.service) continue;
      const container = containerFor(d.service, d.id);
      if (!(await running(container))) await docker(['start', container]).catch(() => {});
      if (!(await running(container))) {
        await setDeployment(d.id, { status: 'failed', error: 'The container was gone when the engine started.' });
        await setService(d.service.id, 'failed');
        continue;
      }
      if (d.service.kind === 'web') {
        // Sites live before they had a public name get one now, and their address follows the template.
        const service = await ensureSlug(d.service);
        routeService(service, await hostPort(container));
        await setDeployment(d.id, { url: publicUrl(routeFor(service)) });
      }
      attachRuntimeLogs(d.service, d.id, container);
    }
    return { interrupted: interrupted.length, live: live.length };
  }

  /** Claims and deploys one queued deployment; returns false when the queue is empty. */
  async function tick() {
    const [deployment] = await sb.rpc('claim_next_deployment');
    if (!deployment) return false;
    await deploy(deployment);
    return true;
  }

  function stop() {
    for (const follower of runtimeLogs.values()) follower.stop();
    runtimeLogs.clear();
  }

  return { tick, reconcile, deploy, stop, runtime };
}
