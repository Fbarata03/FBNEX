// Pages of the dashboard. Each renders in one of two modes:
// - preview: Supabase is not configured; honest empty states, nothing is stored.
// - live: signed in; real data read through api.js, protected by row level security.
// Runtime state (deployments, running services, logs) is written only by the FBNEX Cloud Engine
// (services/engine), so the dashboard never claims a service is running when it is not.
import { icon } from './icons.js';
import { Badge, Button, Card, EmptyState, Field, PageHeader, PreviewBanner, Tabs, escapeHtml } from './components.js';
import * as api from './api.js';
import { lang } from './i18n.js';
import { serviceAlerts, autoUpdateState, explainLogs } from './health.js';

/** Sidebar entries, in order. `path` is the hash route. */
export const NAV_GROUPS = [
  { label: 'Main', items: [
    { path: 'overview', label: 'Overview', iconName: 'overview' },
    { path: 'projects', label: 'Projects', iconName: 'projects' },
    { path: 'deployments', label: 'Deployments', iconName: 'deployments' },
  ] },
  { label: 'Resources', items: [
    { path: 'databases', label: 'Databases', iconName: 'databases' },
    { path: 'domains', label: 'Domains', iconName: 'domains' },
    { path: 'logs', label: 'Logs', iconName: 'logs' },
  ] },
  { label: 'Account', items: [
    { path: 'plans', label: 'Plans', iconName: 'card' },
    { path: 'settings', label: 'Settings', iconName: 'settings' },
    { path: 'support', label: 'Help', iconName: 'help' },
    { path: 'docs', label: 'Documentation', iconName: 'book' },
  ] },
];
/** Every page in one list (the search palette); "Publish a site" first. */
export const NAV_ITEMS = [{ path: 'new', label: 'Publish a site', iconName: 'plus' }, ...NAV_GROUPS.flatMap((g) => g.items)];

export const SERVICE_KINDS = [
  { id: 'web', label: 'Web service' },
  { id: 'worker', label: 'Background worker' },
  { id: 'cron', label: 'Cron job' },
  { id: 'postgres', label: 'PostgreSQL database' },
  { id: 'redis', label: 'Redis' },
];
const kindLabel = (id) => SERVICE_KINDS.find((k) => k.id === id)?.label ?? id;

const SERVICE_STATUS = {
  not_deployed: ['Not deployed', 'neutral'], queued: ['Queued', 'warning'], building: ['Building', 'warning'],
  running: ['Running', 'success'], failed: ['Failed', 'danger'], stopped: ['Stopped', 'neutral'],
};
const DEPLOY_STATUS = {
  queued: ['Queued', 'warning'], building: ['Building', 'warning'], deploying: ['Deploying', 'warning'], live: ['Live', 'success'],
  failed: ['Failed', 'danger'], cancelled: ['Cancelled', 'neutral'], superseded: ['Replaced', 'neutral'],
};
const IN_PROGRESS = ['queued', 'building', 'deploying'];
const DEPLOYABLE = ['web', 'worker', 'postgres', 'redis'];
const DATABASES = ['postgres', 'redis'];

/** "52 MB", "1.2 GB": memory for the service rows. */
export function formatBytes(n) {
  if (!n) return '0 MB';
  return n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.round(n / 1024 ** 2)} MB`;
}
/** One line of usage under a running service: CPU, memory against its limit, restarts. */
function usageLine(m) {
  if (!m || Date.now() - new Date(m.created_at).getTime() > 5 * 60_000) return '';
  const limit = m.memory_limit_bytes ? ` / ${formatBytes(m.memory_limit_bytes)}` : '';
  const restarts = m.restarts ? ` · ${m.restarts} restart${m.restarts === 1 ? '' : 's'}` : '';
  return `<br><span class="mono muted usage">CPU ${Number(m.cpu_percent).toFixed(1)}% · RAM ${formatBytes(m.memory_bytes)}${limit}${restarts}</span>`;
}
const statusBadge = (map, status) => { const [label, tone] = map[status] ?? [status, 'neutral']; return Badge(label, tone); };
// shop.com or loja.co.ao, not www.shop.com: the domain itself (same rule as the MCP's dnsRecords).
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'gv', 'it', 'nom']);
export function isApexDomain(hostname) {
  const labels = String(hostname).toLowerCase().split('.');
  return labels.length === 2 || (labels.length === 3 && SECOND_LEVEL.has(labels[1]) && labels[2].length === 2);
}

/** "3 min ago", "2 h ago", "4 Dec": short relative time for lists. */
export function timeAgo(iso) {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)} d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
const timeTag = (iso) => `<time datetime="${escapeHtml(iso)}" title="${escapeHtml(new Date(iso).toLocaleString('en-GB'))}">${timeAgo(iso)}</time>`;

const createProjectButton = (size = '') => Button({ label: 'Create New Project', iconName: 'plus', action: 'create-project', size });
const publishButton = () => Button({ label: 'Publish a site', variant: 'primary', iconName: 'rocket', href: '#/new' });
const docsLink = `<a class="link" href="#/docs">${icon('book', 'sm')}Documentation</a>`;
const ENGINE_NOTE = 'Web services and workers are built and run in containers by the FBNEX Cloud Engine: push to the repository, or press Deploy. PostgreSQL and Redis are created with Provision and reachable only from the services of this project, through DATABASE_URL and REDIS_URL.';

/* ------------------------------------------------------------ activity */

export const ACTIVITY_TABS = [
  { id: 'all', label: 'All', empty: 'Deployments, project changes and system events will be listed here as they happen.' },
  { id: 'deployment', label: 'Deployments', empty: 'Each build and release of your services will appear here once deployments are available.' },
  { id: 'project', label: 'Projects', empty: 'Projects you create, rename or delete will appear here.' },
  { id: 'system', label: 'System', empty: 'Platform notices, such as maintenance windows, will appear here.' },
];
const ACTIVITY_ICON = { project: 'projects', service: 'services', deployment: 'deployments', system: 'info' };
// Services get their own verbs so Portuguese can agree with "Parte" (feminine) and "Projeto" (masculine).
const ACTIVITY_VERB = {
  project: { created: 'created', updated: 'updated', deleted: 'deleted' },
  service: { created: 'added', updated: 'changed', deleted: 'removed' },
};
const activityVerb = (e) => ACTIVITY_VERB[e.kind]?.[e.action] ?? e.action;

/** The activity list for one tab. `events` is null in preview mode. */
export function activityPanel(tabId, events = null) {
  const tab = ACTIVITY_TABS.find((t) => t.id === tabId) || ACTIVITY_TABS[0];
  const visible = (events ?? []).filter((e) => tab.id === 'all' || e.kind === tab.id || (tab.id === 'project' && e.kind === 'service'));
  if (!visible.length) return EmptyState({ iconName: 'activity', title: 'No activity yet', text: tab.empty });
  return `<ul class="feed">${visible.map((e) => `<li class="feed__item">
      <span class="feed__icon">${icon(ACTIVITY_ICON[e.kind] ?? 'info', 'sm')}</span>
      <p><span class="feed__kind">${e.kind === 'service' ? 'Service' : e.kind === 'project' ? 'Project' : 'Event'}</span>
        <strong>${escapeHtml(e.subject)}</strong> <span class="feed__action">${escapeHtml(activityVerb(e))}</span></p>
      ${timeTag(e.created_at)}
    </li>`).join('')}</ul>
    <p class="feed__note">The last 90 days are kept. Nobody can edit or delete them, so you can always see who changed what.</p>`;
}

/* ------------------------------------------------------------ shared pieces */

/** The page title of the overview: who is here and the one main action. */
function overviewHead(name) {
  return `<header class="page-head">
    <div><h1 id="welcome-title">${name ? `Welcome back, ${escapeHtml(name)}` : 'Welcome to FBNEX'}</h1>
      <p>Deploy. Scale. Grow.</p></div>
    <div class="page-head__actions">${docsLink}</div>
  </header>`;
}

const projectsEmpty = () => EmptyState({
  iconName: 'rocket',
  title: 'Create your first project',
  text: 'A project holds the services of one application: its web app, workers and databases, with their deployments and domains.',
  // Secondary here: the page header already carries the one turquoise Create action.
  actions: Button({ label: 'Create project', iconName: 'plus', action: 'create-project' }) + Button({ label: 'Read the docs', variant: 'ghost', iconName: 'book', href: '#/docs' }),
});

function projectRows(projects) {
  return `<ul class="rows">${projects.map((p) => `<li>
      <a class="row-link" href="#/projects/${escapeHtml(p.id)}">
        <span class="row-link__icon">${icon('projects', 'sm')}</span>
        <span class="row-link__main"><strong>${escapeHtml(p.name)}</strong><span>${escapeHtml(p.description || 'No description')}</span></span>
        <span class="row-link__meta">${p.services.length} ${p.services.length === 1 ? 'service' : 'services'}</span>
        <span class="row-link__meta">${timeTag(p.created_at)}</span>
        ${icon('arrowRight', 'sm')}
      </a></li>`).join('')}</ul>`;
}

function activityCard(events) {
  return Card({
    title: 'Recent Activity',
    headerRight: Tabs({ id: 'activity', label: 'Filter activity', items: ACTIVITY_TABS, selected: 'all' }),
    body: `<div id="activity-panel" role="tabpanel" aria-labelledby="activity-tab-all">${activityPanel('all', events)}</div>`,
    bodyClass: '',
  });
}

/* ------------------------------------------------------------ pages */

/** The first thing on the overview: publish a site, from a folder dropped right here or a GitHub link. */
function publishBand(name = '') {
  const title = name ? `Put your first site online, ${escapeHtml(name.split(' ')[0])}` : 'Put your site online';
  return `<section class="publish-band launch" aria-labelledby="publish-band-title">
    <h2 id="publish-band-title" class="launch__title">${title}</h2>
    <form class="launch__box publish-band__link" data-form="wizard-repo" novalidate>
      <label class="sr-only" for="wizard-repo">Link of your GitHub repository</label>
      <input id="wizard-repo" name="repo" type="text" required autocomplete="off" placeholder="Paste the link of your GitHub repository" aria-describedby="wizard-repo-error">
      <div class="launch__bar"><span class="launch__hint">${icon('github', 'sm')}<span>GitHub</span></span><button class="btn btn--primary" type="submit">Publish</button></div>
      <small class="field__error" id="wizard-repo-error" hidden></small>
    </form>
    <div class="launch__cards">
      <div class="launch__card launch__card--drop publish-band__drop" data-dropzone>
        <p class="launch__card-title">${icon('rocket', 'sm')}<strong>Drop files to publish</strong></p>
        <p>Drop a folder or a .zip here, or <label class="link">choose a folder<input type="file" id="wizard-folder" webkitdirectory multiple hidden></label> or <label class="link">a ZIP file<input type="file" id="wizard-zip" accept=".zip,application/zip" hidden></label>.</p>
      </div>
      <a class="launch__card" href="#/settings"><p class="launch__card-title">${icon('github', 'sm')}<strong>Import from GitHub</strong></p><p>Connect your repository and publish on every push.</p></a>
      <a class="launch__card" href="#/docs"><p class="launch__card-title">${icon('book', 'sm')}<strong>Read the guide</strong></p><p>What runs on FBNEX, domains, databases and limits.</p></a>
    </div>
  </section>`;
}

const SITE_STATE = {
  running: ['Online', 'success'], queued: ['Publishing', 'warning'], building: ['Publishing', 'warning'],
  failed: ['Needs attention', 'danger'], not_deployed: ['Not published', 'neutral'], stopped: ['Stopped', 'neutral'],
};

/** Each site with its state and its public address, the link people care about. */
function siteRows(sites) {
  if (!sites.length) return '<p class="sites-empty">No sites yet.</p>';
  return `<ul class="sites">${sites.map((s) => {
    const [label, tone] = SITE_STATE[s.status] ?? [s.status, 'neutral'];
    const address = s.url
      ? `<a class="sites__url" href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.url.replace(/^https?:\/\//, ''))}${icon('arrowRight', 'sm')}</a>`
      : '<span class="muted">No address yet</span>';
    const busy = ['queued', 'building'].includes(s.status);
    const project = `#/projects/${escapeHtml(s.project?.id ?? '')}`;
    return `<li class="site-row">
      <span class="site-row__dot site-row__dot--${tone}" aria-hidden="true"></span>
      <div class="site-row__main"><a class="site-row__name" href="${project}">${escapeHtml(s.name)}</a>${address}</div>
      <span class="site-row__state">${Badge(label, tone)}</span>
      <a class="btn btn--ghost btn--sm" href="${busy ? `#/publishing/${escapeHtml(s.id)}` : project}">${busy ? 'Follow' : 'Manage'}</a>
    </li>`;
  }).join('')}</ul>`;
}

async function overview(ctx) {
  if (!ctx.live) {
    return `${PreviewBanner()}${overviewHead('')}${publishBand()}<div class="stack">${Card({ title: 'Your sites', body: siteRows([]) })}${activityCard(null)}</div>`;
  }
  const [sites, events, usage] = await Promise.all([api.listSites(), api.listActivity(20), api.myPlanUsage().catch(() => null)]);
  ctx.activity = events;
  ctx.refreshWhile = sites.some((x) => ['queued', 'building'].includes(x.status));
  const sitesCard = Card({
    title: 'Your sites',
    headerRight: sites.length ? `<a class="link" href="#/projects">All projects${icon('arrowRight', 'sm')}</a>` : '',
    body: siteRows(sites), bodyClass: '',
  });
  const who = customerProfile(ctx);
  const notice = (!viewAsPlan(ctx) && overLimitNotice(usage)) || accountStatus(who);
  const first = sites.length || canPublish(who) ? '' : firstSteps(who);
  const launch = canPublish(who) && !sites.length;
  return `${launch ? '' : overviewHead(ctx.profile?.display_name)}${notice}${first}${canPublish(who) ? publishBand(launch ? ctx.profile?.display_name : '') : ''}<div class="stack">${sites.length ? sitesCard : ''}${events.length ? activityCard(events) : ''}</div>`;
}

async function projectsPage(ctx) {
  const header = PageHeader({ title: 'Projects', description: 'Group the services of one application: web apps, workers and databases.', actions: createProjectButton() + publishButton() });
  if (!ctx.live) return header + Card({ body: EmptyState({ iconName: 'projects', title: 'No projects yet', text: 'Projects you create will be listed here with their services, environments and latest deployment.', actions: createProjectButton() }), bodyClass: '' });
  const projects = await api.listProjects();
  return header + Card({
    body: projects.length ? projectRows(projects) : EmptyState({ iconName: 'projects', title: 'No projects yet', text: 'Create a project, then add the services and databases of your application to it.', actions: createProjectButton() }),
    bodyClass: '',
  });
}

/** Warnings for each web service and worker of a project (health.js), with the service they concern. */
async function projectAlerts(services) {
  const apps = services.filter((s) => ['web', 'worker'].includes(s.kind));
  if (!apps.length) return [];
  const health = await api.getProjectHealth(apps.map((s) => s.id));
  const heads = await Promise.all(apps.map((s) => (s.repository && (health.deployments[s.id] ?? []).some((d) => d.status === 'live' && d.commit_sha) ? api.githubHead(s.repository) : null)));
  return apps.flatMap((s, i) => serviceAlerts({
    service: s, deployments: health.deployments[s.id] ?? [], variables: health.variables[s.id] ?? [],
    autoUpdates: autoUpdateState(s, health.repositories), githubHead: heads[i],
  }).map((a) => ({ ...a, service: s })));
}

function alertAction(a) {
  const s = a.service;
  if (a.action === 'deploy') return `<button class="btn btn--sm btn--primary" type="button" data-action="deploy-service" data-id="${escapeHtml(s.id)}" data-name="${escapeHtml(s.name)}">Publish now</button>`;
  if (a.action === 'auto-updates') return `<button class="btn btn--sm" type="button" data-action="auto-updates" data-repo="${escapeHtml(s.repository)}">Turn on automatic updates</button>`;
  return `<a class="btn btn--sm" href="#/settings">Connect GitHub</a>`;
}

function alertsCard(alerts) {
  if (!alerts.length) return '';
  return `<section class="service-alerts" aria-label="Needs your attention">
    <h2 class="service-alerts__title">${icon('info', 'sm')}<span>Needs your attention</span></h2>
    <ul>${alerts.map((a) => `<li class="service-alerts__item" data-alert="${escapeHtml(a.id)}">
      <div><strong>${escapeHtml(a.service.name)}</strong><p>${escapeHtml(a.text)}</p></div>${alertAction(a)}</li>`).join('')}</ul>
  </section>`;
}

async function projectDetail(ctx) {
  if (!ctx.live) return notFound();
  const project = await api.getProject(ctx.params.id);
  if (!project) return notFound('This project does not exist or belongs to another account.');
  const [metrics, alerts] = await Promise.all([
    api.latestMetrics(project.services.filter((s) => s.status === 'running').map((s) => s.id)).catch(() => ({})),
    projectAlerts(project.services).catch(() => []),
  ]);
  ctx.refreshWhile = project.services.some((s) => ['queued', 'building'].includes(s.status));
  ctx.title = project.name;
  const id = escapeHtml(project.id);
  const actions = `${Button({ label: 'Edit', iconName: 'settings', action: 'edit-project' })}
    ${Button({ label: 'Delete', iconName: 'close', action: 'delete-project', variant: 'danger' })}`;
  const services = project.services.length
    ? `<div class="table-wrap"><table class="table">
        <thead><tr><th scope="col">Service</th><th scope="col">Type</th><th scope="col">Repository</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${project.services.map((s) => `<tr>
          <td><strong>${escapeHtml(s.name)}</strong></td>
          <td>${escapeHtml(kindLabel(s.kind))}</td>
          <td>${s.repository ? `<span class="mono">${escapeHtml(s.repository)}${s.root_dir ? ` · ${escapeHtml(s.root_dir)}/` : ''}</span>` : '<span class="muted">None</span>'}</td>
          <td>${statusBadge(SERVICE_STATUS, s.status)}${s.status === 'running' ? usageLine(metrics[s.id]) : ''}</td>
          <td class="table__actions"><div class="btn-row btn-row--end">${DEPLOYABLE.includes(s.kind) ? `<button class="btn btn--sm" type="button" data-action="deploy-service" data-id="${escapeHtml(s.id)}" data-name="${escapeHtml(s.name)}">${DATABASES.includes(s.kind) ? (s.status === 'running' ? 'Restart' : 'Provision') : 'Deploy'}</button>` : ''}${s.kind === 'web' && !s.repository ? `<button class="btn btn--sm" type="button" data-action="upload-version" data-id="${escapeHtml(s.id)}" data-name="${escapeHtml(s.name)}">Upload a new version</button>` : ''}<button class="btn btn--ghost btn--sm" type="button" data-action="service-variables" data-id="${escapeHtml(s.id)}" data-name="${escapeHtml(s.name)}" data-kind="${escapeHtml(s.kind)}">Variables</button><button class="btn btn--ghost btn--sm" type="button" data-action="delete-service" data-id="${escapeHtml(s.id)}" data-name="${escapeHtml(s.name)}">Remove</button></div></td>
        </tr>`).join('')}</tbody></table></div>`
    : EmptyState({ iconName: 'services', title: 'No services yet', text: 'Add the parts of this application: a web service, a worker, a cron job or a database.', actions: Button({ label: 'Add service', variant: 'primary', iconName: 'plus', action: 'add-service' }) });
  return `<p class="back"><a class="link" href="#/projects">${icon('arrowRight', 'sm')}All projects</a></p>
    <div data-project-id="${id}" data-project-name="${escapeHtml(project.name)}" data-project-description="${escapeHtml(project.description)}">
    ${PageHeader({ title: project.name, description: project.description || 'No description', actions })}
    <div class="note" role="note">${icon('info', 'sm')}<span>${ENGINE_NOTE}</span></div>
    ${alertsCard(alerts)}
    ${Card({ title: 'Services', description: `${project.services.length} ${project.services.length === 1 ? 'service' : 'services'}`, headerRight: project.services.length ? Button({ label: 'Add service', variant: 'primary', iconName: 'plus', action: 'add-service' }) : '', body: services, bodyClass: '' })}
    </div>`;
}

/** The engine's error, said in words that point to what to do next. */
export function friendlyError(message = '') {
  if (/did not answer on port|stopped before it answered/.test(message)) return 'Your site started but did not answer. It must listen on 0.0.0.0 and on the port in the PORT variable.';
  if (/build failed/i.test(message)) return 'Preparing the code failed. Open what happened to see which step went wrong; often a missing file or dependency.';
  if (/Could not tell how to build/.test(message)) return 'Add a Dockerfile, or the usual file of your language: package.json (Node.js), requirements.txt (Python), go.mod (Go), composer.json (PHP), Gemfile (Ruby), pom.xml (Java), Cargo.toml (Rust), deno.json (Deno), a .csproj (.NET) or index.html.';
  if (/Downloading .*: (403|404)|GitHub \/repos/.test(message)) return 'FBNEX could not open this repository. Check the link; if it is private, connect GitHub in Settings first.';
  return message;
}

function deploymentStatus(d) {
  const link = d.status === 'live' && d.url ? `<br><a class="link mono" href="${escapeHtml(d.url)}" target="_blank" rel="noopener">${escapeHtml(d.url.replace(/^https?:\/\//, ''))}</a>` : '';
  const error = d.status === 'failed' && d.error ? `<br><span class="muted">${escapeHtml(friendlyError(d.error))}</span>` : '';
  return statusBadge(DEPLOY_STATUS, d.status) + link + error;
}

function deploymentCommit(d) {
  return `<strong>${escapeHtml(d.commit_message || 'Manual deployment')}</strong>${d.commit_sha ? `<br><span class="mono muted">${escapeHtml(d.commit_sha.slice(0, 7))}</span>` : ''}`;
}

function deploymentActions(d) {
  return `<div class="btn-row btn-row--end"><a class="btn btn--ghost btn--sm" href="#/logs/${escapeHtml(d.id)}">Logs</a>${d.status === 'superseded' && d.commit_sha ? `<button class="btn btn--sm" type="button" data-action="rollback" data-id="${escapeHtml(d.id)}" data-commit="${escapeHtml(d.commit_sha.slice(0, 7))}">Roll back</button>` : ''}</div>`;
}

/**
 * Deployments grouped by service, newest service first: a site deployed ten times is one row with
 * its newest deployment, and the earlier ones fold under it (where Roll back lives).
 */
export function groupDeployments(list) {
  const groups = new Map();
  for (const d of list) {
    const key = d.service?.id ?? `none:${d.id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(d);
  }
  return [...groups.values()];
}

async function deployments(ctx) {
  const header = PageHeader({ title: 'Deployments', description: 'Each site once, with its newest deployment. Earlier versions are folded under it.' });
  const empty = EmptyState({ iconName: 'deployments', title: 'No deployments yet', text: 'A deployment starts when you push to a connected repository, or when you press Deploy on a web service or worker in a project.', actions: Button({ label: 'Go to Projects', iconName: 'projects', href: '#/projects' }) });
  if (!ctx.live) return header + Card({ body: empty, bodyClass: '' });
  const list = await api.listDeployments(200);
  if (!list.length) return header + Card({ body: empty, bodyClass: '' });
  ctx.refreshWhile = list.some((d) => IN_PROGRESS.includes(d.status));
  const rows = groupDeployments(list).map(([latest, ...earlier]) => `<tr>
        <td>${deploymentCommit(latest)}</td>
        <td>${escapeHtml(latest.service?.name ?? '')}<br><span class="muted">${escapeHtml(latest.service?.project?.name ?? '')}</span></td>
        <td>${deploymentStatus(latest)}</td>
        <td>${timeTag(latest.created_at)}</td>
        <td class="table__actions">${deploymentActions(latest)}</td></tr>${earlier.length ? `
      <tr class="deploy-history-row"><td colspan="5"><details class="deploy-history">
        <summary>${earlier.length === 1 ? '1 earlier version' : `${earlier.length} earlier versions`}</summary>
        <ul class="deploy-history__list">${earlier.map((d) => `<li class="deploy-history__item">
          <div class="deploy-history__commit">${deploymentCommit(d)}</div>
          <div>${deploymentStatus(d)}</div>
          <div class="muted">${timeTag(d.created_at)}</div>
          ${deploymentActions(d)}</li>`).join('')}</ul></details></td></tr>` : ''}`).join('');
  return header + Card({ body: `<div class="table-wrap"><table class="table">
      <thead><tr><th scope="col">Latest version</th><th scope="col">Service</th><th scope="col">Status</th><th scope="col">Started</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${rows}</tbody></table></div>`, bodyClass: '' });
}

/**
 * Databases a customer can bring: the variable their code reads, the kind of address, and where to
 * copy it. Checked in app.js (databaseEntries) before anything is saved.
 */
export const DB_PROVIDERS = [
  { id: 'neon', name: 'Neon', key: 'DATABASE_URL', kind: 'postgres', how: 'In the Neon dashboard, press Connect and copy the connection string.' },
  { id: 'supabase', name: 'Supabase', key: 'DATABASE_URL', kind: 'postgres', how: 'In Connect, copy the Session pooler address, not the direct one.' },
  { id: 'postgres', name: 'Other PostgreSQL', key: 'DATABASE_URL', kind: 'postgres', how: 'An address that starts with postgres:// or postgresql://.' },
  { id: 'planetscale', name: 'PlanetScale', key: 'DATABASE_URL', kind: 'mysql', how: 'In Connect, create a password and copy the mysql:// address.' },
  { id: 'mysql', name: 'Other MySQL', key: 'DATABASE_URL', kind: 'mysql', how: 'An address that starts with mysql://.' },
  { id: 'mongodb', name: 'MongoDB Atlas', key: 'MONGODB_URI', kind: 'mongodb', how: 'In Connect, choose Drivers and copy the mongodb+srv:// address. In Network Access, allow 0.0.0.0/0 or your fixed IP.' },
  { id: 'redis', name: 'Redis (Upstash, Redis Cloud)', key: 'REDIS_URL', kind: 'redis', how: 'Copy the address that starts with rediss:// or redis://.' },
  { id: 'turso', name: 'Turso', key: 'TURSO_DATABASE_URL', kind: 'libsql', how: 'Copy the libsql:// address of the database and create a token for it.' },
  { id: 'firebase', name: 'Firebase', key: 'FIREBASE_SERVICE_ACCOUNT', kind: 'json', how: 'In Project settings, Service accounts, generate a private key and paste the whole JSON file.' },
];

/** What a saved database variable points at, for the list: provider and host, never a password. */
function externalDatabaseLabel(key, value) {
  if (key === 'FIREBASE_SERVICE_ACCOUNT') {
    try { return ['Firebase', `project ${JSON.parse(value).project_id}`]; } catch { return ['Firebase', 'service account']; }
  }
  let url = null;
  try { url = new URL(value); } catch { /* shown as not readable */ }
  const host = url ? `${url.hostname}${url.pathname && url.pathname !== '/' ? url.pathname : ''}` : 'Address not readable';
  const h = url?.hostname ?? '';
  if (key === 'MONGODB_URI') return ['MongoDB', host];
  if (key === 'REDIS_URL') return [/upstash\.io$/.test(h) ? 'Upstash Redis' : 'Redis', host];
  if (key === 'TURSO_DATABASE_URL') return ['Turso', host];
  if (/neon\.tech$/.test(h)) return ['Neon', host];
  if (/supabase\.(com|co)$/.test(h)) return ['Supabase', host];
  if (/psdb\.cloud$|planetscale/.test(h)) return ['PlanetScale', host];
  return [url?.protocol === 'mysql:' ? 'MySQL' : 'PostgreSQL', host];
}

/**
 * The fields for a database the customer brings: provider, where to copy the address, and the
 * address (a token for Turso, the JSON file for Firebase). `optional` adds "No" first, for the
 * publish assistant. app.js (showDatabaseProvider) shows the fields of the chosen provider.
 */
function externalDatabaseFields({ optional = false } = {}) {
  const first = DB_PROVIDERS[0];
  const off = optional ? ' hidden' : '';
  return `<div class="field"><label for="ext-db-provider">${optional ? 'Use your own database?' : 'Provider'}</label>
        <select id="ext-db-provider" name="provider" class="select" data-change="ext-db-provider">${optional ? '<option value="">No</option>' : ''}${DB_PROVIDERS.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')}</select></div>
      <p class="ext-db__hint" id="ext-db-how"${off}>${escapeHtml(first.how)}</p>
      <div class="field" data-ext-field="url"${off}><label for="ext-db-url">Connection address</label>
        <input id="ext-db-url" name="url" type="password" autocomplete="off" spellcheck="false" placeholder="postgresql://user:password@host/database" aria-describedby="ext-db-key-line ext-db-url-error">
        <small class="field__error" id="ext-db-url-error" hidden></small></div>
      <div class="field" data-ext-field="token" hidden><label for="ext-db-token">Auth token</label>
        <input id="ext-db-token" name="token" type="password" autocomplete="off" spellcheck="false" aria-describedby="ext-db-token-error">
        <small class="field__error" id="ext-db-token-error" hidden></small></div>
      <div class="field" data-ext-field="json" hidden><label for="ext-db-json">Service account (JSON)</label>
        <textarea id="ext-db-json" name="json" rows="5" spellcheck="false" autocomplete="off" placeholder="{ &quot;type&quot;: &quot;service_account&quot;, &quot;project_id&quot;: &quot;…&quot; }" aria-describedby="ext-db-json-error"></textarea>
        <small class="field__error" id="ext-db-json-error" hidden></small></div>
      <p class="muted ext-db__key" id="ext-db-key-line"${off}>Saved privately and never shown in full. Your code reads it as <span class="mono" id="ext-db-key">${first.key}</span>; your site is published again to use it.</p>`;
}

/** Your own database (Neon, PlanetScale, MongoDB, Redis, Turso, Firebase…): connect, see, disconnect. */
function externalDatabaseCard(sites, externals) {
  const byId = Object.fromEntries(sites.map((s) => [s.id, s]));
  const shown = externals.filter((x) => byId[x.service_id] && x.key !== 'TURSO_AUTH_TOKEN');
  const list = shown.length ? `<ul class="ext-db__list">${shown.map((x) => {
    const [provider, where] = externalDatabaseLabel(x.key, x.value);
    // Turso keeps its token in a second variable: disconnecting removes both.
    const ids = [x.id, ...(x.key === 'TURSO_DATABASE_URL' ? externals.filter((t) => t.service_id === x.service_id && t.key === 'TURSO_AUTH_TOKEN').map((t) => t.id) : [])].join(',');
    const site = byId[x.service_id].name;
    return `<li>
      <div><strong>${escapeHtml(site)}</strong> ${Badge(provider, 'neutral')} <span class="muted mono">${escapeHtml(x.key)}</span><br><span class="mono muted">${escapeHtml(where)}</span></div>
      <div class="btn-row btn-row--end"><button class="btn btn--sm" type="button" data-action="deploy-service" data-id="${escapeHtml(x.service_id)}" data-name="${escapeHtml(site)}">Publish again</button><button class="btn btn--ghost btn--sm" type="button" data-action="disconnect-external-db" data-ids="${escapeHtml(ids)}" data-service="${escapeHtml(x.service_id)}" data-name="${escapeHtml(site)}">Disconnect</button></div>
    </li>`;
  }).join('')}</ul>` : '';
  const form = sites.length ? `<form class="form-grid ext-db__form" data-form="external-db" novalidate>
      <div class="field"><label for="ext-db-site">Site</label>
        <select id="ext-db-site" name="service_id" class="select">${sites.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}${s.project?.name && s.project.name !== s.name ? ` (${escapeHtml(s.project.name)})` : ''}</option>`).join('')}</select></div>
      ${externalDatabaseFields()}
      <div class="btn-row"><button class="btn btn--primary" type="submit">${icon('databases', 'sm')}Connect and publish</button></div>
    </form>` : `<p class="muted">Publish a site first; then connect its database here, or choose it while you publish.</p>
      <ul class="ext-db__chips">${DB_PROVIDERS.map((p) => `<li>${escapeHtml(p.name)}</li>`).join('')}</ul>
      <div class="btn-row">${Button({ label: 'Publish a site', variant: 'primary', href: '#/new' })}</div>`;
  return Card({ title: 'Your own database', description: 'Neon, Supabase, PlanetScale, MongoDB, Redis, Turso, Firebase and more. It does not count towards the databases of your plan.', body: `<div class="ext-db">${list}${form}</div>` });
}

async function databases(ctx) {
  const header = PageHeader({ title: 'Databases', description: 'Managed PostgreSQL and Redis on the private network of your sites, or your own database from Neon, PlanetScale, MongoDB, Turso, Firebase or elsewhere.' });
  if (!ctx.live) return header + Card({ body: EmptyState({ iconName: 'databases', title: 'No databases yet', text: 'Databases are created inside a project. Create a project first, then add PostgreSQL or Redis to it.', actions: createProjectButton() }), bodyClass: '' });
  const [list, sites, externals] = await Promise.all([api.listDatabases(), api.listWebServices().catch(() => []), api.listExternalDatabases().catch(() => [])]);
  const external = externalDatabaseCard(sites, externals);
  if (!list.length) return header + external + Card({ title: 'Databases by FBNEX', body: EmptyState({ iconName: 'databases', title: 'No databases yet', text: 'Open a project and add a PostgreSQL or Redis service to it.', actions: Button({ label: 'Go to Projects', variant: 'primary', iconName: 'projects', href: '#/projects' }) }), bodyClass: '' });
  const metrics = await api.latestMetrics(list.filter((d) => d.status === 'running').map((d) => d.id)).catch(() => ({}));
  const backups = await api.latestBackups(list.map((d) => d.id)).catch(() => ({}));
  const backupCell = (d) => {
    const b = backups[d.id];
    if (!b) return `<span class="muted">${d.status === 'running' ? 'First backup within a day' : 'None'}</span>`;
    return `${timeTag(b.created_at)} <span class="muted">· ${formatBytes(b.size_bytes)}</span><br><button class="btn btn--ghost btn--sm" type="button" data-action="download-backup" data-path="${escapeHtml(b.path)}">Download</button>`;
  };
  const note = 'Backed up every day to private storage outside the server, kept 7 days. You can download a backup here; to restore one, ask on the Help page. Each database runs in its own container with a persistent volume, on the private network of its project. Services of that project receive its address as <span class="mono">DATABASE_URL</span> (PostgreSQL) or <span class="mono">REDIS_URL</span> (Redis); it is never reachable from the internet.';
  return header + external + `<div class="note" role="note">${icon('info', 'sm')}<span>${note}</span></div>` + Card({ title: 'Databases by FBNEX', body: `<div class="table-wrap"><table class="table">
      <thead><tr><th scope="col">Name</th><th scope="col">Engine</th><th scope="col">Project</th><th scope="col">Status</th><th scope="col">Last backup</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${list.map((d) => `<tr>
        <td><strong>${escapeHtml(d.name)}</strong></td><td>${escapeHtml(kindLabel(d.kind))}</td>
        <td><a class="link" href="#/projects/${escapeHtml(d.project?.id ?? '')}">${escapeHtml(d.project?.name ?? '')}</a></td>
        <td>${statusBadge(SERVICE_STATUS, d.status)}${d.status === 'running' ? usageLine(metrics[d.id]) : ''}</td>
        <td>${backupCell(d)}</td>
        <td class="table__actions"><div class="btn-row btn-row--end"><button class="btn btn--sm" type="button" data-action="deploy-service" data-id="${escapeHtml(d.id)}" data-name="${escapeHtml(d.name)}">${d.status === 'running' ? 'Restart' : 'Provision'}</button><button class="btn btn--ghost btn--sm" type="button" data-action="service-variables" data-id="${escapeHtml(d.id)}" data-name="${escapeHtml(d.name)}" data-kind="${escapeHtml(d.kind)}">Connection</button></div></td></tr>`).join('')}</tbody></table></div>`, bodyClass: '' });
}

async function domains(ctx) {
  const header = PageHeader({ title: 'Domains', description: 'Point your own domain at a web service. HTTPS certificates are issued and renewed automatically.', actions: ctx.live ? Button({ label: 'Add domain', variant: 'primary', iconName: 'plus', action: 'add-domain' }) : '' });
  if (!ctx.live) return header + Card({ body: EmptyState({ iconName: 'domains', title: 'No domains yet', text: 'Sign in, deploy a web service, then add a domain such as shop.example.com and point its DNS at the service.' }), bodyClass: '' });
  const [list, services] = await Promise.all([api.listDomains(), api.listWebServices()]);
  ctx.refreshWhile = list.some((d) => d.status === 'pending');
  const how = `<div class="note" role="note">${icon('info', 'sm')}<span>Where you bought the domain (its DNS settings), create the two records shown under each domain: one that points it to FBNEX and a TXT that proves it is yours. Keep your email records (MX, SPF) as they are. FBNEX checks every minute and turns HTTPS on by itself.</span></div>`;
  // The records one domain needs: shop.com (the domain itself) takes an A record to the server,
  // since most registrars refuse a CNAME there; www.shop.com or api.shop.com take a CNAME.
  const records = (d) => {
    const url = services.find((s) => s.id === d.service?.id)?.url;
    const target = url ? new URL(url).host : null;
    const point = isApexDomain(d.hostname)
      ? `<li><span class="badge badge--neutral">A</span> <span class="mono">@</span> → <span class="mono">${escapeHtml(api.SERVER_IP)}</span></li>`
      : `<li><span class="badge badge--neutral">CNAME</span> <span class="mono">${escapeHtml(d.hostname.split('.')[0])}</span> → <span class="mono">${escapeHtml(target ?? 'the address of the site, once it is published')}</span></li>`;
    return `<ul class="dns-records">${point}<li><span class="badge badge--neutral">TXT</span> <span class="mono">_fbnex.${escapeHtml(d.hostname)}</span> → <span class="mono">fbnex-verify=${escapeHtml(d.verification_token ?? '')}</span></li></ul>`;
  };
  const DOMAIN_STATUS = { pending: ['Waiting for DNS', 'warning'], active: ['Active', 'success'], error: ['DNS changed', 'danger'] };
  const body = list.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th scope="col">Domain</th><th scope="col">Service</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${list.map((d) => `<tr>
        <td>${d.status === 'active' ? `<a class="link mono" href="https://${escapeHtml(d.hostname)}" target="_blank" rel="noopener">${escapeHtml(d.hostname)}</a>` : `<span class="mono">${escapeHtml(d.hostname)}</span>`}</td>
        <td>${escapeHtml(d.service?.name ?? '')}<br><span class="muted">${escapeHtml(d.service?.project?.name ?? '')}</span></td>
        <td>${statusBadge(DOMAIN_STATUS, d.status)}${d.last_error ? `<br><span class="muted">${escapeHtml(d.last_error)}</span>` : ''}${d.status === 'active' ? '' : records(d)}</td>
        <td class="table__actions"><button class="btn btn--ghost btn--sm" type="button" data-action="delete-domain" data-id="${escapeHtml(d.id)}" data-name="${escapeHtml(d.hostname)}">Remove</button></td></tr>`).join('')}</tbody></table></div>`
    : EmptyState({ iconName: 'domains', title: 'No domains yet', text: services.length ? 'Add a domain you own, such as shop.example.com, and connect it to a web service.' : 'Create a web service in a project first; domains are connected to web services.', actions: services.length ? Button({ label: 'Add domain', variant: 'primary', iconName: 'plus', action: 'add-domain' }) : '' });
  return header + how + Card({ body, bodyClass: '' });
}

async function logs(ctx) {
  const header = PageHeader({ title: 'Logs', description: 'Build output and the output of your running services, per deployment.' });
  const empty = (text) => header + Card({ title: 'Logs', headerRight: Badge('No sources', 'neutral'), body: `<div class="log-frame" role="status">${text}</div>` });
  if (!ctx.live) return empty('No log lines yet. Logs appear here once a service is deployed by the FBNEX Cloud Engine.');
  let deployment;
  if (ctx.params?.id) deployment = await api.getDeployment(ctx.params.id);
  else [deployment] = await api.listDeployments(1);
  if (!deployment) return empty(ctx.params?.id ? 'This deployment does not exist or belongs to another account.' : 'No deployments yet, so no logs. Deploy a service from its project.');
  const lines = await api.listDeploymentLogs(deployment.id);
  ctx.refreshWhile = IN_PROGRESS.includes(deployment.status) || deployment.status === 'live';
  const body = lines.length
    ? `<pre class="log-view" tabindex="0" aria-label="Log lines">${lines.map((l) => `<span class="log-line log-line--${escapeHtml(l.stream)}"><time>${escapeHtml(new Date(l.created_at).toLocaleTimeString('en-GB'))}</time>${escapeHtml(l.line)}</span>`).join('\n')}</pre>`
    : `<div class="log-frame" role="status">${deployment.status === 'queued' ? 'Waiting for the FBNEX Cloud Engine to pick up this deployment.' : 'No log lines yet.'}</div>`;
  const title = `${deployment.service?.name ?? 'Service'} · ${deployment.commit_sha ? deployment.commit_sha.slice(0, 7) : 'latest commit'}`;
  const hints = explainLogs(lines);
  const hintsCard = hints.length ? `<section class="log-hints" aria-label="What these logs mean">
    <h2 class="log-hints__title">${icon('info', 'sm')}<span>What these logs mean</span></h2>
    <ul>${hints.map((h) => `<li class="log-hints__item" data-hint="${escapeHtml(h.id)}"><strong>${escapeHtml(h.title)}</strong><p>${escapeHtml(h.fix)}</p><code class="mono">${escapeHtml(h.line)}</code></li>`).join('')}</ul>
  </section>` : '';
  return header + hintsCard + Card({ title, description: deployment.commit_message || 'Manual deployment', headerRight: deploymentStatus(deployment), body, bodyClass: '' });
}

async function settings(ctx) {
  const billing = Card({
    title: 'Plan and billing',
    headerRight: Badge(PLAN_NAMES[(ctx.live ? customerProfile(ctx) : ctx.profile)?.plan] ?? 'Trial', 'accent'),
    body: `<p class="muted" style="margin:0 0 16px">${escapeHtml(planStatus(ctx.live ? customerProfile(ctx) : null))}${ctx.profile?.static_ip ? ' Fixed outbound IP included.' : ''}</p>${Button({ label: 'See plans', iconName: 'card', action: 'upgrade' })}`,
  });
  if (!ctx.live) {
    const general = Card({ title: 'Workspace', description: 'These settings can be saved once a backend is connected.', body: `<div class="form-grid">
      ${Field({ id: 'ws-name', label: 'Workspace name', value: 'My workspace', hint: 'Shown in the sidebar and in invitations.' })}</div>` });
    const account = Card({ title: 'Account', headerRight: Badge('Not signed in', 'warning'), body: `<p class="muted" style="margin:0 0 16px">The backend is not configured, so the dashboard runs in preview mode.</p>${Button({ label: 'Sign in', iconName: 'lock', action: 'sign-in' })}` });
    return PageHeader({ title: 'Settings', description: 'Workspace, account and plan.' }) + `<div class="stack">${general}${account}${billing}</div>`;
  }
  // Read again: approval and limits can change while the dashboard is open.
  ctx.profile = await api.getProfile().catch(() => ctx.profile);
  const p = ctx.profile;
  let github;
  try {
    github = await api.listGitHubRepositories();
  } catch (error) {
    github = { installations: [], repositories: [], error: error.message };
  }
  const projects = await api.listProjects();
  const projectOptions = projects.map((project) =>
    `<option value="${escapeHtml(project.id)}">${escapeHtml(project.name)}</option>`
  ).join('');
  const githubRepositories = github.repositories.length
    ? `<div class="table-wrap"><table class="table"><thead><tr><th>Repository</th><th>FBNEX project</th><th><span class="sr-only">Action</span></th></tr></thead><tbody>${github.repositories.map((repo) => `
      <tr>
        <td><strong>${escapeHtml(repo.full_name)}</strong><br><span class="muted">${repo.private ? 'Private' : 'Public'} · ${escapeHtml(repo.default_branch)}</span></td>
        <td><select data-github-project="${escapeHtml(String(repo.repo_id))}" aria-label="FBNEX project for ${escapeHtml(repo.full_name)}">
          <option value="">Not selected</option>${projectOptions.replace(
            `<option value="${repo.project_id}">`,
            `<option value="${repo.project_id}" selected>`
          )}
        </select></td>
        <td><button class="btn btn--ghost btn--sm" type="button" data-action="save-github-repository" data-repo-id="${escapeHtml(String(repo.repo_id))}">Save</button></td>
      </tr>`).join('')}</tbody></table></div>`
    : `<p class="muted" style="margin:0">No repositories synchronized yet.</p>`;
  const githubCard = Card({
    title: 'GitHub',
    description: github.installations.length
      ? `Connected account: ${escapeHtml(github.installations.map((item) => item.account_login).join(', '))}`
      : 'Install the FBNEX GitHub App and choose repositories.',
    headerRight: Button({
      label: github.installations.length ? 'Sync repositories' : 'Connect GitHub',
      variant: 'primary',
      iconName: 'github',
      action: github.installations.length ? 'sync-github' : 'connect-github',
    }),
    body: github.error
      ? `<p class="muted" style="margin:0">${escapeHtml(github.error)}</p>`
      : githubRepositories,
    bodyClass: '',
  });
  const profile = Card({ title: 'Profile', description: 'How your name appears in the dashboard.', body: `<form class="form-grid" data-form="profile" novalidate>
      <div class="field"><label for="display-name">Display name</label>
        <input id="display-name" name="display_name" type="text" required maxlength="80" autocomplete="name" value="${escapeHtml(p.display_name)}" aria-describedby="display-name-error">
        <small class="field__error" id="display-name-error" hidden></small></div>
      <div class="field"><label for="email">Email</label><input id="email" type="email" value="${escapeHtml(p.email)}" disabled aria-describedby="email-hint"><small id="email-hint">Used to sign in. Changing it arrives later.</small></div>
      <div><button class="btn btn--primary" type="submit">Save changes</button></div>
    </form>` });
  const storage = await api.myStorage().catch(() => null);
  const storageLine = storage ? `<p class="muted" style="margin:0 0 16px">Uploaded files: ${formatBytes(Number(storage.used_bytes))} of ${formatBytes(Number(storage.limit_bytes))}.</p>` : '';
  const access = p.can_deploy
    ? `Publishing: on, up to ${escapeHtml(String(p.service_limit))} parts running at once.`
    : 'Publishing is paused for this account. Write to us on the Help page to know why.';
  const account = Card({ title: 'Account', headerRight: Badge('Signed in', 'success'), body: `<p class="muted" style="margin:0 0 8px">Signed in as ${escapeHtml(p.email)}.</p><p class="muted" style="margin:0 0 8px">${access}</p>${storageLine}
      <div class="btn-row">${Button({ label: 'Send password reset email', iconName: 'lock', action: 'reset-password' })}${Button({ label: 'Sign out', action: 'sign-out', variant: 'ghost' })}</div>` });
  const language = Card({ title: 'Language', description: 'Choose the language of the dashboard.', body: `<div class="btn-row">${[['pt', 'Português'], ['en', 'English']].map(([code, label]) => `<button class="btn btn--sm${lang === code ? ' btn--primary' : ''}" type="button" data-action="set-lang" data-lang="${code}" aria-pressed="${lang === code}" data-no-translate>${label}</button>`).join('')}</div>` });
  const apps = await api.connectedApps().catch(() => []);
  const assistants = Card({
    title: 'AI assistants (MCP)',
    description: 'Manage your sites by talking to Claude or ChatGPT: publish, read errors, save variables, connect domains. They never delete anything nor pay.',
    body: `<div class="field"><label for="mcp-url">Address of the FBNEX connector</label>
        <div class="mcp-url"><input id="mcp-url" class="mono" type="text" readonly value="${escapeHtml(api.MCP_URL)}"><button class="btn btn--sm" type="button" data-action="copy-text" data-text="${escapeHtml(api.MCP_URL)}">Copy</button></div></div>
      <ul class="mcp-steps">
        <li><strong>Claude</strong> (claude.ai or the app): Settings, Connectors, Add custom connector, paste the address.</li>
        <li><strong>Claude Code</strong>: run <code class="mono">claude mcp add --transport http fbnex ${escapeHtml(api.MCP_URL)}</code></li>
        <li><strong>ChatGPT</strong>: Settings, Apps and Connectors, Advanced settings, Developer mode, then Create and paste the address. On Plus and Pro, ChatGPT can only look; to publish and change things it needs Business, Enterprise or Edu.</li>
      </ul>
      <p class="muted" style="margin:0 0 8px">The first time, you sign in to FBNEX and press Allow.</p>
      ${apps.length ? `<p class="consent__label">Connected apps</p><ul class="var-list">${apps.map((a) => `<li><strong>${escapeHtml(a.client_name ?? a.client_id)}</strong><span class="muted">${timeTag(a.created_at)}</span><button class="btn btn--ghost btn--sm" type="button" data-action="disconnect-app" data-id="${escapeHtml(a.client_id)}" data-name="${escapeHtml(a.client_name ?? 'this app')}">Disconnect</button></li>`).join('')}</ul>` : '<p class="muted" style="margin:0">No app connected yet.</p>'}`,
  });
  return PageHeader({ title: 'Settings', description: 'Profile, account, GitHub and plan.' }) + `<div class="stack">${profile}${language}${assistants}${githubCard}${account}${billing}</div>`;
}

/** The getting-started guide: what FBNEX runs, how, and its current limits. */
const GUIDE = [
  ['Your account', `<p>Create an account and confirm your email. You can look around and set up projects straight away. To publish, choose a plan on the Plans page: Site and Starter start with 7 free days (we ask for a card and charge only from day 8); Pro and Business are paid at once. You can publish as soon as you choose.</p>`],
  ['Projects and services', `<p>A project groups the parts of one application. Add a <strong>web service</strong> (a site or an API), a <strong>worker</strong> (runs in the background), or a <strong>PostgreSQL</strong> or <strong>Redis</strong> database.</p>`],
  ['Deploying from GitHub', `<p>In Settings, connect GitHub and choose the repository of each project; every push to its default branch then deploys on its own. A public repository also works by typing <span class="mono">owner/repository</span> on the service and pressing <strong>Deploy</strong>.</p>
    <p>FBNEX uses the <span class="mono">Dockerfile</span> of the repository, or recognises Node.js (<span class="mono">package.json</span> with a <span class="mono">start</span> or <span class="mono">build</span> script), Python (<span class="mono">requirements.txt</span> with a <span class="mono">Procfile</span>, <span class="mono">main.py</span> or <span class="mono">app.py</span>), Go (<span class="mono">go.mod</span>), PHP (<span class="mono">composer.json</span> or <span class="mono">index.php</span>), Ruby (<span class="mono">Gemfile</span>), Java (<span class="mono">pom.xml</span> or <span class="mono">build.gradle</span>), Rust (<span class="mono">Cargo.toml</span>), Deno (<span class="mono">deno.json</span>), .NET (a <span class="mono">.csproj</span>) and static sites (<span class="mono">index.html</span>), also in one subfolder of the repository. When the repository holds a frontend and a backend, write the folder to publish in <strong>Folder of the app</strong> (for example <span class="mono">backend</span>), or paste the link of that folder on GitHub. Your app must listen on <span class="mono">0.0.0.0</span> and the port in the <span class="mono">PORT</span> variable.</p>
    <p>A new version receives traffic only after it answers; if it fails, the previous one keeps serving. <strong>Roll back</strong> on the Deployments page redeploys an earlier commit.</p>`],
  ['Variables and databases', `<p><strong>Variables</strong> on a service sets its environment variables; changes apply on the next deployment. Press <strong>Provision</strong> on a database: the services of the same project then receive <span class="mono">DATABASE_URL</span> or <span class="mono">REDIS_URL</span>. Databases are private to their project and backed up every day for 7 days; download a backup on the Databases page.</p>`],
  ['Your own database (Neon, MongoDB, Turso…)', `<p>You can use a database you already have elsewhere: Neon, Supabase, PlanetScale, MongoDB Atlas, Redis (Upstash), Turso or Firebase. It does not count towards the databases of your plan. On the <a class="link" href="#/databases">Databases</a> page, choose the provider and the site, paste the address and press <strong>Connect and publish</strong>. Your code reads it as <span class="mono">DATABASE_URL</span> (PostgreSQL, MySQL), <span class="mono">MONGODB_URI</span>, <span class="mono">REDIS_URL</span>, <span class="mono">TURSO_DATABASE_URL</span> with <span class="mono">TURSO_AUTH_TOKEN</span>, or <span class="mono">FIREBASE_SERVICE_ACCOUNT</span>.</p>
    <p>Use an address with <span class="mono">sslmode=require</span>. On Supabase, copy the <strong>Session pooler</strong> address, not the direct one. Run your migrations when the app starts, not during the build: builds do not receive your variables. Removing the variable takes effect on the next publish. FBNEX never shows the password in the logs.</p>`],
  ['Domains', `<p>Every web service gets an HTTPS address. To use your own domain, add it on the Domains page, then create two DNS records at your registrar: the address shown there (CNAME or A) and the TXT record that proves the domain is yours. The certificate is issued on the first visit.</p>`],
  ['Logs and usage', `<p>The Logs page shows the build and the running output of each deployment. Each running service shows its CPU, memory and restarts; samples are kept for 24 hours.</p>`],
  ['Limits', `<p>Each site runs with the memory of its plan (512 MB on Starter, 1 GB on Pro, 2 GB on Business), 1 CPU and 256 processes. Builds stop after 30 minutes. Cron jobs are not available yet. Backups are downloaded on the Databases page; to restore one, ask on the Help page.</p>`],
  ['Help', `<p>Open <a class="link" href="#/support">Help</a> in the menu and write the name of the site and what you expected to happen; the answer appears on the same page. Never write passwords or keys there. Service status: <a class="link" href="https://fbnex-status.fbnex.com/" target="_blank" rel="noopener">engine health</a>.</p>`],
];

const GUIDE_PT = [
  ['A tua conta', `<p>Cria a conta e confirma o email. Podes preparar projetos logo. Para publicares, escolhe um plano na página Planos: o Site e o Starter começam com 7 dias grátis. Nas Definições vês o teu plano e quantas partes podes ter a funcionar ao mesmo tempo.</p>`],
  ['Publicar um site', `<p>Carrega em <strong>Publicar um site</strong>, cola o link do teu repositório no GitHub e carrega em <strong>Continuar</strong>. O FBNEX vê o teu código, diz-te o que encontrou e se precisa de base de dados. Depois é só carregar em <strong>Publicar</strong>.</p>`],
  ['Atualizações automáticas', `<p>Liga o GitHub nas Definições e escolhe o repositório: sempre que envias código novo, o FBNEX publica sozinho. Uma versão nova só substitui a anterior quando já está a funcionar; se falhar, a anterior continua no ar. Na página Publicações podes <strong>voltar a uma versão anterior</strong>.</p>`],
  ['Que sites funcionam', `<p>Sites simples em HTML, aplicações Node.js (React, Vue, Next, Express…), Python (Django, Flask, FastAPI…), Go, PHP (Laravel), Ruby (Rails, Sinatra), Java (Spring, Maven, Gradle), Rust, Deno, .NET, ou qualquer projeto com <span class="mono">Dockerfile</span>. Se o código estiver numa subpasta (site/, frontend/…), o FBNEX encontra-o. Se o repositório tiver um frontend e um backend, escreve a pasta a publicar em <strong>Pasta da app</strong> (por exemplo <span class="mono">backend</span>), ou cola o link dessa pasta no GitHub. A aplicação tem de usar a porta da variável <span class="mono">PORT</span>; a maioria já faz isso sozinha.</p>`],
  ['Bases de dados e variáveis', `<p>O assistente cria uma base de dados quando o teu código precisa. O teu site recebe o endereço dela sozinho (<span class="mono">DATABASE_URL</span> ou <span class="mono">REDIS_URL</span>). Fazemos uma cópia de segurança todos os dias, guardada 7 dias. Em <strong>Variáveis</strong> guardas definições secretas, como chaves de outros serviços.</p>`],
  ['Usar a tua própria base de dados (Neon, MongoDB, Turso…)', `<p>Podes usar uma base de dados que já tens noutro sítio: Neon, Supabase, PlanetScale, MongoDB Atlas, Redis (Upstash), Turso ou Firebase. Não conta para as bases de dados do teu plano. Na página <a class="link" href="#/databases">Bases de dados</a>, escolhe o fornecedor e o site, cola o endereço e carrega em <strong>Ligar e publicar</strong>. O teu código lê-o como <span class="mono">DATABASE_URL</span> (PostgreSQL, MySQL), <span class="mono">MONGODB_URI</span>, <span class="mono">REDIS_URL</span>, <span class="mono">TURSO_DATABASE_URL</span> com <span class="mono">TURSO_AUTH_TOKEN</span>, ou <span class="mono">FIREBASE_SERVICE_ACCOUNT</span>.</p>
    <p>Usa um endereço com <span class="mono">sslmode=require</span>. No Supabase, copia o endereço <strong>Session pooler</strong>, não o direto. Corre as migrações quando a app arranca, não durante a publicação: a publicação não recebe as tuas variáveis. Remover a variável só conta na próxima publicação. O FBNEX nunca mostra a palavra-passe nos registos.</p>`],
  ['O teu próprio endereço', `<p>Cada site recebe um endereço seguro (HTTPS). Para usares o teu domínio, junta-o na página Domínios e cria os dois registos DNS indicados no sítio onde compraste o domínio. O cadeado de segurança é tratado sozinho.</p>`],
  ['Quando algo corre mal', `<p>Abre <strong>Ver o que aconteceu</strong> (Registos): lá vês cada passo. As mensagens dizem o que fazer a seguir. Se não conseguires resolver, fala connosco.</p>`],
  ['Limites', `<p>Cada site corre com a memória do seu plano (512 MB no Starter, 1 GB no Pro, 2 GB no Business), 1 CPU e 256 processos. Uma publicação para ao fim de 30 minutos. As cópias de segurança descarregam-se na página Bases de dados; para restaurar uma, pede na página Ajuda.</p>`],
  ['Ajuda', `<p>Abre a <a class="link" href="#/support">Ajuda</a> no menu e escreve o nome do site e o que esperavas que acontecesse; a resposta aparece na mesma página. Nunca escrevas palavras-passe ou chaves aí.</p>`],
];

async function docs() {
  const GUIDE_FOR = lang === 'pt' ? GUIDE_PT : GUIDE;
  const toc = `<ol class="guide-toc">${GUIDE_FOR.map(([title]) => `<li>${escapeHtml(title)}</li>`).join('')}</ol>`;
  const sections = GUIDE_FOR.map(([title, body], i) => `<section class="guide" aria-labelledby="guide-${i}-title"><h2 id="guide-${i}-title">${i + 1}. ${escapeHtml(title)}</h2>${body}</section>`).join('');
  return PageHeader({ title: 'Documentation', description: 'How to deploy on FBNEX: from an account to a running service with its database and domain.' })
    + Card({ title: 'Getting started', body: toc + sections });
}

function notFound(text = 'This address does not match any page in the dashboard.') {
  return Card({ body: EmptyState({ iconName: 'info', title: 'Page not found', text, actions: Button({ label: 'Go to Overview', variant: 'primary', href: '#/overview' }) }), bodyClass: '' });
}

/* ------------------------------------------------------------ administration */

const SUPPORT_STATE = { open: ['Open', 'warning'], answered: ['Answered', 'success'], closed: ['Closed', 'neutral'] };
const supportBadge = (status) => Badge(...(SUPPORT_STATE[status] ?? [status, 'neutral']));

/** Everything FBNEX runs, for administrators: help requests, accounts and their limits, every site. */
/**
 * The owner's business at a glance, from what the Administration page already reads: monthly revenue
 * from the plans customers hold (an estimate: Stripe has the exact figures, with refunds and fees),
 * customers per plan, new accounts, trials ending soon, help waiting and the sites that are down.
 */
function adminOverview({ accounts, sites, plans, open }) {
  const price = Object.fromEntries(plans.map((p) => [p.id, p.price_cents / 100]));
  const customers = accounts.filter((a) => !a.is_admin);
  const paying = customers.filter((a) => price[a.plan] > 0);
  const mrr = paying.reduce((sum, a) => sum + price[a.plan], 0) + customers.filter((a) => a.static_ip).length * 5;
  const count = (plan) => customers.filter((a) => a.plan === plan).length;
  const since = (days) => customers.filter((a) => Date.now() - new Date(a.created_at) < days * 86_400_000).length;
  const endingSoon = customers.filter((a) => a.plan === 'trial' && a.trial_ends_at && new Date(a.trial_ends_at) - Date.now() < 3 * 86_400_000 && new Date(a.trial_ends_at) > Date.now());
  const down = sites.filter((s) => ['failed', 'stopped'].includes(s.status));
  const kpi = (label, value, hint = '') => `<div class="kpi"><p class="kpi__label">${label}</p><p class="kpi__value">${value}</p>${hint ? `<p class="kpi__hint">${hint}</p>` : ''}</div>`;
  const euros = (n) => `${n.toLocaleString('pt-PT', { maximumFractionDigits: 2 })} €`;
  const grid = `<div class="kpi-grid">
      ${kpi('Monthly revenue', euros(mrr), 'Estimate from the plans held')}
      ${kpi('Yearly revenue', euros(mrr * 12), 'If every customer stays')}
      ${kpi('Paying customers', String(paying.length))}
      ${kpi('Accounts', String(customers.length), `+${since(7)} in 7 days · +${since(30)} in 30 days`)}
      ${kpi('Sites online', String(sites.filter((s) => s.status === 'running').length), `${down.length} down`)}
      ${kpi('Help waiting', String(open))}
    </div>
    <div class="kpi-plans">${['site', 'starter', 'pro', 'business', 'trial', 'free'].map((p) => `<span class="kpi-plan"><strong>${count(p)}</strong> ${escapeHtml(PLAN_NAMES[p] ?? p)}</span>`).join('')}</div>
    <p class="muted kpi-note">Exact payments, refunds and fees are in Stripe.</p>`;
  const ending = endingSoon.length ? `<h3 class="kpi-sub">Trials ending in the next 3 days</h3><ul class="kpi-list">${endingSoon.map((a) => `<li><strong>${escapeHtml(a.display_name ?? '')}</strong> <span class="mono muted">${escapeHtml(a.email)}</span> · ${escapeHtml(daysLeft(a.trial_ends_at))}</li>`).join('')}</ul>` : '';
  const downList = down.length
    ? `<h3 class="kpi-sub">Sites that are down</h3><ul class="kpi-list">${down.map((s) => `<li><strong>${escapeHtml(s.name)}</strong> ${Badge(s.status === 'failed' ? 'Failed' : 'Stopped', s.status === 'failed' ? 'danger' : 'warning')} <span class="mono muted">${escapeHtml(s.email ?? '')}</span>${s.project_name ? ` · <span class="muted">${escapeHtml(s.project_name)}</span>` : ''}</li>`).join('')}</ul>`
    : '<p class="muted kpi-note">Every site is online.</p>';
  return Card({ title: 'Business overview', description: 'Revenue, customers and what needs your attention', body: `${grid}${ending}${downList}` });
}

async function admin(ctx) {
  const header = PageHeader({ title: 'Administration', description: 'Help requests, accounts and every site on FBNEX.' });
  if (!ctx.live || !ctx.profile?.is_admin) return notFound();
  const [requests, accounts, sites, capacity, plans] = await Promise.all([api.adminSupport(), api.adminAccounts(), api.adminSites(), api.adminServerCapacity().catch(() => null), api.listPlans().catch(() => [])]);
  const open = requests.filter((r) => r.status === 'open').length;
  const waiting = accounts.filter((a) => !a.can_deploy).length;
  const overview = adminOverview({ accounts, sites, plans, open });

  const request = (r) => `<li class="support-item">
    <div class="support-item__head"><strong>${escapeHtml(r.subject)}</strong>${supportBadge(r.status)}</div>
    <p class="muted support-item__who">${escapeHtml(r.display_name ?? '')} · <span class="mono">${escapeHtml(r.email)}</span> · ${timeTag(r.created_at)}</p>
    <p class="support-item__text">${escapeHtml(r.message)}</p>
    ${r.assistant_reply ? `<p class="support-item__reply support-item__reply--assistant"><strong>Assistant (automatic):</strong> ${escapeHtml(r.assistant_reply)}</p>` : ''}
    ${r.reply ? `<p class="support-item__reply"><strong>Your answer:</strong> ${escapeHtml(r.reply)}</p>` : ''}
    ${r.status === 'closed' ? '' : `<form class="support-answer" data-form="admin-answer" data-id="${escapeHtml(r.id)}" novalidate>
      <label class="sr-only" for="answer-${escapeHtml(r.id)}">Answer</label>
      <textarea id="answer-${escapeHtml(r.id)}" name="reply" rows="2" maxlength="4000" placeholder="Write an answer"></textarea>
      <div class="btn-row"><button class="btn btn--primary btn--sm" type="submit">Send answer</button><button class="btn btn--ghost btn--sm" type="button" data-action="admin-close-support" data-id="${escapeHtml(r.id)}">Close</button></div>
    </form>`}
  </li>`;
  const supportCard = Card({
    title: 'Help requests', description: open ? `${open} open` : 'Nothing open',
    body: requests.length ? `<ul class="support-list">${requests.map(request).join('')}</ul>` : '<p class="muted">Nobody has asked for help yet.</p>',
  });

  const account = (a) => `<tr>
    <td><strong>${escapeHtml(a.display_name)}</strong>${a.is_admin ? ` ${Badge('Admin', 'neutral')}` : ''}<br><span class="muted mono">${escapeHtml(a.email)}</span></td>
    <td>${timeTag(a.created_at)}</td>
    <td><select class="select select--sm" data-change="admin-plan" data-id="${escapeHtml(a.id)}" data-name="${escapeHtml(a.display_name)}" aria-label="Plan of ${escapeHtml(a.display_name)}">${Object.entries(PLAN_NAMES).map(([id, name]) => `<option value="${id}"${a.plan === id ? ' selected' : ''}>${name}</option>`).join('')}</select>${a.plan === 'trial' && a.trial_ends_at ? `<br><span class="muted">${escapeHtml(daysLeft(a.trial_ends_at))}</span>` : ''}<br><label class="check-inline"><input type="checkbox" data-change="admin-static-ip" data-id="${escapeHtml(a.id)}" data-name="${escapeHtml(a.display_name)}"${a.static_ip ? ' checked' : ''}> Fixed IP</label></td>
    <td>${escapeHtml(String(a.projects))} / ${escapeHtml(String(a.running))}</td>
    <td><div class="limits" data-limits="${escapeHtml(a.id)}">
      <input type="number" min="0" max="100" value="${escapeHtml(String(a.service_limit))}" data-limit="services" aria-label="Parts that may run">
      <input type="number" min="0" max="10000" step="50" value="${escapeHtml(String(a.storage_limit_mb))}" data-limit="storage" aria-label="Storage in MB"><span class="muted">MB</span>
      <button class="btn btn--sm" type="button" data-action="admin-limits" data-id="${escapeHtml(a.id)}" data-name="${escapeHtml(a.display_name)}">Save</button>
    </div></td>
    <td>${a.can_deploy ? Badge('Can publish', 'success') : Badge('Blocked', 'warning')}</td>
    <td class="table__actions">${a.id === ctx.profile.id ? '' : `<button class="btn btn--sm${a.can_deploy ? ' btn--ghost' : ' btn--primary'}" type="button" data-action="admin-access" data-id="${escapeHtml(a.id)}" data-allow="${a.can_deploy ? 'false' : 'true'}" data-name="${escapeHtml(a.display_name)}">${a.can_deploy ? 'Block' : 'Allow'}</button>`}</td></tr>`;
  const accountsCard = Card({
    title: 'Accounts', description: waiting ? `${waiting} blocked` : 'Nobody is blocked',
    body: `<div class="table-wrap"><table class="table"><thead><tr><th scope="col">Account</th><th scope="col">Created</th><th scope="col">Plan</th><th scope="col">Projects / running</th><th scope="col">Limits (parts, storage)</th><th scope="col">Can publish</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>${accounts.map(account).join('')}</tbody></table></div>`,
    bodyClass: '',
  });

  const site = (x) => {
    const [label, tone] = SITE_STATE[x.status] ?? [x.status, 'neutral'];
    const address = x.url ? `<a class="link" href="${escapeHtml(x.url)}" target="_blank" rel="noopener">${escapeHtml(x.url.replace(/^https?:\/\//, ''))}</a>` : '<span class="muted">No address yet</span>';
    return `<tr>
      <td><strong>${escapeHtml(x.name)}</strong><br><span class="muted">${escapeHtml(x.project_name)}</span></td>
      <td class="mono">${escapeHtml(x.email)}</td>
      <td>${address}</td>
      <td>${Badge(label, tone)}</td>
      <td class="table__actions"><button class="btn btn--sm btn--danger" type="button" data-action="admin-remove-site" data-id="${escapeHtml(x.id)}" data-name="${escapeHtml(x.name)}" data-owner="${escapeHtml(x.email)}">Remove</button></td></tr>`;
  };
  const sitesCard = Card({
    title: 'Every site', description: `${sites.length} in total`,
    body: sites.length ? `<div class="table-wrap"><table class="table"><thead><tr><th scope="col">Site</th><th scope="col">Owner</th><th scope="col">Address</th><th scope="col">State</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>${sites.map(site).join('')}</tbody></table></div>` : '<p class="muted card__body">No sites yet.</p>',
    bodyClass: '',
  });
  const used = capacity ? Math.round((capacity.reserved_mb / capacity.capacity_mb) * 100) : 0;
  const capacityCard = capacity ? Card({
    title: 'Server capacity', description: `${capacity.running} parts running`,
    body: `<div class="capacity" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${used}" aria-label="Server capacity used"><span class="capacity__bar${used >= 85 ? ' is-high' : ''}" style="width:${Math.min(used, 100)}%"></span></div>
      <p class="muted capacity__text">${(capacity.reserved_mb / 1024).toFixed(1)} GB reserved of ${(capacity.capacity_mb / 1024).toFixed(1)} GB (${used}%). New sites wait when it is full; running sites are never stopped.</p>`,
  }) : '';
  return `${header}<div class="stack">${overview}${capacityCard}${supportCard}${accountsCard}${sitesCard}</div>`;
}

/* ------------------------------------------------------------ help */

/** Ask FBNEX for help and read the answers. */
async function support(ctx) {
  const header = PageHeader({ title: 'Help', description: 'Ask us anything about your sites. The FBNEX assistant answers in a few minutes, and the team the same day if needed.' });
  const form = `<form class="support-form" data-form="support" novalidate>
    <div class="field"><label for="support-subject">What is it about?</label>
      <input id="support-subject" name="subject" type="text" required minlength="3" maxlength="120" placeholder="For example: my site does not open" aria-describedby="support-subject-error">
      <small class="field__error" id="support-subject-error" hidden></small></div>
    <div class="field"><label for="support-message">Tell us what happened</label>
      <textarea id="support-message" name="message" rows="5" required minlength="10" maxlength="4000" aria-describedby="support-message-hint support-message-error"></textarea>
      <small id="support-message-hint">The name of the site and what you expected help us most. Never write passwords here.</small>
      <small class="field__error" id="support-message-error" hidden></small></div>
    <div class="btn-row"><button class="btn btn--primary" type="submit">Send</button></div>
  </form>`;
  if (!ctx.live) return header + Card({ title: 'Ask for help', body: form });
  const mine = await api.mySupport();
  const item = (r) => `<li class="support-item">
    <div class="support-item__head"><strong>${escapeHtml(r.subject)}</strong>${supportBadge(r.status)}</div>
    <p class="muted support-item__who">${timeTag(r.created_at)}</p>
    <p class="support-item__text">${escapeHtml(r.message)}</p>
    ${r.assistant_reply ? `<div class="support-item__reply support-item__reply--assistant"><p><strong>FBNEX assistant:</strong> ${escapeHtml(r.assistant_reply)}</p><p class="muted">Automatic answer. ${r.reply || r.status === 'closed' ? '' : 'The FBNEX team also reads your request and answers here if needed.'}</p></div>` : ''}
    ${r.reply ? `<p class="support-item__reply"><strong>FBNEX team:</strong> ${escapeHtml(r.reply)}</p>` : r.assistant_reply ? '' : r.assistant_at || r.status !== 'open' ? '<p class="muted">We have not answered yet.</p>' : '<p class="muted support-item__waiting">The FBNEX assistant is writing an answer…</p>'}
  </li>`;
  // Refresh while the assistant is still writing a recent answer (it takes a few minutes).
  ctx.refreshWhile = mine.some((r) => r.status === 'open' && !r.reply && !r.assistant_at && Date.now() - new Date(r.created_at) < 10 * 60_000);
  return `${header}<div class="stack">${Card({ title: 'Ask for help', body: form })}${Card({ title: 'Your requests', body: mine.length ? `<ul class="support-list">${mine.map(item).join('')}</ul>` : '<p class="muted">You have not asked anything yet.</p>' })}</div>`;
}

/* ------------------------------------------------------------ plans */

export const PLAN_NAMES = { free: 'No plan', trial: 'Trial', site: 'Site', starter: 'Starter', pro: 'Pro', business: 'Business' };
const PLAN_FOR = { site: 'For one simple site', starter: 'For freelancers', pro: 'For developers', business: 'For agencies and companies' };
// Shown when Supabase is not connected (preview); the same values as the plans table.
const PLAN_PREVIEW = [
  { id: 'site', price_cents: 400, service_limit: 1, storage_limit_mb: 100, memory_mb: 128, database_limit: 0, custom_domains: true },
  { id: 'starter', price_cents: 900, service_limit: 3, storage_limit_mb: 250, memory_mb: 512, database_limit: 1, custom_domains: true },
  { id: 'pro', price_cents: 1900, service_limit: 10, storage_limit_mb: 1000, memory_mb: 1024, database_limit: 3, custom_domains: true },
  { id: 'business', price_cents: 3900, service_limit: 25, storage_limit_mb: 3000, memory_mb: 2048, database_limit: 10, custom_domains: true },
];

function daysLeft(until) {
  const days = Math.ceil((new Date(until) - Date.now()) / 86_400_000);
  return days <= 0 ? 'Trial ended' : days === 1 ? '1 day left' : `${days} days left`;
}

/** One sentence about the account's plan: trial days left, renewal date, or what Free includes. */
function planStatus(profile) {
  if (!profile) return 'Site and Starter start with 7 free days.';
  if (profile.plan === 'trial') return `Free trial of the Starter plan: ${daysLeft(profile.trial_ends_at)}. Choose a plan to keep your sites online.`;
  if (profile.plan === 'free') return 'Choose a plan to publish your sites. Site and Starter start with 7 free days: we ask for a card and charge only from day 8.';
  // The plan's name is already shown next to this line: here only whether it runs and when it renews.
  return profile.plan_renews_at ? `Active. Renews on ${new Date(profile.plan_renews_at).toLocaleDateString(document.documentElement.lang || 'pt-PT')}.` : 'Active.';
}

/** After moving to a smaller plan: how many parts to remove, and by when, before the newest stop. */
function overLimitNotice(usage) {
  if (!usage?.over_limit_since) return '';
  const deadline = new Date(new Date(usage.over_limit_since).getTime() + 7 * 86_400_000).toLocaleDateString('en-GB');
  const extra = Math.max(usage.running - usage.service_limit, usage.databases - usage.database_limit, 0);
  return `<div class="plan-notice plan-notice--warn" role="alert"><span>Your plan runs ${usage.service_limit} at once and ${usage.running} are running. Remove ${extra} by ${deadline}, or the newest will be stopped (their data is kept).</span><a class="btn btn--sm btn--primary" href="#/plans">See plans</a></div>`;
}

const inDays = (n) => new Date(Date.now() + n * 86_400_000).toLocaleDateString(document.documentElement.lang || 'pt-PT', { day: 'numeric', month: 'long' });
const isPaid = (p) => ['starter', 'pro', 'business'].includes(p?.plan);
/** Whether the account may publish now: a plan (or the old trial), and not blocked by an administrator. */
export const canPublish = (p) => !p || p.is_admin || (p.can_deploy && p.plan !== 'free');

/**
 * Where the account stands, before anything is uploaded: what works now, what is missing, the next
 * step. One sentence and one button per state.
 */
function accountStatus(p) {
  if (!p || p.is_admin) return '';
  const box = (tone, title, text, action) => `<section class="account-state account-state--${tone}" aria-labelledby="account-state-title"><div><h2 id="account-state-title">${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p></div>${action}</section>`;
  if (p.plan === 'free' && !p.stripe_customer_id && !p.trial_ends_at) {
    return box('start', 'Start your plan to publish', `You can look around and prepare projects now. To publish, choose Site (4 €) or Starter (9 €) with 7 free days: we ask for your card now and the first charge is on ${inDays(7)}.`,
      Button({ label: 'Start 7 free days', variant: 'primary', href: '#/plans' }));
  }
  if (p.plan === 'free') {
    return box('ended', 'Your free trial has ended', 'Your sites are offline, but their files and databases are kept. Choose a plan to publish them again.', Button({ label: 'See plans', variant: 'primary', href: '#/plans' }));
  }
  if (!p.can_deploy) {
    return box('waiting', 'Publishing is paused for your account', 'Your sites and data are kept. Write to us on the Help page to know why and how to publish again.', Button({ label: 'Open Help', href: '#/support' }));
  }
  if (p.plan === 'trial') {
    // A running trial is a slim line, not a card: the page belongs to publishing.
    const ends = new Date(p.trial_ends_at).toLocaleDateString(document.documentElement.lang || 'pt-PT', { day: 'numeric', month: 'long' });
    return `<p class="trial-bar"><span class="trial-bar__dot" aria-hidden="true"></span><span>Free trial · ends on ${escapeHtml(ends)}</span><a class="link" href="#/plans">See plans</a></p>`;
  }
  return '';
}

/** First steps for an account with no sites yet. */
function firstSteps(p) {
  const step = (done, title, text, optional = false) => `<li class="first-steps__step${done ? ' is-done' : ''}"><span class="first-steps__mark" aria-hidden="true">${done ? icon('check', 'sm') : ''}</span><div><strong>${escapeHtml(title)}</strong>${optional ? ' <span class="muted">(optional)</span>' : ''}<p class="muted">${escapeHtml(text)}</p></div><span class="sr-only">${done ? 'Done' : 'To do'}</span></li>`;
  return `<section class="first-steps" aria-labelledby="first-steps-title"><h2 id="first-steps-title">Your first steps</h2><ol>
    ${step(isPaid(p) || p?.is_admin, 'Start your plan', 'Starter has 7 free days.')}
    ${step(false, 'Publish your first site', 'Drop a folder or paste a GitHub link.')}
    ${step(false, 'Connect your domain', 'Use your own address, such as mysite.pt.', true)}
  </ol></section>`;
}

/** A short notice on the overview while on the trial or on Free. */
function planNotice(profile) {
  if (!profile || !['trial', 'free'].includes(profile.plan)) return '';
  return `<div class="plan-notice" role="status"><span>${escapeHtml(planStatus(profile))}</span><a class="btn btn--sm btn--primary" href="#/plans">See plans</a></div>`;
}

const euros = (cents) => `${(cents / 100).toFixed(cents % 100 ? 2 : 0).replace('.', ',')} €`;

// Site and Starter start with 7 free days (once per account, with a card); Pro and Business are paid at once.
const TRIAL_PLANS = ['site', 'starter'];
const SITE_FEATURES = ['1 simple site (HTML, CSS and images)', 'Your own domain with HTTPS', '100 MB of uploaded files', 'No apps and no database (Starter has them)'];

function planCard(plan, current, trialOpen = false) {
  const trial = TRIAL_PLANS.includes(plan.id) && trialOpen;
  const features = plan.id === 'site' ? SITE_FEATURES : [
    `${plan.service_limit} ${plan.service_limit === 1 ? 'site' : 'sites or databases'} running`,
    `${plan.memory_mb >= 1024 ? `${plan.memory_mb / 1024} GB` : `${plan.memory_mb} MB`} of memory per site`,
    plan.database_limit ? `${plan.database_limit} ${plan.database_limit === 1 ? 'database' : 'databases'} with daily backups` : 'No database',
    `${plan.storage_limit_mb >= 1000 ? `${plan.storage_limit_mb / 1000} GB` : `${plan.storage_limit_mb} MB`} of uploaded files`,
    plan.custom_domains ? 'Your own domain with HTTPS' : 'Address on fbnex.com with HTTPS',
  ];
  const isCurrent = plan.id === current;
  const action = isCurrent
    ? '<button class="btn btn--block" type="button" disabled>Your plan</button>'
    : plan.price_cents
      ? `<button class="btn btn--block${plan.id === 'pro' ? ' btn--primary' : ''}" type="button" data-action="choose-plan" data-plan="${plan.id}">${trial ? 'Start 7 free days' : `Choose ${PLAN_NAMES[plan.id]}`}</button>`
        + (plan.id === 'site' ? '<button class="btn btn--ghost btn--block btn--sm plan-card__yearly" type="button" data-action="choose-plan" data-plan="site" data-interval="year">Or pay 36 € a year (3 € / month)</button>' : '')
      : '';
  // When the money is taken, said under each button: the Starter trial or today.
  const charge = isCurrent || !plan.price_cents ? '' : trial
    ? `<p class="plan-card__charge">Free for 7 days, then ${euros(plan.price_cents)} / month</p>`
    : '<p class="plan-card__charge">Charged today</p>';
  return `<article class="plan-card${plan.id === 'pro' ? ' plan-card--featured' : ''}${isCurrent ? ' plan-card--current' : ''}" data-plan-card="${plan.id}">
    ${plan.id === 'pro' ? '<p class="plan-card__flag">Recommended</p>' : ''}
    <h2 class="plan-card__name" translate="no">${PLAN_NAMES[plan.id]}</h2>
    <p class="plan-card__for muted">${PLAN_FOR[plan.id] ?? ''}</p>
    <p class="plan-card__price"><strong>${euros(plan.price_cents)}</strong><span class="muted"> / month</span></p>
    <ul class="plan-card__features">${features.map((f) => `<li>${icon('check', 'sm')}<span>${escapeHtml(f)}</span></li>`).join('')}</ul>
    ${action}${charge}
  </article>`;
}

/* Administrators never pay; "View as customer" shows them a customer's plan, notices and payments
   with sample data. It lives only in this browser tab: nothing is paid or saved. */
const VIEW_AS_KEY = 'fbnex-view-as';
export function viewAsPlan(ctx) {
  if (!ctx.live || !ctx.profile?.is_admin) return null;
  try { return sessionStorage.getItem(VIEW_AS_KEY) || null; } catch { return null; }
}
const PLAN_PRICE = { site: 4, starter: 9, pro: 19, business: 39 };
function customerProfile(ctx) {
  const plan = viewAsPlan(ctx);
  if (!plan) return ctx.profile;
  const paid = plan in PLAN_PRICE;
  const soon = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
  return { ...ctx.profile, plan, is_admin: false, static_ip: false, trial_ends_at: plan === 'trial' ? soon(5) : null,
    stripe_customer_id: paid ? 'cus_preview' : null, plan_renews_at: paid ? soon(30) : null };
}
function sampleBilling(plan) {
  const amount = PLAN_PRICE[plan];
  return { enabled: true, card: { brand: 'visa', last4: '4242', exp: '12/30' },
    subscriptions: [{ name: PLAN_NAMES[plan], status: 'active', amount, currency: 'eur', renews_at: new Date(Date.now() + 30 * 86_400_000).toISOString(), cancel_at_period_end: false }],
    invoices: [{ number: 'FBNEX-0001', date: new Date().toISOString(), total: amount, currency: 'eur', status: 'paid', pdf: null, url: null }] };
}
function viewAsBar(ctx) {
  if (!ctx.live || !ctx.profile?.is_admin) return '';
  const current = viewAsPlan(ctx) ?? '';
  const options = [['', 'Off: my administrator account'], ['trial', 'Free trial'], ['site', 'Site'], ['starter', 'Starter'], ['pro', 'Pro'], ['business', 'Business'], ['free', 'Trial ended (no plan)']];
  return `<div class="view-as${current ? ' is-on' : ''}"><label for="view-as">View as customer</label>
    <select id="view-as" class="select select--sm" data-change="view-as">${options.map(([v, l]) => `<option value="${v}"${v === current ? ' selected' : ''}>${l}</option>`).join('')}</select>
    <span class="muted">${current ? 'Preview only: nothing is paid or saved.' : 'Your account never pays. Pick a customer to see what they see.'}</span></div>`;
}

const money = (amount, currency = 'eur') => new Intl.NumberFormat('pt-PT', { style: 'currency', currency: currency.toUpperCase() }).format(amount);
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const INVOICE_STATE = { paid: ['Paid', 'success'], open: ['To pay', 'warning'], void: ['Cancelled', 'neutral'], uncollectible: ['Not paid', 'danger'], draft: ['Draft', 'neutral'] };

/** What the account pays: each subscription, the next payment, the card and the invoices with PDFs. */
function billingPanel(b) {
  if (!b || (!b.subscriptions.length && !b.invoices.length)) return '';
  const sub = (s) => `<li class="bill-sub">
    <div><strong>${escapeHtml(s.name)}</strong><span class="muted"> · ${escapeHtml(money(s.amount, s.currency))} / month</span></div>
    <div class="bill-sub__when">${s.status === 'trialing' && s.trial_end
      ? `${Badge('Free trial', 'accent')} <span class="muted">Free until ${escapeHtml(day(s.trial_end))}, then ${escapeHtml(money(s.amount, s.currency))} / month</span>`
      : s.status === 'past_due'
      ? `${Badge('Payment failed', 'danger')} <span class="muted">Update your card to keep the plan.</span>`
      : s.cancel_at_period_end
        ? `${Badge('Cancelled', 'neutral')} <span class="muted">Ends on ${escapeHtml(day(s.renews_at))}</span>`
        : `<span class="muted">Next payment on ${escapeHtml(day(s.renews_at))}</span>`}</div>
  </li>`;
  const total = b.subscriptions.filter((s) => !s.cancel_at_period_end).reduce((n, s) => n + s.amount, 0);
  const card = b.card
    ? `<p class="bill-card">${icon('lock', 'sm')}<span><strong>${escapeHtml(b.card.brand.toUpperCase())} •••• ${escapeHtml(b.card.last4)}</strong> <span class="muted">expires ${escapeHtml(b.card.exp)}</span></span></p>`
    : '<p class="muted">No card on file.</p>';
  const invoice = (i) => {
    const [label, tone] = INVOICE_STATE[i.status] ?? [i.status, 'neutral'];
    return `<tr><td>${escapeHtml(day(i.date))}</td><td class="mono">${escapeHtml(i.number ?? '')}</td><td>${escapeHtml(money(i.total, i.currency))}</td><td>${Badge(label, tone)}</td>
      <td class="table__actions">${i.status === 'open' && i.url ? `<a class="btn btn--sm btn--primary" href="${escapeHtml(i.url)}" target="_blank" rel="noopener">Pay now</a>` : ''}${i.pdf ? `<a class="btn btn--sm btn--ghost" href="${escapeHtml(i.pdf)}" target="_blank" rel="noopener">Download PDF</a>` : ''}</td></tr>`;
  };
  return `<section class="bill" aria-labelledby="bill-title">
    <div class="bill__head"><h2 id="bill-title">Your payments</h2>${total ? `<p class="bill__total"><strong>${escapeHtml(money(total))}</strong><span class="muted"> / month</span></p>` : ''}</div>
    <div class="bill__grid">
      <div><h3 class="bill__label">Subscriptions</h3>${b.subscriptions.length ? `<ul class="bill-subs">${b.subscriptions.map(sub).join('')}</ul>` : '<p class="muted">No active subscription.</p>'}</div>
      <div><h3 class="bill__label">Card</h3>${card}${Button({ label: 'Change card or cancel', iconName: 'settings', action: 'billing-portal' })}</div>
    </div>
    ${b.invoices.length ? `<h3 class="bill__label">Invoices</h3><div class="table-wrap"><table class="table"><thead><tr><th scope="col">Date</th><th scope="col">Number</th><th scope="col">Total</th><th scope="col">State</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>${b.invoices.map(invoice).join('')}</tbody></table></div>` : ''}
  </section>`;
}

/** The fixed outbound IP add-on: what it is for, and the address once it is active. */
function staticIpCard(profile, ip) {
  const paid = ['trial', 'starter', 'pro', 'business'].includes(profile?.plan);
  const action = ip
    ? `<p class="addon__ip">Your fixed IP: <strong class="mono">${escapeHtml(ip)}</strong></p>`
    : paid
      ? '<button class="btn" type="button" data-action="choose-plan" data-plan="static_ip">Add the fixed IP</button>'
      : '<p class="muted">Available with Starter, Pro and Business.</p>';
  return `<section class="addon" data-addon="static-ip" aria-labelledby="addon-ip-title">
    <div><h2 id="addon-ip-title" class="addon__title">Fixed outbound IP <span class="addon__price">€5 / month</span></h2>
      <p class="muted">Your sites always reach the internet from the same address, so you can allow it in the firewall of a bank, a payment provider or a database. It is shared by the sites on FBNEX and never changes without notice.</p>
      <ol class="addon__steps"><li>Add it to your plan for 5 € a month.</li><li>Your fixed address appears right here.</li><li>Copy it into the allow list of your bank, payment provider or database.</li></ol></div>
    <div class="addon__action">${action}</div>
  </section>`;
}

/** Prices and limits; choosing a paid plan opens Stripe Checkout. */
async function plansPage(ctx) {
  const params = ctx.params;
  const header = PageHeader({ title: 'Plans', description: 'Prices in euros with VAT included. Change plan or cancel at any time.' });
  const simulated = viewAsPlan(ctx);
  const [allPlans, usage, staticIp, billing] = !ctx.live ? [PLAN_PREVIEW, null, null, null]
    : simulated ? [await api.listPlans(), null, null, simulated in PLAN_PRICE ? sampleBilling(simulated) : null]
    : await Promise.all([api.listPlans(), api.myPlanUsage().catch(() => null), api.myStaticIp().catch(() => null), ctx.profile?.stripe_customer_id ? api.billingSummary().catch(() => null) : null]);
  const plans = allPlans.filter((p) => !['trial', 'free'].includes(p.id));
  // Back from Stripe Checkout: read the profile again until the webhook has given the account its plan.
  let confirmed = false;
  if (ctx.live && params?.paid && !simulated) {
    ctx.profile = { ...ctx.profile, ...(await api.getProfile()) };
    confirmed = ['site', 'starter', 'pro', 'business'].includes(ctx.profile.plan) || ctx.profile.static_ip;
    ctx.refreshWhile = !confirmed;
  }
  const profile = ctx.live ? customerProfile(ctx) : null;
  const paidNotice = !params?.paid ? ''
    : confirmed
      ? `<div class="plan-notice plan-notice--ok" role="status"><span>Thank you! Your ${escapeHtml(PLAN_NAMES[profile.plan] ?? '')} plan is active. You can publish your sites now.</span><a class="btn btn--sm btn--primary" href="#/new">Publish a site</a></div>`
      : '<div class="plan-notice plan-notice--ok" role="status"><span>Thank you! We are confirming your payment with Stripe; this page updates on its own in a few seconds.</span></div>';
  const manage = profile?.stripe_customer_id && !billing ? Button({ label: 'Manage payment and invoices', iconName: 'settings', action: 'billing-portal' }) : '';
  const status = `<div class="plan-status"><p><strong>${escapeHtml(PLAN_NAMES[profile?.plan] ?? 'Trial')}</strong> · ${escapeHtml(planStatus(profile))}</p>${manage}</div>`;
  return `${header}${viewAsBar(ctx)}${paidNotice}${overLimitNotice(usage)}${status}${billingPanel(billing)}<div class="plan-grid">${plans.map((p) => planCard(p, profile?.plan, !profile?.stripe_customer_id && !profile?.trial_ends_at)).join('')}</div>${staticIpCard(profile, staticIp)}
    <p class="plan-trial-note">7 free days on Site and Starter. We ask for a card and charge only from day 8.</p>
    <p class="muted plan-all">Every plan includes HTTPS, automatic updates from GitHub and help in Portuguese.</p>
    <p class="muted plan-foot">Daily database backups can be downloaded on the Databases page; to restore one, ask on the Help page. Secure card payment through Stripe. Need an invoice with your company's VAT number, or to pay by bank transfer? Write to us in <a class="link" href="#/support">Help</a>.</p>`;
}

/* ------------------------------------------------------------ publish assistant */

const steps = (current) => `<ol class="wizard-steps" aria-label="Steps">${['Where is your site?', 'Check the site', 'Publish'].map((label, i) =>
  `<li class="wizard-steps__item${i + 1 === current ? ' is-current' : ''}${i + 1 < current ? ' is-done' : ''}"${i + 1 === current ? ' aria-current="step"' : ''}><span class="wizard-steps__num">${i + 1 < current ? icon('check', 'sm') : i + 1}</span><span>${label}</span></li>`).join('')}</ol>`;

/**
 * The folder of the repository to publish, like Render's Root Directory: a repository with a
 * frontend/ and a backend/ publishes each one as its own site. Empty means the whole repository.
 */
function appFolderForm(found, w) {
  const options = (found.folders ?? []).map((f) => `<option value="${escapeHtml(f)}"></option>`).join('');
  return `<form class="form-grid wizard-folder" data-form="wizard-folder" novalidate>
      <div class="field"><label for="wizard-folder-name">Folder of the app</label>
        <div class="wizard-folder__row"><input id="wizard-folder-name" name="folder" type="text" maxlength="200" list="wizard-folder-list" placeholder="The whole repository" value="${escapeHtml(w.folderValue ?? found.folder ?? '')}" autocomplete="off" aria-describedby="wizard-folder-hint wizard-folder-error">
        <datalist id="wizard-folder-list">${options}</datalist>
        <button class="btn btn--sm" type="submit">Check this folder</button></div>
        <small id="wizard-folder-hint">If the repository holds a frontend and a backend, write the folder to publish here, for example backend. Leave it empty for the whole repository.</small>
        <small class="field__error" id="wizard-folder-error"${w.folderError ? '' : ' hidden'}>${escapeHtml(w.folderError ?? '')}</small></div>
    </form>`;
}

/** Step 1: where the code is. Step 2: what FBNEX found, the name, a database. Then publishing. */
async function newSite(ctx) {
  const header = PageHeader({ title: 'Publish a site', description: 'Publish your site in three steps' });
  const w = ctx.wizard ?? { step: 1 };
  if (!ctx.live) return header + Card({ body: EmptyState({ iconName: 'rocket', title: 'Sign in', text: 'Create an account to publish a site.', actions: Button({ label: 'Sign in', variant: 'primary', action: 'sign-in' }) }), bodyClass: '' });

  const who = customerProfile(ctx);
  if (!canPublish(who)) return header + accountStatus(who);
  if (w.step === 1 || w.step === 'checking') {
    let repos = [];
    try { repos = (await api.listGitHubRepositories()).repositories; } catch { /* GitHub not connected */ }
    const picker = repos.length ? `<p class="wizard-or">Or pick one of your connected repositories</p><div class="wizard-repos">${repos.map((r) =>
      `<button class="btn btn--sm" type="button" data-action="wizard-pick" data-repo="${escapeHtml(r.full_name)}" data-repo-id="${escapeHtml(String(r.repo_id))}"><span class="mono">${escapeHtml(r.full_name)}</span></button>`).join('')}</div>` : '';
    const busy = w.step === 'checking';
    return header + steps(1) + Card({ body: `<form class="form-grid" data-form="wizard-repo" novalidate>
      <div class="field"><label for="wizard-repo">Paste the link of your GitHub repository</label>
        <input id="wizard-repo" name="repo" type="text" required autocomplete="off" placeholder="https://github.com/your-name/your-site" value="${escapeHtml(w.input ?? '')}" aria-describedby="wizard-repo-error"${busy ? ' disabled' : ''}>
        <small class="field__error" id="wizard-repo-error"${w.error ? '' : ' hidden'}>${escapeHtml(w.error ?? '')}</small></div>
      <div><button class="btn btn--primary" type="submit"${busy ? ' disabled aria-busy="true"' : ''}>${busy ? 'Checking your code…' : 'Continue'}</button></div>
    </form>${picker}
    <div class="dropzone" data-dropzone tabindex="-1">
      <p class="dropzone__title">${icon('rocket', 'sm')}<strong>Or upload your site's files</strong></p>
      <p class="muted">No GitHub needed: drop the folder of your site here, or choose it. A ZIP file works too. Up to 50 MB.</p>
      <div class="btn-row">
        <label class="btn btn--sm">Choose a folder<input type="file" id="wizard-folder" webkitdirectory multiple hidden${busy ? ' disabled' : ''}></label>
        <label class="btn btn--sm">Choose a ZIP file<input type="file" id="wizard-zip" accept=".zip,application/zip" hidden${busy ? ' disabled' : ''}></label>
      </div>
    </div>` });
  }

  const found = w.result;
  const list = found.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('');
  if (!found.ok) {
    return header + steps(2) + Card({ title: 'What FBNEX found', body: `<ul class="wizard-notes">${list}</ul>
      <div class="btn-row">${Button({ label: 'Back', action: 'wizard-back' })}</div>` });
  }
  const db = (kind, label, checked) => `<label class="wizard-check"><input type="checkbox" name="${kind}"${checked ? ' checked' : ''}> <span>${label}${checked ? '<br><small class="muted">Your code seems to use one. It is connected to your site on its own.</small>' : ''}</span></label>`;
  return header + steps(2) + Card({ title: 'What FBNEX found', body: `<p class="wizard-kind">${icon('check', 'sm')}<strong>${escapeHtml(found.kind)}</strong> <span class="muted mono">${escapeHtml(found.source === 'upload' ? `${found.fileName} · ${found.fullName}` : found.fullName)}</span></p>
    ${list ? `<ul class="wizard-notes">${list}</ul>` : '<p class="muted">Ready to publish.</p>'}
    ${found.source === 'upload' ? '' : appFolderForm(found, w)}
    <form class="form-grid" data-form="wizard-publish" novalidate>
      <div class="field"><label for="wizard-name">Name of the site</label>
        <input id="wizard-name" name="name" type="text" required maxlength="40" pattern="[a-z][a-z0-9\-]{0,39}" value="${escapeHtml(w.name ?? found.suggestedName)}" aria-describedby="wizard-name-hint wizard-name-error">
        <small id="wizard-name-hint">Used in its address. Lowercase letters, numbers and dashes.</small>
        <small class="field__error" id="wizard-name-error" hidden></small></div>
      ${db('postgres', 'Also create a PostgreSQL database', found.postgres)}
      ${db('redis', 'Also create a Redis database', found.redis)}
      <div class="wizard-own-db">${externalDatabaseFields({ optional: true })}</div>
      <div class="btn-row">${Button({ label: 'Back', action: 'wizard-back' })}<button class="btn btn--primary" type="submit">${icon('rocket', 'sm')}Publish</button></div>
    </form>` });
}

/** Live progress of a publish: queue, preparing the code, starting, online (or what went wrong). */
async function publishing(ctx) {
  const header = PageHeader({ title: 'Publishing your site', description: 'This usually takes one to three minutes. You can leave this page; publishing continues.' });
  if (!ctx.live) return notFound();
  const service = await api.getServiceProgress(ctx.params.id);
  if (!service) return notFound();
  const d = service.deployment;
  const status = d?.status ?? 'queued';
  ctx.refreshWhile = ['queued', 'building', 'deploying'].includes(status);
  const order = ['queued', 'building', 'deploying', 'live'];
  const at = status === 'failed' ? -1 : order.indexOf(status);
  const labels = ['In the queue', 'Preparing your code', 'Starting your site', 'Online'];
  const track = `<ol class="progress-track">${labels.map((label, i) => {
    const done = status === 'live' || i < at;
    return `<li class="progress-track__step${done ? ' is-done' : ''}${i === at && status !== 'live' ? ' is-current' : ''}">${done ? icon('check', 'sm') : ''}<span>${label}</span></li>`;
  }).join('')}</ol>`;
  let outcome = '';
  if (status === 'live' && d.url) {
    outcome = `<div class="publish-done"><h2>Your site is online</h2><p><a class="link mono" href="${escapeHtml(d.url)}" target="_blank" rel="noopener">${escapeHtml(d.url)}</a></p>
      <div class="btn-row"><a class="btn btn--primary" href="${escapeHtml(d.url)}" target="_blank" rel="noopener">Open my site</a>${Button({ label: 'Open project', href: `#/projects/${service.project_id}` })}</div>
      <p class="muted">${service.repository ? 'Every time you send new code to GitHub, FBNEX publishes it again on its own.' : 'To change the site, open the project and use Upload a new version.'}</p></div>`;
  } else if (status === 'failed') {
    outcome = `<div class="publish-failed"><h2>Something went wrong</h2><p>${escapeHtml(friendlyError(d?.error ?? ''))}</p>
      <div class="btn-row">${d ? Button({ label: 'See what happened', href: `#/logs/${d.id}` }) : ''}${Button({ label: 'Open project', href: `#/projects/${service.project_id}` })}</div></div>`;
  }
  return header + Card({ title: service.name, body: track + outcome });
}

/* ------------------------------------------------------------ forms used in dialogs */

export function projectForm(values = { name: '', description: '' }) {
  return `<div class="field"><label for="project-name">Project name</label>
      <input id="project-name" name="name" type="text" required maxlength="60" value="${escapeHtml(values.name)}" placeholder="shop" aria-describedby="project-name-error">
      <small class="field__error" id="project-name-error" hidden></small></div>
    <div class="field"><label for="project-description">Description <span class="muted">(optional)</span></label>
      <input id="project-description" name="description" type="text" maxlength="280" value="${escapeHtml(values.description)}" placeholder="Online shop and its API"></div>`;
}

export function serviceForm() {
  return `<div class="field"><label for="service-name">Service name</label>
      <input id="service-name" name="name" type="text" required maxlength="40" pattern="[a-z][a-z0-9\\-]{0,39}" placeholder="web" aria-describedby="service-name-hint service-name-error">
      <small id="service-name-hint">Lowercase letters, numbers and dashes, starting with a letter.</small>
      <small class="field__error" id="service-name-error" hidden></small></div>
    <div class="field"><label for="service-kind">Type</label>
      <select id="service-kind" name="kind">${SERVICE_KINDS.map((k) => `<option value="${k.id}">${escapeHtml(k.label)}</option>`).join('')}</select></div>
    <div class="field"><label for="service-repo">GitHub repository <span class="muted">(optional)</span></label>
      <input id="service-repo" name="repository" type="text" maxlength="201" pattern="[A-Za-z0-9_.\\-]+/[A-Za-z0-9_.\\-]+" placeholder="owner/repository" aria-describedby="service-repo-hint service-repo-error">
      <small id="service-repo-hint">For example acme/shop. Pushes to it queue deployments once the repository is selected in Settings.</small>
      <small class="field__error" id="service-repo-error" hidden></small></div>`;
}

/** The variables dialog: current variables (managed ones read-only and masked) and a form to add one. */
export function variablesForm(list, kind) {
  // Values never show in full: a URL keeps its host with the password hidden, anything else its
  // first characters, so a screenshot sent to support gives nothing away.
  const mask = (v) => /:\/\/[^:]*:[^@]+@/.test(v) ? v.replace(/(:\/\/[^:]*:)[^@]+@/, '$1••••••@') : v.length > 8 ? `${v.slice(0, 4)}••••••` : '••••••';
  const rows = list.length
    ? `<ul class="var-list">${list.map((v) => `<li><span class="mono">${escapeHtml(v.key)}</span><span class="mono muted var-list__value">${escapeHtml(mask(v.value))}</span>${v.managed ? '<span class="badge badge--neutral">Managed</span>' : `<button class="btn btn--ghost btn--sm" type="button" data-action="delete-variable" data-id="${escapeHtml(v.id)}" data-name="${escapeHtml(v.key)}">Remove</button>`}</li>`).join('')}</ul>`
    : `<p class="muted">${['postgres', 'redis'].includes(kind) ? 'The connection URL appears here once the database is provisioned.' : 'No variables yet.'}</p>`;
  const database = ['postgres', 'redis'].includes(kind);
  // Name and value are checked on submit (app.js), since a pasted .env can replace them.
  return `${rows}
    <div class="field"><label for="var-key">Name</label>
      <input id="var-key" name="key" type="text"${database ? ' required' : ''} maxlength="64" pattern="[A-Z_][A-Z0-9_]{0,63}" placeholder="API_KEY" autocomplete="off" aria-describedby="var-key-hint var-key-error">
      <small id="var-key-hint">Capital letters, digits and underscores. Applied on the next deployment.</small>
      <small class="field__error" id="var-key-error" hidden></small></div>
    <div class="field"><label for="var-value">Value</label>
      <input id="var-value" name="value" type="text"${database ? ' required' : ''} maxlength="4000" autocomplete="off" aria-describedby="var-value-error">
      <small class="field__error" id="var-value-error" hidden></small></div>
    ${database ? '' : `<details class="env-paste"><summary>Paste a .env file</summary>
      <div class="field"><label for="var-env">Contents of the .env file</label>
        <textarea id="var-env" name="env" rows="6" spellcheck="false" autocomplete="off" placeholder="API_KEY=…&#10;STRIPE_SECRET_KEY=…" aria-describedby="var-env-hint"></textarea>
        <small id="var-env-hint">One NAME=value per line. Lines starting with # are ignored. Existing variables with the same name are replaced.</small></div>
    </details>`}`;
}

/**
 * The variables in a pasted .env file: NAME=value lines, with "export", quotes and comments handled
 * as dotenv does. Names that FBNEX does not accept (lowercase, spaces) and empty values are skipped.
 */
export function parseEnv(text) {
  const entries = {};
  const skipped = [];
  for (const raw of String(text ?? '').split(/\r?\n/).slice(0, 300)) {
    const line = raw.trim().replace(/^export\s+/, '');
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.lastIndexOf(quote) > 0) {
      value = value.slice(1, value.lastIndexOf(quote));
      if (quote === '"') value = value.replace(/\\n/g, '\n').replace(/\\"/g, '"');
    } else {
      value = value.replace(/\s+#.*$/, '');
    }
    if (!/^[A-Z_][A-Z0-9_]{0,63}$/.test(key) || !value || value.length > 4000) { skipped.push(key); continue; }
    entries[key] = value;
  }
  return { entries, skipped };
}

export function domainForm(services) {
  return `<div class="field"><label for="domain-host">Domain</label>
      <input id="domain-host" name="hostname" type="text" required maxlength="253" pattern="([A-Za-z0-9]([A-Za-z0-9\-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}" placeholder="shop.example.com" autocomplete="off" aria-describedby="domain-host-error">
      <small class="field__error" id="domain-host-error" hidden></small></div>
    <div class="field"><label for="domain-service">Web service</label>
      <select id="domain-service" name="service_id">${services.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${escapeHtml(s.project?.name ?? '')})</option>`).join('')}</select></div>`;
}

/* ------------------------------------------------------------ routes */

/** Route table. A route is the first part of the hash; `projects/<id>` opens one project. */
export function resolveRoute(path) {
  const [first, second] = path.split('/');
  if (first === 'projects' && second) return { title: 'Project', render: projectDetail, params: { id: second }, nav: 'projects' };
  if (first === 'logs' && second) return { title: 'Logs', render: logs, params: { id: second }, nav: 'logs' };
  if (first === 'plans') return { title: 'Plans', render: plansPage, params: { paid: second === 'paid' }, nav: 'plans' };
  if (first === 'publishing' && second) return { title: 'Publishing your site', render: publishing, params: { id: second }, nav: 'new' };
  const pages = {
    new: { title: 'Publish a site', render: newSite },
    admin: { title: 'Administration', render: admin },
    support: { title: 'Help', render: support },
    overview: { title: 'Overview', render: overview },
    projects: { title: 'Projects', render: projectsPage },
    deployments: { title: 'Deployments', render: deployments },
    databases: { title: 'Databases', render: databases },
    domains: { title: 'Domains', render: domains },
    logs: { title: 'Logs', render: logs },
    settings: { title: 'Settings', render: settings },
    docs: { title: 'Documentation', render: docs },
  };
  const page = pages[first];
  return page ? { ...page, params: {}, nav: first } : { title: 'Not found', render: async () => notFound(), params: {}, nav: null };
}
