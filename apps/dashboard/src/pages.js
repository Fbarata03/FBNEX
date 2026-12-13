// Pages of the dashboard. No backend exists yet (see docs/ROADMAP.md), so every list shows
// the honest empty state of a new workspace and no number is invented.
import { icon } from './icons.js';
import { Badge, Button, Card, EmptyState, Field, MetricCard, PageHeader, PreviewBanner, Tabs } from './components.js';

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

const createProjectButton = (size = '') => Button({ label: 'Create New Project', variant: 'primary', iconName: 'plus', action: 'create-project', size });
const docsLink = `<a class="link" href="#/docs">${icon('book', 'sm')}Documentation</a>`;

export const ACTIVITY_TABS = [
  { id: 'all', label: 'All', empty: 'Deployments, project changes and system events will be listed here as they happen.' },
  { id: 'deployments', label: 'Deployments', empty: 'Each build and release of your services will appear here once deployments are available.' },
  { id: 'projects', label: 'Projects', empty: 'Projects you create, rename or delete will appear here.' },
  { id: 'system', label: 'System', empty: 'Platform notices, such as maintenance windows, will appear here.' },
];

/** The body of the activity card for one tab; app.js swaps it when a tab is chosen. */
export function activityPanel(tabId) {
  const tab = ACTIVITY_TABS.find((t) => t.id === tabId) || ACTIVITY_TABS[0];
  return EmptyState({ iconName: 'activity', title: 'No activity yet', text: tab.empty });
}

function overview() {
  const welcome = `<section class="welcome" aria-labelledby="welcome-title">
    <div class="welcome__text">
      <p class="welcome__eyebrow">Cloud Infrastructure &amp; Application Deployment</p>
      <h1 id="welcome-title">Welcome to FBNEX</h1>
      <p class="welcome__slogan">Deploy. Scale. <span>Grow.</span></p>
      <div class="welcome__actions">${createProjectButton('lg')}${docsLink}</div>
    </div>
    <svg class="welcome__mark" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M2.5 21.5V12a9.5 9.5 0 0 1 19 0v9.5h-6V12a3.5 3.5 0 0 0-7 0v9.5z"/></svg>
  </section>`;

  const metrics = `<section class="metrics" aria-label="Overview metrics">
    ${MetricCard({ label: 'Projects', value: '0', note: 'Create a project to get started', iconName: 'projects' })}
    ${MetricCard({ label: 'Deployments', value: '0', note: 'None yet in this workspace', iconName: 'deployments' })}
    ${MetricCard({ label: 'Uptime', value: '—', note: 'Measured once a service is running', iconName: 'uptime' })}
    ${MetricCard({ label: 'Active Services', value: '0', note: 'No services are running', iconName: 'services' })}
  </section>`;

  const projects = Card({
    title: 'Projects',
    description: 'Your applications, databases and services, grouped by project.',
    headerRight: `<a class="link" href="#/projects">View all${icon('arrowRight', 'sm')}</a>`,
    body: EmptyState({
      iconName: 'rocket',
      title: 'Create your first project',
      text: 'A project holds the services of one application: its web app, workers and databases, with their deployments and domains.',
      actions: createProjectButton() + Button({ label: 'Read the docs', variant: 'ghost', iconName: 'book', href: '#/docs' }),
    }),
    bodyClass: '',
  });

  const activity = Card({
    title: 'Recent Activity',
    headerRight: Tabs({ id: 'activity', label: 'Filter activity', items: ACTIVITY_TABS, selected: 'all' }),
    body: `<div id="activity-panel" role="tabpanel" aria-labelledby="activity-tab-all">${activityPanel('all')}</div>`,
    bodyClass: '',
  });

  const plan = Card({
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
      ${Button({ label: 'Upgrade plan', variant: 'primary', iconName: 'sparkle', action: 'upgrade', extraClass: 'btn--block' })}`,
  });

  return `${PreviewBanner()}${welcome}${metrics}
    <div class="grid-main">
      <div class="stack">${projects}${activity}</div>
      <div class="stack">${plan}</div>
    </div>`;
}

function projects() {
  return PageHeader({ title: 'Projects', description: 'Group the services of one application: web apps, workers and databases.', actions: createProjectButton() })
    + Card({ body: EmptyState({ iconName: 'projects', title: 'No projects yet', text: 'Projects you create will be listed here with their services, environments and latest deployment.', actions: createProjectButton() }), bodyClass: '' });
}

function deployments() {
  return PageHeader({ title: 'Deployments', description: 'Every build and release of your services, newest first.' })
    + Card({ body: EmptyState({ iconName: 'deployments', title: 'No deployments yet', text: 'Deployments start from a GitHub push once a repository is connected to a project. Repository connection arrives in a later phase.', actions: Button({ label: 'Connect GitHub', iconName: 'github', action: 'connect-github' }) }), bodyClass: '' });
}

function databases() {
  return PageHeader({ title: 'Databases', description: 'Managed PostgreSQL and Redis, reachable from your services over the private network.' })
    + Card({ body: EmptyState({ iconName: 'databases', title: 'No databases yet', text: 'Databases are created inside a project. Create a project first, then add PostgreSQL or Redis to it.', actions: createProjectButton() }), bodyClass: '' });
}

function domains() {
  return PageHeader({ title: 'Domains', description: 'Custom domains with HTTPS certificates issued and renewed automatically.' })
    + Card({ body: EmptyState({ iconName: 'domains', title: 'No domains yet', text: 'Point a CNAME record at one of your services and it will be listed here with its certificate status.' }), bodyClass: '' });
}

function logs() {
  return PageHeader({ title: 'Logs', description: 'Output of your builds and running services, searchable in one place.' })
    + Card({ title: 'Live logs', headerRight: Badge('No sources', 'neutral'), body: `<div class="log-frame" role="status">No log lines yet. Logs stream here once a service is deployed.</div>` });
}

function settings() {
  const general = Card({
    title: 'Workspace',
    description: 'These settings can be saved once accounts exist.',
    body: `<div class="form-grid">
      ${Field({ id: 'ws-name', label: 'Workspace name', value: 'My workspace', hint: 'Shown in the sidebar and in invitations.' })}
      ${Field({ id: 'ws-region', label: 'Default region', value: 'Not chosen', hint: 'Regions are announced with the first compute release.' })}
    </div>`,
  });
  const account = Card({
    title: 'Account',
    headerRight: Badge('Not signed in', 'warning'),
    body: `<p class="muted" style="margin:0 0 16px">Sign-in arrives with the next phase. Until then the dashboard runs in preview mode.</p>
      ${Button({ label: 'Sign in', iconName: 'lock', action: 'sign-in' })}`,
  });
  const billing = Card({
    title: 'Plan and billing',
    headerRight: Badge('Free', 'accent'),
    body: `<p class="muted" style="margin:0 0 16px">No payment method is needed during the preview.</p>
      ${Button({ label: 'Upgrade plan', iconName: 'sparkle', action: 'upgrade' })}`,
  });
  return PageHeader({ title: 'Settings', description: 'Workspace, account and plan.' }) + `<div class="stack">${general}${account}${billing}</div>`;
}

function docs() {
  return PageHeader({ title: 'Documentation', description: 'Guides for projects, deployments, databases and domains.' })
    + Card({ body: EmptyState({ iconName: 'book', title: 'Documentation is being written', text: 'Guides will be published with the features they describe. The current project plan is in docs/ROADMAP.md in the repository.', actions: Button({ label: 'Back to Overview', iconName: 'overview', href: '#/overview' }) }), bodyClass: '' });
}

function notFound() {
  return Card({ body: EmptyState({ iconName: 'info', title: 'Page not found', text: 'This address does not match any page in the dashboard.', actions: Button({ label: 'Go to Overview', variant: 'primary', href: '#/overview' }) }), bodyClass: '' });
}

/** Route table: hash path to title and renderer. */
export const PAGES = {
  overview: { title: 'Overview', render: overview },
  projects: { title: 'Projects', render: projects },
  deployments: { title: 'Deployments', render: deployments },
  databases: { title: 'Databases', render: databases },
  domains: { title: 'Domains', render: domains },
  logs: { title: 'Logs', render: logs },
  settings: { title: 'Settings', render: settings },
  docs: { title: 'Documentation', render: docs },
};
export const NOT_FOUND = { title: 'Not found', render: notFound };
