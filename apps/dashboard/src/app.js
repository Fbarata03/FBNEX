// FBNEX Dashboard: session check, shell, hash router, dialogs, popovers and command palette.
import { icon } from './icons.js';
import { escapeHtml } from './components.js';
import * as api from './api.js';
import { startTranslation, setLanguage } from './i18n.js';
import { inspectRepository, parseRepository } from './inspect.js';
import { describeZip, filesFromDrop, zipFolderInput } from './upload.js';
import { NAV_GROUPS, NAV_ITEMS, PLAN_NAMES, viewAsPlan, activityPanel, canPublish, DB_PROVIDERS, domainForm, projectForm, resolveRoute, serviceForm, variablesForm, parseEnv } from './pages.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** Shared state for pages: `live` is true when signed in to Supabase. */
const ctx = { live: false, profile: null, activity: null, params: {}, title: '', refreshWhile: false };
const REFRESH_MS = 4000;
let refreshTimer = null;

/* ------------------------------------------------------------ placeholder dialogs
   Actions that are not available yet open one of these instead of pretending to work. */
const PLACEHOLDERS = {
  'create-project': {
    iconName: 'rocket',
    title: 'Connect the backend to create projects',
    text: 'The dashboard runs in preview mode because Supabase is not configured. Add the project URL and anon key to apps/dashboard/config.js to sign in and create projects.',
    points: [],
  },
  'connect-github': {
    iconName: 'github',
    title: 'GitHub connection is not available yet',
    text: 'Connecting repositories needs a signed-in account. In preview mode nothing is stored.',
    points: ['Install the FBNEX app on your GitHub account', 'Pick the repositories to deploy', 'Every push to the main branch starts a deployment'],
  },
  'sign-in': {
    iconName: 'lock',
    title: 'The backend is not configured',
    text: 'Sign-in uses Supabase Auth. Add the project URL and anon key to apps/dashboard/config.js, apply the migration in infra/supabase, and reload.',
    points: [],
  },
};

function openPlaceholder(key) {
  const p = PLACEHOLDERS[key];
  if (!p) return;
  $('#placeholder-icon').innerHTML = icon(p.iconName, 'lg');
  $('#placeholder-title').textContent = p.title;
  $('#placeholder-text').textContent = p.text;
  const body = $('#placeholder-body');
  body.hidden = p.points.length === 0;
  body.innerHTML = p.points.length ? `<p style="margin:0 0 8px">When it is ready you will:</p><ul>${p.points.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>` : '';
  closePopovers();
  $('#placeholder-dialog').showModal();
}

/* ------------------------------------------------------------ toast */
let toastTimer;
function toast(message, tone = 'success') {
  const el = $('#toast');
  el.className = `toast toast--${tone}`;
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}

/* ------------------------------------------------------------ form and confirm dialogs */

/** Checks one field and shows or clears its error line; returns true when it is valid. */
function checkField(field) {
  const error = field.form?.querySelector(`#${field.id}-error`);
  if (!error) return true;
  const blank = field.required && field.value.trim() === '';
  const ok = !blank && field.checkValidity();
  field.toggleAttribute('aria-invalid', !ok);
  error.hidden = ok;
  error.textContent = ok ? '' : blank ? 'This field is required.' : field.validity.patternMismatch ? 'Use the format shown above.' : field.validationMessage;
  return ok;
}

/** Validates every field of a form on submit; focuses the first one to fix. */
function validate(form) {
  // Pasted values often carry a leading or trailing space, which would fail a pattern.
  $$('input:not([type=password])', form).forEach((field) => { field.value = field.value.trim(); });
  const firstBad = $$('input, select', form).find((field) => !checkField(field)) ?? null;
  $$('input, select', form).forEach(checkField);
  firstBad?.focus();
  return !firstBad;
}

// A field marked invalid is checked again as it is corrected, so its error clears.
document.addEventListener('input', (e) => {
  if (e.target.matches?.('[aria-invalid]')) checkField(e.target);
});

async function runBusy(button, task) {
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  try { return await task(); } finally { button.disabled = false; button.removeAttribute('aria-busy'); }
}

function openForm({ title, description, fields, submitLabel, onSubmit }) {
  const dialog = $('#form-dialog');
  const form = $('#form-dialog-form');
  $('#form-dialog-title').textContent = title;
  $('#form-dialog-text').textContent = description;
  $('#form-dialog-fields').innerHTML = fields;
  $('#form-dialog-error').hidden = true;
  const submit = $('#form-dialog-submit');
  submit.textContent = submitLabel;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!validate(form)) return;
    const values = Object.fromEntries(new FormData(form).entries());
    for (const key of Object.keys(values)) values[key] = String(values[key]).trim();
    try {
      await runBusy(submit, () => onSubmit(values));
      dialog.close();
    } catch (err) {
      $('#form-dialog-error').textContent = err.message;
      $('#form-dialog-error').hidden = false;
    }
  };
  closePopovers();
  dialog.showModal();
  form.querySelector('input')?.focus();
}

function openConfirm({ title, text, confirmLabel, onConfirm }) {
  const dialog = $('#confirm-dialog');
  $('#confirm-title').textContent = title;
  $('#confirm-text').textContent = text;
  $('#confirm-error').hidden = true;
  const button = $('#confirm-submit');
  button.textContent = confirmLabel;
  button.onclick = async () => {
    try {
      await runBusy(button, onConfirm);
      dialog.close();
    } catch (err) {
      $('#confirm-error').textContent = err.message;
      $('#confirm-error').hidden = false;
    }
  };
  closePopovers();
  dialog.showModal();
}

/* ------------------------------------------------------------ live actions */

const currentProject = () => {
  const el = $('[data-project-id]');
  return el ? { id: el.dataset.projectId, name: el.dataset.projectName, description: el.dataset.projectDescription } : null;
};

const ACTIONS = {
  'copy-text': async (target) => {
    await navigator.clipboard.writeText(target.dataset.text);
    toast('Copied.');
  },
  'disconnect-app': (target) => openConfirm({
    title: `Disconnect ${target.dataset.name}?`,
    text: 'It stops managing your sites at once. You can connect it again later.', confirmLabel: 'Disconnect',
    onConfirm: async () => {
      await api.disconnectApp(target.dataset.id);
      toast(`${target.dataset.name} disconnected.`);
      await render();
    },
  }),
  'connect-github': async () => {
    const url = await api.startGitHubApp();
    location.assign(url);
  },
  'sync-github': async () => {
    await api.syncGitHubRepositories();
    toast('GitHub repositories synchronized.');
    await render();
  },
  'save-github-repository': async (target) => {
    const repoId = Number(target.dataset.repoId);
    const select = $(`[data-github-project="${repoId}"]`);
    const projectId = select?.value || null;
    if (!projectId) {
      await api.selectGitHubRepository(repoId, false, null);
      toast('Repository removed from the FBNEX project.');
    } else {
      await api.selectGitHubRepository(repoId, true, projectId);
      toast('Repository selected.');
    }
    await render();
  },
  'create-project': () => openForm({
    title: 'Create a project', description: 'A project groups the services of one application.', fields: projectForm(), submitLabel: 'Create project',
    onSubmit: async (v) => { const id = await api.createProject(v); toast(`Project ${v.name} created.`); location.hash = `#/projects/${id}`; },
  }),
  'edit-project': () => {
    const p = currentProject();
    openForm({
      title: 'Edit project', description: 'Rename the project or change its description.', fields: projectForm(p), submitLabel: 'Save changes',
      onSubmit: async (v) => { await api.updateProject(p.id, v); toast('Project updated.'); await render(); },
    });
  },
  'delete-project': () => {
    const p = currentProject();
    openConfirm({
      title: `Delete ${p.name}?`, text: 'The project and all of its services are deleted. This cannot be undone.', confirmLabel: 'Delete project',
      onConfirm: async () => { await api.deleteProject(p.id); toast(`Project ${p.name} deleted.`); location.hash = '#/projects'; },
    });
  },
  'add-service': () => {
    const p = currentProject();
    openForm({
      title: 'Add a service', description: `Web services and workers in ${p.name} are built and run in containers by the FBNEX Cloud Engine.`, fields: serviceForm(), submitLabel: 'Add service',
      onSubmit: async (v) => { await api.createService(p.id, v); toast(`Service ${v.name} added.`); await render(); },
    });
  },
  'deploy-service': async (target) => {
    await runBusy(target, () => api.requestDeploy(target.dataset.id));
    toast(`Deployment of ${target.dataset.name} queued.`);
    location.hash = '#/deployments';
  },
  rollback: (target) => openConfirm({
    title: `Roll back to ${target.dataset.commit}?`, text: 'A new deployment of that commit is built and replaces the current one once it is healthy.', confirmLabel: 'Roll back',
    onConfirm: async () => { await api.requestRollback(target.dataset.id); toast(`Rollback to ${target.dataset.commit} queued.`); await render(); },
  }),
  'service-variables': async (target) => {
    const { id, name, kind } = target.dataset;
    const list = await api.listVariables(id);
    const database = ['postgres', 'redis'].includes(kind);
    openForm({
      title: database ? `${name}: connection` : `${name}: variables`,
      description: database
        ? 'Services in this project receive this address automatically. It works only inside the project network.'
        : 'Environment variables this service runs with, together with the database URLs of its project. Changes apply on the next deployment.',
      fields: variablesForm(list, kind), submitLabel: 'Add variable',
      onSubmit: async (v) => {
        // A pasted .env saves every variable at once; otherwise the name and value fields add one.
        if (v.env) {
          const { entries, skipped } = parseEnv(v.env);
          const count = Object.keys(entries).length;
          if (!count) throw new Error('No NAME=value lines found. Check the format: one NAME=value per line.');
          await api.setVariables(id, entries);
          toast(`${count} ${count === 1 ? 'variable' : 'variables'} saved. Deploy ${name} to apply them.${skipped.length ? ` Skipped: ${skipped.join(', ')}.` : ''}`);
          await render();
          return;
        }
        if (!v.key || !v.value) throw new Error('Write a name and a value, or paste a .env file.');
        await api.addVariable(id, v);
        toast(`${v.key} added. Deploy ${name} to apply it.`);
        await render();
      },
    });
    $('#form-dialog').dataset.serviceId = id;
  },
  'delete-variable': async (target) => {
    await runBusy(target, () => api.deleteVariable(target.dataset.id));
    target.closest('li')?.remove();
    toast(`${target.dataset.name} removed. Deploy the service to apply it.`);
  },
  'disconnect-external-db': (target) => openConfirm({
    title: `Disconnect the database of ${target.dataset.name}?`,
    text: 'The site is published again without it. The database and its data stay where they are (Neon, Supabase…).', confirmLabel: 'Disconnect',
    onConfirm: async () => {
      for (const id of target.dataset.ids.split(',').filter(Boolean)) await api.deleteVariable(id);
      await api.requestDeploy(target.dataset.service).then(() => toast(`Database disconnected. ${target.dataset.name} is being published again.`), (err) => toast(`Database disconnected. ${err.message}`, 'error'));
      await render();
    },
  }),
  'wizard-pick': async (target) => {
    await checkRepository(target.dataset.repo, Number(target.dataset.repoId));
  },
  // A push to GitHub publishes every site built from that repository (github-webhook).
  'auto-updates': async (target) => {
    const p = currentProject();
    const { repositories } = await api.listGitHubRepositories();
    const repo = repositories.find((r) => r.full_name.toLowerCase() === target.dataset.repo.toLowerCase());
    if (!repo) { location.hash = '#/settings'; return; }
    await runBusy(target, () => api.selectGitHubRepository(repo.repo_id, true, p.id));
    toast(`Automatic updates are on for ${repo.full_name}.`);
    await render();
  },
  'upload-version': (target) => {
    let input = document.querySelector('#upload-version-input');
    if (!input) {
      input = Object.assign(document.createElement('input'), { type: 'file', id: 'upload-version-input', accept: '.zip,application/zip', hidden: true });
      document.body.append(input);
    }
    input.dataset.id = target.dataset.id;
    input.value = '';
    input.click();
  },
  'choose-plan': async (target) => {
    if (viewAsPlan(ctx)) { toast('Preview: a customer would now go to the Stripe payment page. Nothing was charged.'); return; }
    const url = await runBusy(target, () => api.startCheckout(target.dataset.plan, target.dataset.interval));
    location.href = url; // Stripe Checkout; it returns to #/plans/paid
  },
  'billing-portal': async (target) => {
    if (viewAsPlan(ctx)) { toast('Preview: a customer would now open Stripe to change the card or cancel.'); return; }
    location.href = await runBusy(target, () => api.openBillingPortal());
  },
  'admin-access': async (target) => {
    const allow = target.dataset.allow === 'true';
    await runBusy(target, () => api.adminSetDeployAccess(target.dataset.id, allow));
    toast(allow ? `${target.dataset.name} can publish now.` : `${target.dataset.name} can no longer publish.`);
    await render();
  },
  'admin-limits': async (target) => {
    const row = target.closest('[data-limits]');
    const services = Number(row.querySelector('[data-limit="services"]').value);
    const storage = Number(row.querySelector('[data-limit="storage"]').value);
    if (!Number.isInteger(services) || services < 0 || services > 100 || !Number.isInteger(storage) || storage < 0 || storage > 10000) {
      toast('Use 0 to 100 parts and 0 to 10000 MB.', 'error');
      return;
    }
    await runBusy(target, () => api.adminSetLimits(target.dataset.id, services, storage));
    toast(`Limits saved for ${target.dataset.name}.`);
  },
  'admin-remove-site': (target) => {
    openConfirm({
      title: `Remove ${target.dataset.name}?`, text: `The site of ${target.dataset.owner} goes offline and is removed. This cannot be undone.`, confirmLabel: 'Remove site',
      onConfirm: async () => { await api.adminRemoveService(target.dataset.id); toast(`${target.dataset.name} removed.`); await render(); },
    });
  },
  'admin-close-support': async (target) => {
    await runBusy(target, () => api.adminAnswerSupport(target.dataset.id, '', true));
    toast('Request closed.');
    await render();
  },
  'wizard-back': async () => {
    ctx.wizard = { step: 1, input: ctx.wizard?.input ?? '' };
    await render();
  },
  'download-backup': async (target) => {
    const url = await runBusy(target, () => api.backupDownloadUrl(target.dataset.path));
    location.assign(url);
  },
  'add-domain': async () => {
    const services = await api.listWebServices();
    if (!services.length) { toast('Create a web service first: domains point at web services.', 'error'); return; }
    openForm({
      title: 'Add a domain', description: 'Use a domain or subdomain you own. After saving, add the DNS record shown on this page at your registrar.',
      fields: domainForm(services), submitLabel: 'Add domain',
      onSubmit: async (v) => { await api.addDomain(v.service_id, v.hostname); toast(`${v.hostname.toLowerCase()} added. Waiting for its DNS record.`); location.hash = '#/domains'; await render(); },
    });
  },
  'delete-domain': (target) => openConfirm({
    title: `Remove ${target.dataset.name}?`, text: 'The domain stops pointing at the service on FBNEX. Remember to remove its DNS record too.', confirmLabel: 'Remove domain',
    onConfirm: async () => { await api.deleteDomain(target.dataset.id); toast(`${target.dataset.name} removed.`); await render(); },
  }),
  'delete-service': (target) => openConfirm({
    title: `Remove ${target.dataset.name}?`, text: 'The service configuration is removed from this project.', confirmLabel: 'Remove service',
    onConfirm: async () => { await api.deleteService(target.dataset.id); toast(`Service ${target.dataset.name} removed.`); await render(); },
  }),
  'reset-password': async (target) => {
    await runBusy(target, () => api.sendPasswordReset(ctx.profile.email));
    toast(`A password reset link was sent to ${ctx.profile.email}.`);
  },
  'sign-out': async () => { await api.signOut(); goToSignIn(); },
};

/** Leaves for the sign-in page once, even when sign-out and the SIGNED_OUT event both ask. */
let leaving = false;
function goToSignIn() {
  if (leaving) return;
  leaving = true;
  location.replace('auth.html');
}

/* ------------------------------------------------------------ shell */

function renderNav() {
  $('#nav-main').innerHTML = NAV_GROUPS.map((group) => `<p class="nav-section">${escapeHtml(group.label)}</p><ul class="nav">${group.items.map((item) => `<li><a class="nav__link" href="#/${item.path}" data-path="${item.path}">${icon(item.iconName)}<span>${escapeHtml(item.label)}</span></a></li>`).join('')}</ul>`).join('');
}

function renderAccount() {
  if (!ctx.live) return;
  const name = ctx.profile.display_name;
  $('#profile-btn-name').textContent = name;
  $('#profile-name').textContent = name;
  $('#profile-sub').textContent = ctx.profile.email;
  $('#workspace-name').textContent = `${name}'s workspace`;
  $('#workspace-avatar').textContent = name.slice(0, 1).toUpperCase();
  $('.workspace__plan').textContent = ctx.profile.plan === 'free' ? 'No plan yet' : ctx.profile.plan === 'trial' ? 'Free trial' : `${PLAN_NAMES[ctx.profile.plan] ?? ''} plan`;
  $('#crumb-root').textContent = `${name}'s workspace`;
  $('#brand-tag').hidden = true; // ready to use: no preview label once signed in
  $('#status-line').hidden = true;
  const action = $('#profile-action');
  action.dataset.action = 'sign-out';
  action.innerHTML = 'Sign out';
}

const shell = $('#shell');
const menuButton = $('#menu-button');
function setNavOpen(open) {
  shell.classList.toggle('is-nav-open', open);
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
}

/* ------------------------------------------------------------ router */
const content = $('#content');
const currentPath = () => location.hash.replace(/^#\/?/, '').split('?')[0] || 'overview';

let renderId = 0;
async function render() {
  const id = ++renderId;
  const route = resolveRoute(currentPath());
  ctx.params = route.params;
  ctx.title = route.title;
  ctx.refreshWhile = false;
  clearTimeout(refreshTimer);
  $$('.nav__link').forEach((link) => (link.dataset.path === route.nav ? link.setAttribute('aria-current', 'page') : link.removeAttribute('aria-current')));
  setNavOpen(false);
  closePopovers();
  content.setAttribute('aria-busy', 'true');
  if (!content.innerHTML) content.innerHTML = '<p class="loading">Loading…</p>';
  let html;
  try {
    html = await route.render(ctx);
  } catch (err) {
    html = `<section class="card"><div class="empty">
      <span class="empty__icon">${icon('info', 'lg')}</span><h3>This page could not load</h3>
      <p>${escapeHtml(err.message)}</p>
      <div class="empty__actions"><button class="btn btn--primary" type="button" data-action="retry">Try again</button></div></div></section>`;
  }
  if (id !== renderId) return; // a newer navigation started meanwhile
  const logView = $('.log-view');
  const followLog = !logView || logView.scrollTop + logView.clientHeight >= logView.scrollHeight - 8;
  content.innerHTML = html;
  content.removeAttribute('aria-busy');
  $('#crumb-current').textContent = ctx.title;
  document.title = `${ctx.title} · FBNEX`;
  const newLogView = $('.log-view');
  if (newLogView && followLog) newLogView.scrollTop = newLogView.scrollHeight;
  // Deployments in progress and live logs refresh on their own, unless a dialog is open.
  if (ctx.refreshWhile) {
    refreshTimer = setTimeout(() => {
      if (id === renderId && !document.querySelector('dialog[open]')) render();
    }, REFRESH_MS);
  }
}

window.addEventListener('hashchange', async () => {
  await render();
  content.focus({ preventScroll: true });
  window.scrollTo(0, 0);
});

/* ------------------------------------------------------------ popovers (notifications, profile) */
function closePopovers(except) {
  $$('[data-popover]').forEach((button) => {
    if (button === except) return;
    button.setAttribute('aria-expanded', 'false');
    $(`#${button.getAttribute('aria-controls')}`).hidden = true;
  });
}

function togglePopover(button) {
  const panel = $(`#${button.getAttribute('aria-controls')}`);
  const open = panel.hidden;
  closePopovers(button);
  panel.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  if (open) panel.querySelector('button:not(:disabled), a')?.focus();
}

/* ------------------------------------------------------------ command palette (search) */
const palette = $('#palette');
const paletteInput = $('#palette-input');
const paletteList = $('#palette-list');
const SEARCH_ENTRIES = [
  ...NAV_ITEMS.map((n) => ({ label: n.label, hint: 'Page', iconName: n.iconName, run: () => { location.hash = `#/${n.path}`; } })),
  { label: 'Documentation', hint: 'Page', iconName: 'book', run: () => { location.hash = '#/docs'; } },
  { label: 'Create New Project', hint: 'Action', iconName: 'plus', run: () => runAction('create-project') },
  { label: 'Upgrade plan', hint: 'Action', iconName: 'card', run: () => runAction('upgrade') },
];
let paletteResults = SEARCH_ENTRIES;
let paletteIndex = 0;

function renderPalette() {
  const q = paletteInput.value.trim().toLowerCase();
  paletteResults = SEARCH_ENTRIES.filter((e) => e.label.toLowerCase().includes(q));
  paletteIndex = Math.min(paletteIndex, Math.max(paletteResults.length - 1, 0));
  paletteList.innerHTML = paletteResults.length
    ? paletteResults.map((e, i) => `<li class="palette__item" role="option" id="palette-opt-${i}" data-index="${i}" aria-selected="${i === paletteIndex}">${icon(e.iconName, 'sm')}<span>${escapeHtml(e.label)}</span><small>${e.hint}</small></li>`).join('')
    : '<li class="palette__empty" role="option" aria-disabled="true">No pages or actions match your search.</li>';
  paletteInput.setAttribute('aria-activedescendant', paletteResults.length ? `palette-opt-${paletteIndex}` : '');
}

function openPalette() {
  closePopovers();
  paletteInput.value = '';
  paletteIndex = 0;
  renderPalette();
  palette.showModal();
  paletteInput.focus();
}

function runPaletteEntry(index) {
  const entry = paletteResults[index];
  if (!entry) return;
  palette.close();
  entry.run();
}

paletteInput.addEventListener('input', () => { paletteIndex = 0; renderPalette(); });
paletteInput.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); paletteIndex = Math.min(paletteIndex + 1, paletteResults.length - 1); renderPalette(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); paletteIndex = Math.max(paletteIndex - 1, 0); renderPalette(); }
  if (e.key === 'Enter') { e.preventDefault(); runPaletteEntry(paletteIndex); }
});
paletteList.addEventListener('click', (e) => {
  const item = e.target.closest('[data-index]');
  if (item) runPaletteEntry(Number(item.dataset.index));
});

/* ------------------------------------------------------------ events */

/** Runs a data-action: real actions when signed in, placeholders otherwise. */
async function runAction(action, target) {
  if (action === 'open-search') return openPalette();
  if (action === 'toggle-nav') return setNavOpen(!shell.classList.contains('is-nav-open'));
  if (action === 'retry') return render();
  if (action === 'set-lang') return setLanguage(target.dataset.lang);
  if (action === 'upgrade') { location.hash = '#/plans'; return; }
  if (ctx.live && ACTIONS[action]) {
    try { await ACTIONS[action](target); } catch (err) { toast(err.message, 'error'); }
    return;
  }
  openPlaceholder(action);
}

document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-action], [data-popover], [data-tab], [data-close-dialog]');
  if (!target) {
    if (!e.target.closest('.popover')) closePopovers();
    return;
  }
  if (target.matches('[data-popover]')) { togglePopover(target); return; }
  if (target.matches('[data-close-dialog]')) { target.closest('dialog').close(); return; }
  if (target.matches('[data-tab]')) {
    const group = target.dataset.tabGroup;
    $$(`[data-tab-group="${group}"]`).forEach((tab) => tab.setAttribute('aria-selected', String(tab === target)));
    const panel = $(`#${group}-panel`);
    panel.innerHTML = activityPanel(target.dataset.tab, ctx.live ? ctx.activity : null);
    panel.setAttribute('aria-labelledby', target.id);
    return;
  }
  runAction(target.dataset.action, target);
});

/* ------------------------------------------------------------ publish assistant */

/** Step 1 to 2: reads the repository on GitHub and shows what FBNEX found. */
async function checkRepository(input, repoId = null, folder = null) {
  const back = ctx.wizard;
  ctx.wizard = { step: 'checking', input };
  if (location.hash !== '#/new') location.hash = '#/new'; // the overview's link field continues in the assistant
  await render();
  try {
    const result = await inspectRepository(input, fetch, folder);
    ctx.wizard = { step: 2, input, result, repoId };
  } catch (err) {
    // A wrong folder keeps the repository found, so only the folder is typed again.
    ctx.wizard = folder != null && back?.result ? { ...back, folderError: err.message, folderValue: folder } : { step: 1, input, error: err.message };
  }
  await render();
}

/** Step 1 to 2 for uploaded files: describes a ZIP (or a folder zipped in the browser). */
async function checkUpload(getZip) {
  ctx.wizard = { step: 'checking', input: '' };
  if (location.hash !== '#/new') location.hash = '#/new'; // the overview's drop zone continues in the assistant
  await render();
  let result;
  try {
    const { blob, name } = await getZip();
    result = await describeZip(blob, name);
    ctx.wizard = { step: 2, result };
  } catch (err) {
    ctx.wizard = { step: 1, input: '', error: err.message };
  }
  // Like a drop on Netlify: when there is nothing to decide (no database, a usable name, an account
  // that can publish), the files go live at once under the folder's name. Otherwise step 2 asks.
  const nothingToAsk = result?.ok && !result.postgres && !result.redis && /^[a-z][a-z0-9-]{0,39}$/.test(result.suggestedName ?? '');
  if (nothingToAsk && ctx.live && !viewAsPlan(ctx) && canPublish(ctx.profile)) {
    try { await publishFound(result.suggestedName, {}); return; } catch (err) { toast(err.message, 'error'); }
  }
  await render();
}

document.addEventListener('change', (e) => {
  if (e.target.id === 'wizard-zip' && e.target.files[0]) {
    const file = e.target.files[0];
    checkUpload(async () => ({ blob: file, name: file.name }));
  } else if (e.target.id === 'wizard-folder' && e.target.files.length) {
    const files = e.target.files;
    const name = (files[0].webkitRelativePath || 'site').split('/')[0];
    checkUpload(async () => ({ blob: await zipFolderInput(files), name }));
  } else if (e.target.id === 'upload-version-input' && e.target.files[0]) {
    uploadNewVersion(e.target.dataset.id, e.target.files[0]);
  } else if (e.target.dataset.change === 'ext-db-provider') {
    showDatabaseProvider(e.target.closest('form'));
  } else if (e.target.dataset.change === 'view-as') {
    try { if (e.target.value) sessionStorage.setItem('fbnex-view-as', e.target.value); else sessionStorage.removeItem('fbnex-view-as'); } catch { /* private window: nothing to keep */ }
    render();
  } else if (e.target.dataset.change === 'admin-static-ip') {
    const box = e.target;
    api.adminSetStaticIp(box.dataset.id, box.checked)
      .then(() => toast(box.checked ? `Fixed IP added for ${box.dataset.name}.` : `Fixed IP removed for ${box.dataset.name}.`))
      .catch((err) => { box.checked = !box.checked; toast(err.message, 'error'); });
  } else if (e.target.dataset.change === 'admin-plan') {
    const select = e.target;
    api.adminSetPlan(select.dataset.id, select.value)
      .then(() => { toast(`${select.dataset.name} is now on the ${select.selectedOptions[0].textContent} plan.`); return render(); })
      .catch((err) => toast(err.message, 'error'));
  }
});
document.addEventListener('dragover', (e) => {
  const zone = e.target.closest?.('[data-dropzone]');
  if (zone) { e.preventDefault(); zone.classList.add('is-over'); }
});
document.addEventListener('dragleave', (e) => e.target.closest?.('[data-dropzone]')?.classList.remove('is-over'));
document.addEventListener('drop', (e) => {
  const zone = e.target.closest?.('[data-dropzone]');
  if (!zone) return;
  e.preventDefault();
  const transfer = e.dataTransfer;
  checkUpload(() => filesFromDrop(transfer));
});

/** A site published from files: a new ZIP replaces it, with the usual zero-downtime switch. */
async function uploadNewVersion(serviceId, file) {
  try {
    const found = await describeZip(file, file.name);
    if (!found.ok) throw new Error(found.notes.join(' '));
    const path = await api.uploadSiteFiles(serviceId, file);
    await api.requestUploadDeploy(serviceId, path);
    location.hash = `#/publishing/${serviceId}`;
  } catch (err) { toast(err.message, 'error'); }
}

/** Step 2 to publishing: creates the project, the site and its databases, then deploys them. */
async function publishSite(form) {
  if (!validate(form)) return;
  const values = new FormData(form);
  const button = form.querySelector('[type="submit"]');
  let external = null;
  if (values.get('provider')) {
    const checked = databaseEntries(values.get('provider'), Object.fromEntries(values));
    if (checked.error) { showDatabaseError(form, checked); return; }
    external = checked.entries;
  }
  // Your own database replaces a managed one of the same kind.
  const wants = { postgres: values.get('postgres') && !external?.DATABASE_URL, redis: values.get('redis') && !external?.REDIS_URL, external };
  await runBusy(button, () => publishFound(String(values.get('name')).trim(), wants))
    .catch((err) => toast(err.message, 'error'));
}

/** Creates the project, its site (and any databases asked for) and starts publishing. */
async function publishFound(name, wants) {
  const { result, repoId } = ctx.wizard;
  const project = await api.createProjectWithFreeName(name, result.source === 'upload' ? `Published from uploaded files (${result.fileName})` : `Published from ${result.fullName}`);
  const fromUpload = result.source === 'upload';
  await api.createService(project.id, { name, kind: 'web', repository: fromUpload ? null : result.fullName, rootDir: fromUpload ? null : result.folder });
  if (wants.postgres) await api.createService(project.id, { name: 'db', kind: 'postgres' });
  if (wants.redis) await api.createService(project.id, { name: 'cache', kind: 'redis' });
  if (repoId) await api.selectGitHubRepository(repoId, true, project.id).catch(() => {});
  const created = await api.getProject(project.id);
  const site = created.services.find((s) => s.kind === 'web');
  if (wants.external) await api.setExternalDatabase(site.id, wants.external);
  // Databases first, so their addresses exist when the site starts.
  for (const s of created.services.filter((x) => x.kind !== 'web')) await api.requestDeploy(s.id);
  if (fromUpload) await api.requestUploadDeploy(site.id, await api.uploadSiteFiles(site.id, result.blob));
  else await api.requestDeploy(site.id);
  ctx.wizard = null;
  location.hash = `#/publishing/${site.id}`;
}

document.addEventListener('submit', async (e) => {
  const repoForm = e.target.closest('[data-form="wizard-repo"]');
  const publishForm = e.target.closest('[data-form="wizard-publish"]');
  const folderForm = e.target.closest('[data-form="wizard-folder"]');
  if (!repoForm && !publishForm && !folderForm) return;
  e.preventDefault();
  if (folderForm) {
    const { input, repoId } = ctx.wizard;
    await checkRepository(input, repoId, String(new FormData(folderForm).get('folder') ?? ''));
  } else if (repoForm) {
    const input = new FormData(repoForm).get('repo');
    if (!parseRepository(input)) {
      ctx.wizard = { step: 1, input, error: 'That does not look like a GitHub repository link.' };
      await render();
      return;
    }
    await checkRepository(input);
  } else {
    await publishSite(publishForm);
  }
});

/**
 * The variables to save for a database the customer brings, checked first: { entries } or
 * { field, error } naming the field to fix. PostgreSQL addresses ask for TLS when they do not.
 */
function databaseEntries(provider, { url: rawUrl, token, json }) {
  const p = DB_PROVIDERS.find((x) => x.id === provider) ?? DB_PROVIDERS[0];
  if (p.kind === 'json') {
    let account;
    try { account = JSON.parse(String(json ?? '').trim()); } catch { return { field: 'json', error: 'Paste the whole JSON file you downloaded from Firebase.' }; }
    if (account?.type !== 'service_account' || !account.project_id || !account.private_key || !account.client_email) {
      return { field: 'json', error: 'This is not a Firebase service account file. Generate a private key in Service accounts.' };
    }
    const compact = JSON.stringify(account); // one line, so the environment file keeps it whole
    if (compact.length > 4000) return { field: 'json', error: 'This file is too long. Paste only the service account JSON.' };
    return { entries: { [p.key]: compact } };
  }
  const value = String(rawUrl ?? '').trim();
  const schemes = { postgres: /^postgres(ql)?:\/\//i, mysql: /^mysql:\/\//i, mongodb: /^mongodb(\+srv)?:\/\//i, redis: /^rediss?:\/\//i, libsql: /^libsql:\/\//i }[p.kind];
  const starts = { postgres: 'postgres:// or postgresql://', mysql: 'mysql://', mongodb: 'mongodb:// or mongodb+srv://', redis: 'redis:// or rediss://', libsql: 'libsql://' }[p.kind];
  if (!schemes.test(value) || /\s/.test(value)) return { field: 'url', error: `Paste an address that starts with ${starts}.` };
  let url;
  try { url = new URL(value); } catch { return { field: 'url', error: `This address is not complete. Copy it again from ${p.name}.` }; }
  if (!url.hostname) return { field: 'url', error: `This address is not complete. Copy it again from ${p.name}.` };
  if (['postgres', 'mysql', 'mongodb'].includes(p.kind) && (!url.username || !url.password)) {
    return { field: 'url', error: 'The address needs the user, the password and the server. Copy it again.' };
  }
  if (p.kind === 'postgres' && !url.searchParams.has('sslmode')) url.searchParams.set('sslmode', 'require');
  const entries = { [p.key]: p.kind === 'postgres' ? url.toString() : value };
  if (p.kind === 'libsql') {
    const t = String(token ?? '').trim();
    if (t.length < 20 || /\s/.test(t)) return { field: 'token', error: 'Paste the token of the database (turso db tokens create).' };
    entries.TURSO_AUTH_TOKEN = t;
  }
  return { entries };
}

/** Marks the database field to fix and says why. */
function showDatabaseError(form, checked) {
  const field = form.querySelector(`#ext-db-${checked.field}`);
  const error = form.querySelector(`#ext-db-${checked.field}-error`);
  field.setAttribute('aria-invalid', 'true');
  error.textContent = checked.error;
  error.hidden = false;
  field.focus();
}

/** Shows the fields, hint and variable name of the chosen database service. */
function showDatabaseProvider(form) {
  const chosen = form.querySelector('#ext-db-provider').value;
  ['#ext-db-how', '#ext-db-key-line'].forEach((sel) => { form.querySelector(sel).hidden = !chosen; });
  if (!chosen) { form.querySelectorAll('[data-ext-field]').forEach((f) => { f.hidden = true; }); return; }
  const p = DB_PROVIDERS.find((x) => x.id === chosen) ?? DB_PROVIDERS[0];
  // In the publish assistant, your own database takes the place of a managed one of the same kind.
  if (p.key === 'DATABASE_URL' && form.querySelector('[name="postgres"]')) form.querySelector('[name="postgres"]').checked = false;
  if (p.key === 'REDIS_URL' && form.querySelector('[name="redis"]')) form.querySelector('[name="redis"]').checked = false;
  form.querySelector('#ext-db-how').textContent = p.how;
  form.querySelector('#ext-db-key').textContent = p.key;
  form.querySelector('[data-ext-field="url"]').hidden = p.kind === 'json';
  form.querySelector('[data-ext-field="token"]').hidden = p.kind !== 'libsql';
  form.querySelector('[data-ext-field="json"]').hidden = p.kind !== 'json';
  const examples = { postgres: 'postgresql://user:password@host/database', mysql: 'mysql://user:password@host/database', mongodb: 'mongodb+srv://user:password@cluster.mongodb.net/app', redis: 'rediss://default:password@host:6379', libsql: 'libsql://database-name.turso.io' };
  form.querySelector('#ext-db-url').placeholder = examples[p.kind] ?? '';
  form.querySelectorAll('.field__error').forEach((e) => { e.hidden = true; });
  form.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
}

// Your own database: connect it to a site and publish the site again to use it.
document.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-form="external-db"]');
  if (!form) return;
  e.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  const checked = databaseEntries(values.provider, values);
  form.querySelectorAll('.field__error').forEach((el) => { el.hidden = true; });
  form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
  if (checked.error) { showDatabaseError(form, checked); return; }
  try {
    await runBusy(form.querySelector('[type="submit"]'), () => api.setExternalDatabase(values.service_id, checked.entries));
  } catch (err) { toast(err.message, 'error'); return; }
  form.reset();
  try {
    await api.requestDeploy(values.service_id);
    toast('Database connected. Your site is being published again to use it.');
    location.hash = `#/publishing/${values.service_id}`;
  } catch (err) {
    toast(`Database saved. ${err.message}`, 'error');
    await render();
  }
});

// Help: ask a question (any account), answer one (administrators).
document.addEventListener('submit', async (e) => {
  const ask = e.target.closest('[data-form="support"]');
  const answer = e.target.closest('[data-form="admin-answer"]');
  if (!ask && !answer) return;
  e.preventDefault();
  if (answer) {
    const reply = new FormData(answer).get('reply').trim();
    if (!reply) { answer.querySelector('textarea').focus(); return; }
    try {
      await runBusy(answer.querySelector('[type="submit"]'), () => api.adminAnswerSupport(answer.dataset.id, reply, false));
      toast('Answer sent.');
      await render();
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  const subject = ask.querySelector('#support-subject');
  const message = ask.querySelector('#support-message');
  subject.value = subject.value.trim();
  let firstBad = null;
  for (const [field, min] of [[subject, 3], [message, 10]]) {
    const ok = field.value.trim().length >= min;
    field.toggleAttribute('aria-invalid', !ok);
    const error = ask.querySelector(`#${field.id}-error`);
    error.hidden = ok;
    error.textContent = ok ? '' : field.value.trim() === '' ? 'This field is required.' : `Write at least ${min} characters.`;
    if (!ok) firstBad ??= field;
  }
  if (firstBad) { firstBad.focus(); return; }
  try {
    await runBusy(ask.querySelector('[type="submit"]'), () => api.askSupport(subject.value, message.value.trim()));
    toast('Sent. We will answer here.');
    await render();
  } catch (err) { toast(err.message, 'error'); }
});

// The profile form on the Settings page.
document.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-form="profile"]');
  if (!form) return;
  e.preventDefault();
  if (!validate(form)) return;
  const name = new FormData(form).get('display_name').trim();
  try {
    await runBusy(form.querySelector('[type="submit"]'), () => api.updateDisplayName(name));
    ctx.profile.display_name = name;
    renderAccount();
    toast('Profile saved.');
  } catch (err) { toast(err.message, 'error'); }
});

$('#scrim').addEventListener('click', () => setNavOpen(false));
$$('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) { e.preventDefault(); openPalette(); }
  if (e.key === 'Escape') { closePopovers(); setNavOpen(false); }
  if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && document.activeElement?.matches('[role="tab"]')) {
    const tabs = $$(`[data-tab-group="${document.activeElement.dataset.tabGroup}"]`);
    const next = tabs[(tabs.indexOf(document.activeElement) + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    next.focus();
    next.click();
  }
});

/* ------------------------------------------------------------ start */
async function start() {
  startTranslation();
  const current = document.documentElement.lang === 'en' ? 'en' : 'pt';
  document.querySelectorAll('.lang-switch [data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === current)));
  renderNav();
  if (api.isConfigured) {
    let session = null;
    try { session = await api.getSession(); } catch (err) { console.error(err); }
    if (!session) { location.replace(`auth.html${location.hash ? `?next=${encodeURIComponent(location.hash)}` : ''}`); return; }
    ctx.live = true;
    try {
      ctx.profile = await api.getProfile();
    } catch (err) {
      // A session whose account no longer exists (deleted elsewhere): end it and sign in again.
      console.error(err);
      await api.signOut().catch(() => {});
      goToSignIn();
      return;
    }
    await api.onAuthChange((event) => { if (event === 'SIGNED_OUT') goToSignIn(); });
    if (ctx.profile.is_admin) {
      $('#nav-main ul:last-of-type').insertAdjacentHTML('beforeend', `<li><a class="nav__link" href="#/admin" data-path="admin">${icon('lock')}<span>Administration</span></a></li>`);
    }
    renderAccount();
  }
  await render();
}

start();
