// Data layer: the only module that talks to Supabase. Pages call these functions and never the
// client directly, so the backend can change without touching the UI.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';

// Pinned so a new release can never change the dashboard without a commit.
const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';

export const isConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
/** The address of the FBNEX MCP server, pasted into Claude, ChatGPT or another AI assistant. */
export const MCP_URL = 'https://mcp.fbnex.com';
/** The address own domains point to (an A record for the domain itself). */
export const SERVER_IP = '51.170.51.10';

let clientPromise = null;
async function client() {
  if (!isConfigured) throw new Error('Supabase is not configured');
  clientPromise ??= import(SUPABASE_JS).then(({ createClient }) => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  }));
  return clientPromise;
}

/** Turns a Supabase error into a message a user can act on. */
function fail(error) {
  if (!error) return;
  const known = {
    '23505': 'That name is already used. Choose another one.',
    '23514': 'Some of the values are not allowed. Check the fields and try again.',
    '42501': 'You do not have permission to do that.',
  };
  // Raw Postgres wording gets a friendly sentence; messages FBNEX writes itself (such as
  // "Publishing is paused for your account") are already meant for people and shown as they are.
  const technical = /permission denied|violates|duplicate key|row-level security|invalid input/i.test(error.message ?? '');
  const message = (technical || !error.message) ? (known[error.code] || error.message) : error.message;
  const err = new Error(message || 'Something went wrong. Try again.');
  err.code = error.code; // kept so a page can react to a specific case, such as email_not_confirmed
  throw err;
}

/* ------------------------------------------------------------ auth */

export async function getSession() {
  const sb = await client();
  const { data, error } = await sb.auth.getSession();
  fail(error);
  return data.session;
}

/* ------------------------------------------------------------ apps connected with OAuth (the FBNEX MCP) */

/** What an app asking to connect wants: { client: { name }, redirect_uri, scope } or { redirect_url } if already allowed. */
export async function oauthRequest(authorizationId) {
  const sb = await client();
  const { data, error } = await sb.auth.oauth.getAuthorizationDetails(authorizationId);
  fail(error);
  return data;
}

/** Answers an app's request; returns the address to send the browser back to. */
export async function oauthAnswer(authorizationId, approve) {
  const sb = await client();
  const answer = approve ? sb.auth.oauth.approveAuthorization : sb.auth.oauth.denyAuthorization;
  const { data, error } = await answer(authorizationId, { skipBrowserRedirect: true });
  fail(error);
  return data?.redirect_url ?? null;
}

/** Apps the customer allowed (Claude, ChatGPT…): [{ client_id, client_name, created_at }]. */
export async function connectedApps() {
  const sb = await client();
  const { data, error } = await sb.auth.oauth.listGrants();
  fail(error);
  return data ?? [];
}

/** Disconnects an app: its tokens stop working. */
export async function disconnectApp(clientId) {
  const sb = await client();
  const { error } = await sb.auth.oauth.revokeGrant({ clientId });
  fail(error);
}

/** Which social sign-in providers are switched on in Supabase Auth, such as { github: true, google: false }. */
export async function socialProviders() {
  if (!isConfigured) return {};
  // The public key goes in the query (it is public anyway), so the browser needs no CORS preflight.
  const res = await fetch(`${SUPABASE_URL}/auth/v1/settings?apikey=${encodeURIComponent(SUPABASE_ANON_KEY)}`);
  if (!res.ok) return {};
  return (await res.json()).external ?? {};
}

/** Leaves for GitHub or Google; they send the user back to returnTo, signed in. */
export async function signInWithProvider(provider, returnTo) {
  const sb = await client();
  const { error } = await sb.auth.signInWithOAuth({ provider, options: { redirectTo: returnTo } });
  fail(error);
}

export async function onAuthChange(callback) {
  const sb = await client();
  return sb.auth.onAuthStateChange((event, session) => callback(event, session));
}

export async function signIn(email, password) {
  const sb = await client();
  const { error } = await sb.auth.signInWithPassword({ email, password });
  fail(error);
}

/** Returns true when Supabase asks the user to confirm their email first. */
export async function signUp(email, password, displayName) {
  const sb = await client();
  const { data, error } = await sb.auth.signUp({
    email, password,
    options: { data: { display_name: displayName }, emailRedirectTo: new URL('./', location.href).href },
  });
  fail(error);
  return !data.session;
}

/** Sends the sign-up confirmation email again. */
export async function resendConfirmation(email) {
  const sb = await client();
  const { error } = await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: new URL('./', location.href).href } });
  fail(error);
}

export async function signOut() {
  const sb = await client();
  const { error } = await sb.auth.signOut();
  fail(error);
}

export async function sendPasswordReset(email) {
  const sb = await client();
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: new URL('auth.html#update-password', location.href).href });
  fail(error);
}

export async function updatePassword(password) {
  const sb = await client();
  const { error } = await sb.auth.updateUser({ password });
  fail(error);
}

/* ------------------------------------------------------------ profile */

export async function getProfile() {
  const sb = await client();
  const [{ data: profile, error }, { data: userData }] = await Promise.all([
    sb.from('profiles').select('id, display_name, created_at, can_deploy, service_limit, storage_limit_mb, is_admin, plan, trial_ends_at, memory_mb, database_limit, custom_domains, stripe_customer_id, plan_renews_at, static_ip').single(),
    sb.auth.getUser(),
  ]);
  fail(error);
  return { ...profile, email: userData.user?.email ?? '' };
}

export async function updateDisplayName(displayName) {
  const sb = await client();
  const { data: userData } = await sb.auth.getUser();
  const { error } = await sb.from('profiles').update({ display_name: displayName }).eq('id', userData.user.id);
  fail(error);
}

/* ------------------------------------------------------------ plans and billing */

/** Every plan with its price and limits (readable by anyone). */
export async function listPlans() {
  const sb = await client();
  const { data, error } = await sb.from('plans').select('id, name, price_cents, service_limit, storage_limit_mb, memory_mb, database_limit, custom_domains').order('sort');
  fail(error);
  return data ?? [];
}

/** Calls a billing Edge Function and returns the Stripe page to open; the function's own message on failure. */
async function billingPage(name, body) {
  const sb = await client();
  const { data, error } = await sb.functions.invoke(name, { body });
  if (error) {
    let message = error.message;
    try { message = (await error.context?.json())?.error || message; } catch { /* keep the generic message */ }
    throw new Error(message);
  }
  if (!data?.url) throw new Error('The payment page did not open. Try again in a moment.');
  return data.url;
}
/** Parts running against the plan's limits, and since when the account is over them (if it is). */
export async function myPlanUsage() {
  const sb = await client();
  const { data, error } = await sb.rpc('my_plan_usage');
  fail(error);
  return (Array.isArray(data) ? data[0] : data) ?? null;
}
/** The fixed outbound IP, when the account has the add-on (null otherwise). */
export async function myStaticIp() {
  const sb = await client();
  const { data, error } = await sb.rpc('my_static_ip');
  fail(error);
  return data ?? null;
}

export async function adminSetStaticIp(userId, on) {
  const sb = await client();
  const { error } = await sb.rpc('admin_set_static_ip', { p_user: userId, p_on: on });
  fail(error);
}
/** The account's payments from Stripe: subscriptions, the card on file and the invoices (null if unavailable). */
export async function billingSummary() {
  const sb = await client();
  const { data, error } = await sb.functions.invoke('billing-summary', { body: {} });
  if (error) return null;
  return data?.enabled ? data : null;
}
export const startCheckout = (plan, interval = 'month') => billingPage('billing-checkout', { plan, interval });
export const openBillingPortal = () => billingPage('billing-portal', {});

/** Administrators: memory reserved by running parts against the server's capacity. */
export async function adminServerCapacity() {
  const sb = await client();
  const { data, error } = await sb.rpc('admin_server_capacity');
  fail(error);
  return (Array.isArray(data) ? data[0] : data) ?? null;
}

export async function adminSetPlan(userId, plan) {
  const sb = await client();
  const { error } = await sb.rpc('admin_set_plan', { p_user: userId, p_plan: plan });
  fail(error);
}

/* ------------------------------------------------------------ GitHub App */

export async function startGitHubApp() {
  const sb = await client();
  const { data, error } = await sb.functions.invoke('github-app-start', { body: {} });
  fail(error);
  if (!data?.url) throw new Error('GitHub App installation URL was not returned.');
  return data.url;
}

export async function syncGitHubRepositories() {
  const sb = await client();
  const { data, error } = await sb.functions.invoke('github-app-repositories', { body: {} });
  fail(error);
  return data;
}

export async function listGitHubRepositories() {
  const sb = await client();
  const [{ data: installations, error: installationError }, { data: repositories, error: repositoryError }] =
    await Promise.all([
      sb.from('github_installations').select('installation_id, account_login, account_type, status').eq('status', 'active'),
      sb.from('github_repositories').select('repo_id, project_id, full_name, default_branch, private, selected').order('full_name'),
    ]);
  fail(installationError);
  fail(repositoryError);
  return { installations: installations ?? [], repositories: repositories ?? [] };
}

export async function selectGitHubRepository(repoId, selected, projectId = null) {
  const sb = await client();
  const { data, error } = await sb.functions.invoke('github-app-select', {
    body: { repo_id: repoId, selected, project_id: projectId },
  });
  fail(error);
  return data;
}

/* ------------------------------------------------------------ projects and services */

export async function listProjects() {
  const sb = await client();
  const { data, error } = await sb.from('projects')
    .select('id, name, description, created_at, updated_at, services(id, kind, status)')
    .order('created_at', { ascending: false });
  fail(error);
  return data;
}

export async function getProject(id) {
  const sb = await client();
  const { data, error } = await sb.from('projects')
    .select('id, name, description, created_at, services(id, name, kind, repository, root_dir, status, created_at)')
    .eq('id', id)
    .maybeSingle();
  fail(error);
  if (data) data.services.sort((a, b) => a.created_at.localeCompare(b.created_at));
  return data;
}

/**
 * What health.js needs to warn about a project's services: their recent deployments (newest first),
 * when their variables last changed, and the repositories the GitHub App sees (null when unreadable).
 */
export async function getProjectHealth(serviceIds) {
  if (!serviceIds.length) return { deployments: {}, variables: {}, repositories: null };
  const sb = await client();
  const settle = (q) => Promise.resolve(q).catch((error) => ({ data: null, error }));
  const [deps, vars, repos] = await Promise.all([
    settle(sb.from('deployments').select('service_id, status, commit_sha, created_at').in('service_id', serviceIds).order('created_at', { ascending: false }).limit(200)),
    settle(sb.from('service_variables').select('service_id, managed, created_at, updated_at').in('service_id', serviceIds)),
    settle(sb.from('github_repositories').select('full_name, selected')),
  ]);
  const group = (rows) => (rows ?? []).reduce((acc, r) => ((acc[r.service_id] ??= []).push(r), acc), {});
  return { deployments: group(deps.data), variables: group(vars.data), repositories: repos.error ? null : repos.data ?? [] };
}

/**
 * Newest commit on the default branch of a public GitHub repository, or null (private, offline,
 * rate limited). Cached for ten minutes in the tab, so the 60 calls an hour GitHub allows suffice.
 */
export async function githubHead(fullName) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(fullName ?? '')) return null;
  const key = `gh-head:${fullName.toLowerCase()}`;
  try {
    const hit = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (hit && Date.now() - hit.at < 600_000) return hit.sha;
  } catch { /* storage blocked */ }
  let sha = null;
  try {
    const r = await fetch(`https://api.github.com/repos/${fullName}/commits/HEAD`, { headers: { Accept: 'application/vnd.github.sha' }, signal: AbortSignal.timeout(4000) });
    if (r.ok) sha = (await r.text()).trim();
    if (sha && !/^[0-9a-f]{40}$/i.test(sha)) sha = null;
  } catch { /* offline or blocked */ }
  try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), sha })); } catch { /* ignore */ }
  return sha;
}

export async function createProject({ name, description }) {
  const sb = await client();
  const { data, error } = await sb.from('projects').insert({ name, description }).select('id').single();
  fail(error);
  return data.id;
}

export async function updateProject(id, { name, description }) {
  const sb = await client();
  const { error } = await sb.from('projects').update({ name, description }).eq('id', id);
  fail(error);
}

export async function deleteProject(id) {
  const sb = await client();
  const { error } = await sb.from('projects').delete().eq('id', id);
  fail(error);
}

export async function createService(projectId, { name, kind, repository, rootDir }) {
  const sb = await client();
  const row = { project_id: projectId, name, kind, repository: repository || null };
  if (rootDir) row.root_dir = rootDir; // the folder of the repository the app is built from
  const { error } = await sb.from('services').insert(row);
  fail(error);
}

export async function deleteService(id) {
  const sb = await client();
  const { error } = await sb.from('services').delete().eq('id', id);
  fail(error);
}

/** Databases are services of kind postgres or redis, across all projects. */
export async function listDatabases() {
  const sb = await client();
  const { data, error } = await sb.from('services')
    .select('id, name, kind, status, created_at, project:projects(id, name)')
    .in('kind', ['postgres', 'redis'])
    .order('created_at', { ascending: false });
  fail(error);
  return data;
}

/* ------------------------------------------------------------ deployments and activity */

export async function listDeployments(limit = 50) {
  const sb = await client();
  const { data, error } = await sb.from('deployments')
    .select('id, status, commit_sha, commit_message, url, error, created_at, finished_at, service:services(id, name, project:projects(id, name))')
    .order('created_at', { ascending: false })
    .limit(limit);
  fail(error);
  return data;
}

export async function getDeployment(id) {
  const sb = await client();
  const { data, error } = await sb.from('deployments')
    .select('id, status, commit_sha, commit_message, url, error, created_at, finished_at, service:services(id, name, project:projects(id, name))')
    .eq('id', id)
    .maybeSingle();
  fail(error);
  return data;
}

/** Log lines of one deployment, oldest first (the newest `limit` lines). */
export async function listDeploymentLogs(deploymentId, limit = 1000) {
  const sb = await client();
  const { data, error } = await sb.from('deployment_logs')
    .select('id, stream, line, created_at')
    .eq('deployment_id', deploymentId)
    .order('id', { ascending: false })
    .limit(limit);
  fail(error);
  return data.reverse();
}

/* ------------------------------------------------------------ runtime: variables, metrics, domains */

/** Variables of one service: the owner's own and, for databases, the managed connection URL. */
export async function listVariables(serviceId) {
  const sb = await client();
  const { data, error } = await sb.from('service_variables')
    .select('id, key, value, managed, service_id')
    .eq('service_id', serviceId)
    .order('key', { ascending: true });
  fail(error);
  return data;
}

export async function addVariable(serviceId, { key, value }) {
  const sb = await client();
  const { error } = await sb.from('service_variables').insert({ service_id: serviceId, key, value });
  fail(error);
}

/** Variables that hold an external database (Neon, PlanetScale, MongoDB, Redis, Turso, Firebase…). */
export const EXTERNAL_DB_KEYS = ['DATABASE_URL', 'MONGODB_URI', 'REDIS_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'FIREBASE_SERVICE_ACCOUNT'];

/** External databases: the owner's own database variables on each of their sites. */
export async function listExternalDatabases() {
  const sb = await client();
  const { data, error } = await sb.from('service_variables')
    .select('id, key, value, service_id')
    .in('key', EXTERNAL_DB_KEYS)
    .eq('managed', false);
  fail(error);
  return data;
}

/** Connects (or replaces) a site's external database: sets each given variable, e.g. { MONGODB_URI: '…' }. */
export const setExternalDatabase = (serviceId, entries) => setVariables(serviceId, entries);

/** Sets several of a service's own variables at once (a pasted .env): updates the ones that exist, adds the rest. */
export async function setVariables(serviceId, entries) {
  const sb = await client();
  const keys = Object.keys(entries);
  const { data: existing, error: readError } = await sb.from('service_variables')
    .select('id, key').eq('service_id', serviceId).in('key', keys).eq('managed', false);
  fail(readError);
  for (const [key, value] of Object.entries(entries)) {
    const found = existing?.find((v) => v.key === key);
    const { error } = found
      ? await sb.from('service_variables').update({ value }).eq('id', found.id)
      : await sb.from('service_variables').insert({ service_id: serviceId, key, value });
    fail(error);
  }
}

export async function deleteVariable(id) {
  const sb = await client();
  const { error } = await sb.from('service_variables').delete().eq('id', id);
  fail(error);
}

/** The newest CPU and memory sample of each given service. */
export async function latestMetrics(serviceIds) {
  if (!serviceIds.length) return {};
  const sb = await client();
  const { data, error } = await sb.from('service_metrics')
    .select('service_id, cpu_percent, memory_bytes, memory_limit_bytes, restarts, created_at')
    .in('service_id', serviceIds)
    .order('created_at', { ascending: false })
    .limit(serviceIds.length * 4);
  fail(error);
  const latest = {};
  for (const m of data) latest[m.service_id] ??= m;
  return latest;
}

export async function listDomains() {
  const sb = await client();
  const { data, error } = await sb.from('domains')
    .select('id, hostname, status, last_error, created_at, verified_at, verification_token, service:services(id, name, project:projects(id, name))')
    .order('created_at', { ascending: false });
  fail(error);
  return data;
}

export async function addDomain(serviceId, hostname) {
  const sb = await client();
  const { error } = await sb.from('domains').insert({ service_id: serviceId, hostname: hostname.toLowerCase() });
  fail(error);
}

export async function deleteDomain(id) {
  const sb = await client();
  const { error } = await sb.from('domains').delete().eq('id', id);
  fail(error);
}

/** The user's sites (web services) with their public address, newest first. */
export async function listSites() {
  const sb = await client();
  const { data, error } = await sb.from('services')
    .select('id, name, slug, status, repository, created_at, project:projects(id, name), deployments(url, status, created_at)')
    .eq('kind', 'web')
    .order('created_at', { ascending: false });
  fail(error);
  return data.map((s) => {
    const deployments = (s.deployments ?? []).sort((a, b) => b.created_at.localeCompare(a.created_at));
    return { ...s, url: deployments.find((d) => d.status === 'live')?.url ?? null };
  });
}

/** The newest backup of each given database. */
export async function latestBackups(serviceIds) {
  if (!serviceIds.length) return {};
  const sb = await client();
  const { data, error } = await sb.from('database_backups')
    .select('id, service_id, path, size_bytes, created_at')
    .in('service_id', serviceIds)
    .order('created_at', { ascending: false })
    .limit(serviceIds.length * 8);
  fail(error);
  const latest = {};
  for (const b of data) latest[b.service_id] ??= b;
  return latest;
}

/** A download link for a backup file, valid for one minute. */
export async function backupDownloadUrl(path) {
  const sb = await client();
  const { data, error } = await sb.storage.from('backups').createSignedUrl(path, 60, { download: true });
  fail(error);
  return data.signedUrl;
}

/** Web services with the address of their live deployment (the CNAME target for a domain). */
export async function listWebServices() {
  const sb = await client();
  const { data, error } = await sb.from('services')
    .select('id, name, project:projects(id, name), deployments(url, status)')
    .eq('kind', 'web')
    .order('created_at', { ascending: true });
  fail(error);
  return data.map((s) => ({ ...s, url: (s.deployments ?? []).find((d) => d.status === 'live')?.url ?? null }));
}

/** A project with a free name: "shop", then "shop-2", "shop-3"... */
export async function createProjectWithFreeName(name, description) {
  for (let i = 1; i <= 20; i += 1) {
    const candidate = i === 1 ? name : `${name}-${i}`;
    try {
      return { id: await createProject({ name: candidate, description }), name: candidate };
    } catch (error) {
      if (error.code !== '23505') throw error;
    }
  }
  throw new Error('Choose another name for the site.');
}

/** A service with its newest deployment, for the publishing progress page. */
export async function getServiceProgress(serviceId) {
  const sb = await client();
  const { data, error } = await sb.from('services')
    .select('id, name, status, project_id, repository, deployments(id, status, url, error, created_at)')
    .eq('id', serviceId)
    .maybeSingle();
  fail(error);
  if (!data) return null;
  const deployments = (data.deployments ?? []).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { ...data, deployment: deployments[0] ?? null };
}

/** Puts a ZIP of the site's files in the private uploads bucket, under the site's folder. */
export async function uploadSiteFiles(serviceId, blob) {
  const sb = await client();
  const path = `${serviceId}/site-${Date.now()}.zip`;
  const { error } = await sb.storage.from('uploads').upload(path, blob, { contentType: 'application/zip', upsert: false });
  fail(error);
  return path;
}

/** Queues a deployment of uploaded files. */
export async function requestUploadDeploy(serviceId, path) {
  const sb = await client();
  const { data, error } = await sb.rpc('request_upload_deploy', { p_service: serviceId, p_path: path });
  fail(error);
  return data;
}

/** Uploaded files this account keeps, against its limit. */
export async function myStorage() {
  const sb = await client();
  const { data, error } = await sb.rpc('my_storage');
  fail(error);
  return Array.isArray(data) ? data[0] : data;
}

/** Administrators: every account, whether it may deploy, and how much it uses. */
export async function adminAccounts() {
  const sb = await client();
  const { data, error } = await sb.rpc('admin_accounts');
  fail(error);
  return data ?? [];
}

/** Administrators: every site of every account, with its owner and public address. */
export async function adminSites() {
  const sb = await client();
  const { data, error } = await sb.rpc('admin_sites');
  fail(error);
  return data ?? [];
}

export async function adminRemoveService(serviceId) {
  const sb = await client();
  const { error } = await sb.rpc('admin_remove_service', { p_service: serviceId });
  fail(error);
}

export async function adminSetLimits(userId, services, storageMb) {
  const sb = await client();
  const { error } = await sb.rpc('admin_set_limits', { p_user: userId, p_services: services, p_storage_mb: storageMb });
  fail(error);
}

/** Administrators: every help request, open ones first. */
export async function adminSupport() {
  const sb = await client();
  const { data, error } = await sb.rpc('admin_support_requests');
  fail(error);
  return data ?? [];
}

export async function adminAnswerSupport(requestId, reply, close) {
  const sb = await client();
  const { error } = await sb.rpc('admin_answer_support', { p_request: requestId, p_reply: reply, p_close: close });
  fail(error);
}

/** The signed-in person's own help requests, newest first. */
export async function mySupport() {
  const sb = await client();
  const { data, error } = await sb.from('support_requests').select('id, subject, message, status, reply, assistant_reply, assistant_at, created_at').order('created_at', { ascending: false });
  fail(error);
  return data ?? [];
}

export async function askSupport(subject, message) {
  const sb = await client();
  const { error } = await sb.from('support_requests').insert({ subject, message });
  fail(error);
}

export async function adminSetDeployAccess(userId, allowed) {
  const sb = await client();
  const { error } = await sb.rpc('admin_set_deploy_access', { p_user: userId, p_allowed: allowed });
  fail(error);
}

/** Queues a deployment of the service from the latest commit of its repository. */
export async function requestDeploy(serviceId) {
  const sb = await client();
  const { data, error } = await sb.rpc('request_deploy', { p_service: serviceId });
  fail(error);
  return data;
}

/** Queues a new deployment of the commit an earlier deployment ran. */
export async function requestRollback(deploymentId) {
  const sb = await client();
  const { data, error } = await sb.rpc('request_rollback', { p_deployment: deploymentId });
  fail(error);
  return data;
}

export async function listActivity(limit = 20) {
  const sb = await client();
  const { data, error } = await sb.from('activity')
    .select('id, kind, action, subject, project_id, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  fail(error);
  return data;
}

/** Counts for the overview metrics. */
export async function getOverviewCounts() {
  const sb = await client();
  const count = async (query) => { const { count: n, error } = await query; fail(error); return n ?? 0; };
  const [projects, deployments, activeServices] = await Promise.all([
    count(sb.from('projects').select('id', { count: 'exact', head: true })),
    count(sb.from('deployments').select('id', { count: 'exact', head: true })),
    count(sb.from('services').select('id', { count: 'exact', head: true }).eq('status', 'running')),
  ]);
  return { projects, deployments, activeServices };
}
