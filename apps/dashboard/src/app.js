// FBNEX Dashboard: shell, hash router, popovers, command palette and the placeholder dialogs.
import { icon } from './icons.js';
import { escapeHtml } from './components.js';
import { NAV_ITEMS, NOT_FOUND, PAGES, activityPanel } from './pages.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/* ------------------------------------------------------------ placeholder dialogs
   Actions that need a backend open one of these instead of pretending to work. */
const PLACEHOLDERS = {
  'create-project': {
    iconName: 'rocket',
    title: 'Project creation is not available yet',
    text: 'Creating a project needs accounts and a database, which arrive in the next phases.',
    points: ['Name the project and choose a region', 'Connect a GitHub repository', 'Add services and databases to it'],
  },
  upgrade: {
    iconName: 'sparkle',
    title: 'Paid plans are not available yet',
    text: 'FBNEX is free during the preview. Plans and prices will be published before launch, and nothing is charged until then.',
    points: [],
  },
  'connect-github': {
    iconName: 'github',
    title: 'GitHub connection is not available yet',
    text: 'Connecting repositories needs the FBNEX GitHub App, planned after accounts exist.',
    points: ['Install the FBNEX app on your GitHub account', 'Pick the repositories to deploy', 'Every push to the main branch starts a deployment'],
  },
  'sign-in': {
    iconName: 'lock',
    title: 'Sign-in is not available yet',
    text: 'Accounts arrive in the next phase. Until then the dashboard runs in preview mode with no data stored.',
    points: [],
  },
};

function openPlaceholder(key) {
  const p = PLACEHOLDERS[key];
  if (!p) return;
  const dialog = $('#placeholder-dialog');
  $('#placeholder-icon').innerHTML = icon(p.iconName, 'lg');
  $('#placeholder-title').textContent = p.title;
  $('#placeholder-text').textContent = p.text;
  const body = $('#placeholder-body');
  body.hidden = p.points.length === 0;
  body.innerHTML = p.points.length ? `<p style="margin:0 0 8px">When it is ready you will:</p><ul>${p.points.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>` : '';
  closePopovers();
  dialog.showModal();
}

/* ------------------------------------------------------------ sidebar */
function renderNav() {
  $('#nav-main').innerHTML = NAV_ITEMS.map((item) => `<li><a class="nav__link" href="#/${item.path}" data-path="${item.path}">${icon(item.iconName)}<span>${escapeHtml(item.label)}</span></a></li>`).join('');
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
function currentPath() {
  const path = location.hash.replace(/^#\/?/, '').split('?')[0];
  return path || 'overview';
}

function render() {
  const path = currentPath();
  const page = PAGES[path] || NOT_FOUND;
  content.innerHTML = page.render();
  $('#crumb-current').textContent = page.title;
  document.title = `${page.title} · FBNEX`;
  $$('.nav__link').forEach((link) => {
    if (link.dataset.path === path) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  setNavOpen(false);
  closePopovers();
}

window.addEventListener('hashchange', () => {
  render();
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
  { label: 'Create New Project', hint: 'Action', iconName: 'plus', run: () => openPlaceholder('create-project') },
  { label: 'Upgrade plan', hint: 'Action', iconName: 'sparkle', run: () => openPlaceholder('upgrade') },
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
palette.addEventListener('click', (e) => { if (e.target === palette) palette.close(); });

/* ------------------------------------------------------------ one delegated click handler */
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
    panel.innerHTML = activityPanel(target.dataset.tab);
    panel.setAttribute('aria-labelledby', target.id);
    return;
  }
  const action = target.dataset.action;
  if (action === 'open-search') openPalette();
  else if (action === 'toggle-nav') setNavOpen(!shell.classList.contains('is-nav-open'));
  else openPlaceholder(action);
});

$('#scrim').addEventListener('click', () => setNavOpen(false));
$('#placeholder-dialog').addEventListener('click', (e) => { if (e.target.id === 'placeholder-dialog') e.target.close(); });

document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) { e.preventDefault(); openPalette(); }
  if (e.key === 'Escape') { closePopovers(); setNavOpen(false); }
  // keyboard support for the tab list: arrow keys move between tabs
  if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && document.activeElement?.matches('[role="tab"]')) {
    const tabs = $$(`[data-tab-group="${document.activeElement.dataset.tabGroup}"]`);
    const next = tabs[(tabs.indexOf(document.activeElement) + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    next.focus();
    next.click();
  }
});

/* ------------------------------------------------------------ start */
renderNav();
render();
