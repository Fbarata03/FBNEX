// The page where an app (Claude, ChatGPT, any MCP client) asks to manage the customer's FBNEX
// sites. Supabase's OAuth 2.1 server sends the customer here with ?authorization_id=…; they see
// which app asks and where they return, then allow or deny. Nothing is allowed without a click.
import * as api from './api.js';
import { startTranslation, setLanguage } from './i18n.js';

const $ = (selector) => document.querySelector(selector);
// Apps FBNEX knows by name; any other app gets a warning before it can be allowed.
const KNOWN_APPS = /\b(claude|anthropic|chatgpt|openai)\b/i;

function notice(message, tone = 'error') {
  const el = $('#consent-notice');
  el.textContent = message;
  el.className = `auth__notice auth__notice--${tone}`;
  el.hidden = false;
}

/** Only an https address (or a local one, for Claude Code on the customer's computer) is followed. */
function safeReturn(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) ? u : null;
  } catch { return null; }
}

async function answer(id, approve) {
  for (const b of document.querySelectorAll('#consent-body button')) b.disabled = true;
  try {
    const back = safeReturn(await api.oauthAnswer(id, approve));
    $('#consent-lead').textContent = approve ? 'Connected. Going back to the app…' : 'Denied. Going back to the app…';
    $('#consent-body').hidden = true;
    if (back) location.assign(back.href);
    else notice(approve ? 'Connected. You can close this page and go back to the app.' : 'Denied. You can close this page.', 'ok');
  } catch (err) {
    notice(err.message);
    for (const b of document.querySelectorAll('#consent-body button')) b.disabled = false;
  }
}

async function start() {
  const id = new URLSearchParams(location.search).get('authorization_id') ?? '';
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) {
    $('#consent-lead').textContent = 'This link is not complete.';
    notice('Start again from the app (Claude, ChatGPT…) that sent you here.');
    return;
  }
  // Sign in first, then come back to this same request.
  if (!(await api.getSession())) {
    location.replace(`/apps/dashboard/auth.html?next=${encodeURIComponent(`oauth.html?authorization_id=${id}`)}`);
    return;
  }
  let details;
  try { details = await api.oauthRequest(id); } catch (err) {
    $('#consent-lead').textContent = 'This request is no longer valid.';
    notice(`${err.message} Start again from the app.`);
    return;
  }
  // Allowed before: Supabase answers with the address to go back to straight away.
  if (!details.authorization_id && details.redirect_url) {
    const back = safeReturn(details.redirect_url);
    if (back) { location.replace(back.href); return; }
  }
  const name = String(details.client?.name ?? details.client?.client_name ?? 'An app').slice(0, 80);
  const back = safeReturn(details.redirect_uri ?? '');
  $('#consent-app').textContent = name;
  $('#consent-return').textContent = back ? back.host : String(details.redirect_uri ?? '').slice(0, 120);
  $('#consent-unknown').hidden = KNOWN_APPS.test(name);
  $('#consent-lead').textContent = 'An app asks to connect to your account.';
  $('#consent-body').hidden = false;
  $('#consent-allow').addEventListener('click', () => answer(id, true));
  $('#consent-deny').addEventListener('click', () => answer(id, false));
  // A return address that is neither https nor local is never followed: only Deny is possible.
  if (!back) {
    $('#consent-allow').disabled = true;
    notice('This app returns to an address that is not secure (not https), so it cannot be allowed.', 'warning');
  }
}

for (const b of document.querySelectorAll('[data-lang]')) b.addEventListener('click', () => setLanguage(b.dataset.lang));
startTranslation();
start().catch((err) => notice(err.message));
