// Reusable UI components. Each returns an HTML string; behaviour is wired in app.js
// through data-action attributes, so components stay free of event code.
import { icon } from './icons.js';

/** Escapes text for safe use inside HTML. Every dynamic string goes through it. */
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/** A button or link styled as a button. `action` maps to a handler in app.js. */
export function Button({ label, variant = 'secondary', iconName = '', href = '', action = '', size = '', disabled = false, extraClass = '' }) {
  const classes = ['btn', variant !== 'secondary' ? `btn--${variant}` : '', size ? `btn--${size}` : '', extraClass].filter(Boolean).join(' ');
  const inner = `${iconName ? icon(iconName, 'sm') : ''}<span>${escapeHtml(label)}</span>`;
  if (href) return `<a class="${classes}" href="${escapeHtml(href)}">${inner}</a>`;
  const actionAttr = action ? ` data-action="${escapeHtml(action)}"` : '';
  return `<button class="${classes}" type="button"${actionAttr}${disabled ? ' disabled' : ''}>${inner}</button>`;
}

/** A small status label. Tones: neutral, accent, warning, success. */
export function Badge(label, tone = 'neutral') {
  return `<span class="badge badge--${tone}">${escapeHtml(label)}</span>`;
}

/** A page title with an optional description and actions on the right. */
export function PageHeader({ title, description = '', actions = '' }) {
  return `<header class="page-head">
    <div><h1>${escapeHtml(title)}</h1>${description ? `<p>${escapeHtml(description)}</p>` : ''}</div>
    ${actions ? `<div class="page-head__actions">${actions}</div>` : ''}
  </header>`;
}

/** The notice shown while the dashboard runs without a backend. */
export function PreviewBanner() {
  return `<div class="preview-banner" role="note">
    ${icon('info')}
    <p><strong>Preview.</strong> No backend is connected yet, so there are no accounts, projects or deployments. Everything below shows the real empty state of a new workspace.</p>
  </div>`;
}

/** A surface with an optional header. */
export function Card({ title = '', description = '', headerRight = '', body, bodyClass = 'card__body', extraClass = '', labelledBy = '' }) {
  const headingId = labelledBy || (title ? `card-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : '');
  const head = title
    ? `<div class="card__head"><div><h2 id="${headingId}">${escapeHtml(title)}</h2>${description ? `<p>${escapeHtml(description)}</p>` : ''}</div>${headerRight}</div>`
    : '';
  const aria = headingId ? ` aria-labelledby="${headingId}"` : '';
  return `<section class="card ${extraClass}"${aria}>${head}<div class="${bodyClass}">${body}</div></section>`;
}

/** One overview number. `value` is shown as given; `note` explains it. */
export function MetricCard({ label, value, note, iconName }) {
  return `<div class="card metric">
    <div class="metric__top"><span>${escapeHtml(label)}</span><span class="metric__icon">${icon(iconName, 'sm')}</span></div>
    <p class="metric__value">${escapeHtml(value)}</p>
    <p class="metric__note">${escapeHtml(note)}</p>
  </div>`;
}

/** The state of a list that has nothing in it yet, with what to do next. */
export function EmptyState({ iconName, title, text, actions = '' }) {
  return `<div class="empty">
    <span class="empty__icon">${icon(iconName, 'lg')}</span>
    <h3>${escapeHtml(title)}</h3>
    <p>${escapeHtml(text)}</p>
    ${actions ? `<div class="empty__actions">${actions}</div>` : ''}
  </div>`;
}

/** Client-side tabs. `id` groups them; app.js switches the panels. */
export function Tabs({ id, label, items, selected }) {
  const buttons = items.map((item) => `<button class="tab" type="button" role="tab" id="${id}-tab-${item.id}"
      aria-selected="${item.id === selected}" aria-controls="${id}-panel" data-tab-group="${id}" data-tab="${item.id}">${escapeHtml(item.label)}</button>`).join('');
  return `<div class="tabs" role="tablist" aria-label="${escapeHtml(label)}">${buttons}</div>`;
}

/** A labelled read-only field, used where settings cannot be saved yet. */
export function Field({ id, label, value, hint = '' }) {
  return `<div class="field">
    <label for="${id}">${escapeHtml(label)}</label>
    <input id="${id}" type="text" value="${escapeHtml(value)}" disabled${hint ? ` aria-describedby="${id}-hint"` : ''}>
    ${hint ? `<small id="${id}-hint">${escapeHtml(hint)}</small>` : ''}
  </div>`;
}
