// Pages of the dashboard. Each renders in one of two modes:
// - preview: Supabase is not configured; honest empty states, nothing is stored.
// - live: signed in; real data read through api.js, protected by row level security.
// Runtime state (deployments, running services, logs) is written only by the FBNEX Cloud Engine
// (services/engine), so the dashboard never claims a service is running when it is not.
import { icon } from './icons.js';
import { Badge, Button, Card, EmptyState, Field, PageHeader, PreviewBanner, Tabs, escapeHtml } from './components.js';
import * as api from './api.js';

/** Sidebar entries, in order. `path` is the hash route. */
export const NAV_ITEMS = [
  { path: 'overview', label: 'Overview', iconName: 'overview' },
  { path: 'projects', label: 'Projects', iconName: 'projects' },
  { path: 'deployments', label: 'Deployments', iconName: 'deployments' },
  { path: 'databases', label: 'Databases', iconName: 'databases' },
  { path: 'domains', label: 'Domains', iconName: 'domains' },
  { path: 'logs', label: 'Logs', iconName: 'logs' },
  { path: 'settings', label: 'Settings', iconName: 'settings' },
];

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

const createProjectButton = (size = '') => Button({ label: 'Create New Project', variant: 'primary', iconName: 'plus', action: 'create-project', size });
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

/** The activity list for one tab. `events` is null in preview mode. */
export function activityPanel(tabId, events = null) {
  const tab = ACTIVITY_TABS.find((t) => t.id === tabId) || ACTIVITY_TABS[0];
  const visible = (events ?? []).filter((e) => tab.id === 'all' || e.kind === tab.id || (tab.id === 'project' && e.kind === 'service'));
  if (!visible.length) return EmptyState({ iconName: 'activity', title: 'No activity yet', text: tab.empty });
  return `<ul class="feed">${visible.map((e) => `<li class="feed__item">
      <span class="feed__icon">${icon(ACTIVITY_ICON[e.kind] ?? 'info', 'sm')}</span>
      <p><span class="feed__kind">${e.kind === 'service' ? 'Service' : e.kind === 'project' ? 'Project' : 'Event'}</span>
        <strong>${escapeHtml(e.subject)}</strong> ${escapeHtml(e.action)}</p>
      ${timeTag(e.created_at)}
    </li>`).join('')}</ul>`;
}

/* ------------------------------------------------------------ shared pieces */

/** The page title of the overview: who is here and the one main action. */
function overviewHead(name) {
  return `<header class="page-head">
    <div><h1 id="welcome-title">${name ? `Welcome back, ${escapeHtml(name)}` : 'Welcome to FBNEX'}</h1>
      <p>Deploy. Scale. Grow.</p></div>
    <div class="page-head__actions">${docsLink}${createProjectButton()}</div>
  </header>`;
}

/** One quiet line of counts, read left to right like a departures board. */
function stats({ projects, services, deployments, activeServices }) {
  const item = (label, value, note = '') => `<div><dt>${label}</dt><dd>${value}${note ? `<small>${note}</small>` : ''}</dd></div>`;
  return `<dl class="stats" aria-label="Workspace counts">
    ${item('Projects', projects)}
    ${item('Services', services, services ? 'configured' : '')}
    ${item('Deployments', deployments)}
    ${item('Running now', activeServices, activeServices ? '' : 'none yet')}
  </dl>`;
}

/**
 * The route to a first deploy, set as a wayfinding sign: done steps struck through,
 * the current step on the orange plate with its action, later steps marked as coming.
 */
function route({ projects, firstProjectId, services, deployments = 0 }) {
  const steps = [
    { name: 'Create a project', hint: 'One per application', done: projects > 0, action: Button({ label: 'Create project', action: 'create-project', size: 'sm', extraClass: 'route__go' }) },
    { name: 'Add its services', hint: 'Web, worker, cron or database', done: services > 0, action: firstProjectId ? Button({ label: 'Open project', href: `#/projects/${firstProjectId}`, size: 'sm', extraClass: 'route__go' }) : '' },
    { name: 'Connect GitHub', hint: 'Install the app, pick a repository', done: deployments > 0, action: Button({ label: 'Open Settings', href: '#/settings', size: 'sm', extraClass: 'route__go' }) },
    { name: 'Deploy', hint: 'Push, or press Deploy on a service', done: deployments > 0, action: firstProjectId ? Button({ label: 'Open project', href: `#/projects/${firstProjectId}`, size: 'sm', extraClass: 'route__go' }) : '' },
  ];
  const current = steps.findIndex((s) => !s.done && !s.soon);
  return `<section class="route" aria-labelledby="route-title">
    <h2 class="route__title" id="route-title">Your route to a first deploy</h2>
    <ol class="route__steps">${steps.map((s, i) => {
      const state = s.done ? 'done' : i === current ? 'current' : 'next';
      return `<li class="route__step route__step--${state}"${i === current ? ' aria-current="step"' : ''}>
        <span class="route__num" aria-hidden="true">${s.done ? icon('check', 'sm') : i + 1}</span>
        <span class="route__name">${s.name}${s.done ? '<span class="sr-only"> (done)</span>' : ''}</span>
        <span class="route__hint">${s.hint}</span>
        ${i === current ? s.action : ''}
      </li>`;
    }).join('')}</ol>
  </section>`;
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

function planCard() {
  return Card({
    title: 'Subscription',
    headerRight: Badge('Current plan', 'accent'),
    extraClass: 'plan',
    body: `<p class="plan__name">Free ${Badge('Preview', 'warning')}</p>
      <p>You are on the Free plan while FBNEX is in preview.</p>
      <ul class="plan__list">
        <li>${icon('check', 'sm')}<span>No payment details needed</span></li>
        <li>${icon('check', 'sm')}<span>Plan limits are published before launch</span></li>
        <li>${icon('check', 'sm')}<span>Paid plans will add more resources and team seats</span></li>
      </ul>
      ${Button({ label: 'See paid plans', action: 'upgrade', extraClass: 'btn--block' })}`,
  });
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

async function overview(ctx) {
  if (!ctx.live) {
    const projects = Card({ title: 'Projects', description: 'Your applications, databases and services, grouped by project.', body: projectsEmpty(), bodyClass: '' });
    const zero = { projects: 0, services: 0, deployments: 0, activeServices: 0 };
    return `${PreviewBanner()}${overviewHead('')}${stats(zero)}${route({ ...zero, firstProjectId: null })}
      <div class="grid-main"><div class="stack">${projects}${activityCard(null)}</div><div class="stack">${planCard()}</div></div>`;
  }
  const [counts, projects, events] = await Promise.all([api.getOverviewCounts(), api.listProjects(), api.listActivity(20)]);
  ctx.activity = events;
  const services = projects.reduce((n, p) => n + p.services.length, 0);
  const projectsCard = Card({
    title: 'Projects',
    description: 'Your applications, databases and services, grouped by project.',
    headerRight: projects.length ? `<a class="link" href="#/projects">View all${icon('arrowRight', 'sm')}</a>` : '',
    body: projects.length ? projectRows(projects.slice(0, 5)) : projectsEmpty(),
    bodyClass: '',
  });
  return `${overviewHead(ctx.profile?.display_name)}${stats({ ...counts, services })}${route({ projects: projects.length, firstProjectId: projects[0]?.id ?? null, services, deployments: counts.deployments })}
    <div class="grid-main"><div class="stack">${projectsCard}${activityCard(events)}</div><div class="stack">${planCard()}</div></div>`;
}

async function projectsPage(ctx) {
  const header = PageHeader({ title: 'Projects', description: 'Group the services of one application: web apps, workers and databases.', actions: createProjectButton() });
  if (!ctx.live) return header + Card({ body: EmptyState({ iconName: 'projects', title: 'No projects yet', text: 'Projects you create will be listed here with their services, environments and latest deployment.', actions: createProjectButton() }), bodyClass: '' });
  const projects = await api.listProjects();
  return header + Card({
    body: projects.length ? projectRows(projects) : EmptyState({ iconName: 'projects', title: 'No projects yet', text: 'Create a project, then add the services and databases of your application to it.', actions: createProjectButton() }),
    bodyClass: '',
  });
}

async function projectDetail(ctx) {
  if (!ctx.live) return notFound();
  const project = await api.getProject(ctx.params.id);
  if (!project) return notFound('This project does not exist or belongs to another account.');
  const metrics = await api.latestMetrics(project.services.filter((s) => s.status === 'running').map((s) => s.id)).catch(() => ({}));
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
          <td>${s.repository ? `<span class="mono">${escapeHtml(s.repository)}</span>` : '<span class="muted">None</span>'}</td>
          <td>${statusBadge(SERVICE_STATUS, s.status)}${s.status === 'running' ? usageLine(metrics[s.id]) : ''}</td>
          <td class="table__actions"><div class="btn-row btn-row--end">${DEPLOYABLE.includes(s.kind) ? `<button class="btn btn--sm" type="button" data-action="deploy-service" data-id="${escapeHtml(s.id)}" data-name="${escapeHtml(s.name)}">${DATABASES.includes(s.kind) ? (s.status === 'running' ? 'Restart' : 'Provision') : 'Deploy'}</button>` : ''}<button class="btn btn--ghost btn--sm" type="button" data-action="service-variables" data-id="${escapeHtml(s.id)}" data-name="${escapeHtml(s.name)}" data-kind="${escapeHtml(s.kind)}">Variables</button><button class="btn btn--ghost btn--sm" type="button" data-action="delete-service" data-id="${escapeHtml(s.id)}" data-name="${escapeHtml(s.name)}">Remove</button></div></td>
        </tr>`).join('')}</tbody></table></div>`
    : EmptyState({ iconName: 'services', title: 'No services yet', text: 'Add the parts of this application: a web service, a worker, a cron job or a database.', actions: Button({ label: 'Add service', variant: 'primary', iconName: 'plus', action: 'add-service' }) });
  return `<p class="back"><a class="link" href="#/projects">${icon('arrowRight', 'sm')}All projects</a></p>
    <div data-project-id="${id}" data-project-name="${escapeHtml(project.name)}" data-project-description="${escapeHtml(project.description)}">
    ${PageHeader({ title: project.name, description: project.description || 'No description', actions })}
    <div class="note" role="note">${icon('info', 'sm')}<span>${ENGINE_NOTE}</span></div>
    ${Card({ title: 'Services', description: `${project.services.length} ${project.services.length === 1 ? 'service' : 'services'}`, headerRight: project.services.length ? Button({ label: 'Add service', variant: 'primary', iconName: 'plus', action: 'add-service' }) : '', body: services, bodyClass: '' })}
    </div>`;
}

function deploymentStatus(d) {
  const link = d.status === 'live' && d.url ? `<br><a class="link mono" href="${escapeHtml(d.url)}" target="_blank" rel="noopener">${escapeHtml(d.url.replace(/^https?:\/\//, ''))}</a>` : '';
  const error = d.status === 'failed' && d.error ? `<br><span class="muted">${escapeHtml(d.error)}</span>` : '';
  return statusBadge(DEPLOY_STATUS, d.status) + link + error;
}

async function deployments(ctx) {
  const header = PageHeader({ title: 'Deployments', description: 'Every build and release of your services, newest first.' });
  const empty = EmptyState({ iconName: 'deployments', title: 'No deployments yet', text: 'A deployment starts when you push to a connected repository, or when you press Deploy on a web service or worker in a project.', actions: Button({ label: 'Go to Projects', iconName: 'projects', href: '#/projects' }) });
  if (!ctx.live) return header + Card({ body: empty, bodyClass: '' });
  const list = await api.listDeployments();
  if (!list.length) return header + Card({ body: empty, bodyClass: '' });
  ctx.refreshWhile = list.some((d) => IN_PROGRESS.includes(d.status));
  return header + Card({ body: `<div class="table-wrap"><table class="table">
      <thead><tr><th scope="col">Commit</th><th scope="col">Service</th><th scope="col">Status</th><th scope="col">Started</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${list.map((d) => `<tr>
        <td><strong>${escapeHtml(d.commit_message || 'Manual deployment')}</strong>${d.commit_sha ? `<br><span class="mono muted">${escapeHtml(d.commit_sha.slice(0, 7))}</span>` : ''}</td>
        <td>${escapeHtml(d.service?.name ?? '')}<br><span class="muted">${escapeHtml(d.service?.project?.name ?? '')}</span></td>
        <td>${deploymentStatus(d)}</td>
        <td>${timeTag(d.created_at)}</td>
        <td class="table__actions"><div class="btn-row btn-row--end"><a class="btn btn--ghost btn--sm" href="#/logs/${escapeHtml(d.id)}">Logs</a>${d.status === 'superseded' && d.commit_sha ? `<button class="btn btn--sm" type="button" data-action="rollback" data-id="${escapeHtml(d.id)}" data-commit="${escapeHtml(d.commit_sha.slice(0, 7))}">Roll back</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>`, bodyClass: '' });
}

async function databases(ctx) {
  const header = PageHeader({ title: 'Databases', description: 'Managed PostgreSQL and Redis, reachable from your services over the private network.' });
  if (!ctx.live) return header + Card({ body: EmptyState({ iconName: 'databases', title: 'No databases yet', text: 'Databases are created inside a project. Create a project first, then add PostgreSQL or Redis to it.', actions: createProjectButton() }), bodyClass: '' });
  const list = await api.listDatabases();
  if (!list.length) return header + Card({ body: EmptyState({ iconName: 'databases', title: 'No databases yet', text: 'Open a project and add a PostgreSQL or Redis service to it.', actions: Button({ label: 'Go to Projects', variant: 'primary', iconName: 'projects', href: '#/projects' }) }), bodyClass: '' });
  const metrics = await api.latestMetrics(list.filter((d) => d.status === 'running').map((d) => d.id)).catch(() => ({}));
  const backups = await api.latestBackups(list.map((d) => d.id)).catch(() => ({}));
  const backupCell = (d) => {
    const b = backups[d.id];
    if (!b) return `<span class="muted">${d.status === 'running' ? 'First backup within a day' : 'None'}</span>`;
    return `${timeTag(b.created_at)} <span class="muted">· ${formatBytes(b.size_bytes)}</span><br><button class="btn btn--ghost btn--sm" type="button" data-action="download-backup" data-path="${escapeHtml(b.path)}">Download</button>`;
  };
  const note = 'Backed up every day to private storage outside the server, kept 7 days. Each database runs in its own container with a persistent volume, on the private network of its project. Services of that project receive its address as <span class="mono">DATABASE_URL</span> (PostgreSQL) or <span class="mono">REDIS_URL</span> (Redis); it is never reachable from the internet.';
  return header + `<div class="note" role="note">${icon('info', 'sm')}<span>${note}</span></div>` + Card({ body: `<div class="table-wrap"><table class="table">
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
  const targets = services.filter((s) => s.url).map((s) => {
    const host = new URL(s.url).host;
    const ip = host.match(/(\d+-\d+-\d+-\d+)\.sslip\.io$/)?.[1].replaceAll('-', '.');
    return `<li><strong>${escapeHtml(s.name)}</strong> <span class="muted">(${escapeHtml(s.project?.name ?? '')})</span>: CNAME to <span class="mono">${escapeHtml(host)}</span>${ip ? `, or an A record to <span class="mono">${escapeHtml(ip)}</span>` : ''}</li>`;
  }).join('');
  const how = `<div class="note" role="note">${icon('info', 'sm')}<span>At your domain registrar, add a DNS record for the name you want. ${targets ? `<ul class="dns-targets">${targets}</ul>` : 'Deploy a web service first: its address is the target of the record.'} Add the TXT record shown next to the domain as well: it proves the domain is yours. FBNEX checks both records every minute and issues the certificate on the first visit.</span></div>`;
  const DOMAIN_STATUS = { pending: ['Waiting for DNS', 'warning'], active: ['Active', 'success'], error: ['DNS changed', 'danger'] };
  const body = list.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th scope="col">Domain</th><th scope="col">Service</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${list.map((d) => `<tr>
        <td>${d.status === 'active' ? `<a class="link mono" href="https://${escapeHtml(d.hostname)}" target="_blank" rel="noopener">${escapeHtml(d.hostname)}</a>` : `<span class="mono">${escapeHtml(d.hostname)}</span>`}</td>
        <td>${escapeHtml(d.service?.name ?? '')}<br><span class="muted">${escapeHtml(d.service?.project?.name ?? '')}</span></td>
        <td>${statusBadge(DOMAIN_STATUS, d.status)}${d.last_error ? `<br><span class="muted">${escapeHtml(d.last_error)}</span>` : ''}${d.status === 'active' ? '' : `<br><span class="muted">Prove it is yours: TXT record</span> <span class="mono">_fbnex.${escapeHtml(d.hostname)}</span> <span class="muted">=</span> <span class="mono">fbnex-verify=${escapeHtml(d.verification_token ?? '')}</span>`}</td>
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
  return header + Card({ title, description: deployment.commit_message || 'Manual deployment', headerRight: deploymentStatus(deployment), body, bodyClass: '' });
}

async function settings(ctx) {
  const billing = Card({
    title: 'Plan and billing',
    headerRight: Badge('Free', 'accent'),
    body: `<p class="muted" style="margin:0 0 16px">No payment method is needed during the preview.</p>${Button({ label: 'Upgrade plan', iconName: 'sparkle', action: 'upgrade' })}`,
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
  const access = p.can_deploy
    ? `Deploy access: approved, up to ${escapeHtml(String(p.service_limit))} services running at once.`
    : 'Deploy access: waiting for review. You can set up projects now; running code on FBNEX starts once your account is approved.';
  const account = Card({ title: 'Account', headerRight: Badge('Signed in', 'success'), body: `<p class="muted" style="margin:0 0 8px">Signed in as ${escapeHtml(p.email)}.</p><p class="muted" style="margin:0 0 16px">${access}</p>
      <div class="btn-row">${Button({ label: 'Send password reset email', iconName: 'lock', action: 'reset-password' })}${Button({ label: 'Sign out', action: 'sign-out', variant: 'ghost' })}</div>` });
  return PageHeader({ title: 'Settings', description: 'Profile, account, GitHub and plan.' }) + `<div class="stack">${profile}${githubCard}${account}${billing}</div>`;
}

/** The getting-started guide: what FBNEX runs, how, and its current limits. */
const GUIDE = [
  ['Your account', `<p>Create an account and confirm your email. You can set up projects straight away. Running code on FBNEX starts once your account is approved; Settings shows your status and how many services you may run at once (3 to start).</p>`],
  ['Projects and services', `<p>A project groups the parts of one application. Add a <strong>web service</strong> (a site or an API), a <strong>worker</strong> (runs in the background), or a <strong>PostgreSQL</strong> or <strong>Redis</strong> database.</p>`],
  ['Deploying from GitHub', `<p>In Settings, connect GitHub and choose the repository of each project; every push to its default branch then deploys on its own. A public repository also works by typing <span class="mono">owner/repository</span> on the service and pressing <strong>Deploy</strong>.</p>
    <p>FBNEX uses the <span class="mono">Dockerfile</span> of the repository, or recognises Node.js (<span class="mono">package.json</span> with a <span class="mono">start</span> or <span class="mono">build</span> script), Python (<span class="mono">requirements.txt</span> with a <span class="mono">Procfile</span>, <span class="mono">main.py</span> or <span class="mono">app.py</span>), Go (<span class="mono">go.mod</span>) and static sites (<span class="mono">index.html</span>). Your app must listen on <span class="mono">0.0.0.0</span> and the port in the <span class="mono">PORT</span> variable.</p>
    <p>A new version receives traffic only after it answers; if it fails, the previous one keeps serving. <strong>Roll back</strong> on the Deployments page redeploys an earlier commit.</p>`],
  ['Variables and databases', `<p><strong>Variables</strong> on a service sets its environment variables; changes apply on the next deployment. Press <strong>Provision</strong> on a database: the services of the same project then receive <span class="mono">DATABASE_URL</span> or <span class="mono">REDIS_URL</span>. Databases are private to their project and backed up every day for 7 days; download a backup on the Databases page.</p>`],
  ['Domains', `<p>Every web service gets an HTTPS address. To use your own domain, add it on the Domains page, then create two DNS records at your registrar: the address shown there (CNAME or A) and the TXT record that proves the domain is yours. The certificate is issued on the first visit.</p>`],
  ['Logs and usage', `<p>The Logs page shows the build and the running output of each deployment. Each running service shows its CPU, memory and restarts; samples are kept for 24 hours.</p>`],
  ['Limits during the preview', `<p>Each service runs with up to 1 GB of memory, 1 CPU and 256 processes. Builds stop after 30 minutes. Cron jobs and restoring a backup from the dashboard are not available yet. FBNEX is free during the preview.</p>`],
  ['Help', `<p>Write to us through <a class="link" href="https://github.com/Fbarata03/FBNEX/issues" target="_blank" rel="noopener">GitHub Issues</a>, with the project name and what you expected to happen. Never paste passwords or keys there. Service status: <a class="link" href="https://fbnex-status.51-170-51-10.sslip.io/" target="_blank" rel="noopener">engine health</a>.</p>`],
];

async function docs() {
  const toc = `<ol class="guide-toc">${GUIDE.map(([title]) => `<li>${escapeHtml(title)}</li>`).join('')}</ol>`;
  const sections = GUIDE.map(([title, body], i) => `<section class="guide" aria-labelledby="guide-${i}-title"><h2 id="guide-${i}-title">${i + 1}. ${escapeHtml(title)}</h2>${body}</section>`).join('');
  return PageHeader({ title: 'Documentation', description: 'How to deploy on FBNEX: from an account to a running service with its database and domain.' })
    + Card({ title: 'Getting started', body: toc + sections });
}

function notFound(text = 'This address does not match any page in the dashboard.') {
  return Card({ body: EmptyState({ iconName: 'info', title: 'Page not found', text, actions: Button({ label: 'Go to Overview', variant: 'primary', href: '#/overview' }) }), bodyClass: '' });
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
      <small id="service-repo-hint">For example Fbarata03/FBNEX. Pushes to it queue deployments once the repository is selected in Settings.</small>
      <small class="field__error" id="service-repo-error" hidden></small></div>`;
}

/** The variables dialog: current variables (managed ones read-only and masked) and a form to add one. */
export function variablesForm(list, kind) {
  const mask = (v) => v.replace(/(:\/\/[^:]*:)[^@]+@/, '$1••••••@');
  const rows = list.length
    ? `<ul class="var-list">${list.map((v) => `<li><span class="mono">${escapeHtml(v.key)}</span><span class="mono muted var-list__value">${escapeHtml(v.managed ? mask(v.value) : v.value)}</span>${v.managed ? '<span class="badge badge--neutral">Managed</span>' : `<button class="btn btn--ghost btn--sm" type="button" data-action="delete-variable" data-id="${escapeHtml(v.id)}" data-name="${escapeHtml(v.key)}">Remove</button>`}</li>`).join('')}</ul>`
    : `<p class="muted">${['postgres', 'redis'].includes(kind) ? 'The connection URL appears here once the database is provisioned.' : 'No variables yet.'}</p>`;
  return `${rows}
    <div class="field"><label for="var-key">Name</label>
      <input id="var-key" name="key" type="text" required maxlength="64" pattern="[A-Z_][A-Z0-9_]{0,63}" placeholder="API_KEY" autocomplete="off" aria-describedby="var-key-hint var-key-error">
      <small id="var-key-hint">Capital letters, digits and underscores. Applied on the next deployment.</small>
      <small class="field__error" id="var-key-error" hidden></small></div>
    <div class="field"><label for="var-value">Value</label>
      <input id="var-value" name="value" type="text" required maxlength="4000" autocomplete="off" aria-describedby="var-value-error">
      <small class="field__error" id="var-value-error" hidden></small></div>`;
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
  const pages = {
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
