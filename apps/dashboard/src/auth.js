// Sign in, sign up, password reset and new password, with Supabase Auth.
import * as api from './api.js';
import { startTranslation, setLanguage } from './i18n.js';

const $ = (selector) => document.querySelector(selector);
const form = $('#auth-form');
const submit = $('#auth-submit');

const VIEWS = {
  'sign-in': { title: 'Sign in', lead: 'Welcome back to your FBNEX workspace.', button: 'Sign in', required: ['email', 'password'], passwordAutocomplete: 'current-password' },
  'sign-up': { title: 'Create your account', lead: 'Create your account, then start Site or Starter with 7 free days.', button: 'Create account', required: ['display-name', 'email', 'password'], passwordAutocomplete: 'new-password' },
  forgot: { title: 'Reset your password', lead: 'We will email you a link to choose a new password.', button: 'Send reset link', required: ['email'] },
  'update-password': { title: 'Choose a new password', lead: 'Enter the new password for your account.', button: 'Save password', required: ['password'], passwordAutocomplete: 'new-password' },
};
let view = 'sign-in';

/**
 * Where to go after signing in: the page the user asked for, if it is a dashboard route, or the
 * page where an app (Claude, ChatGPT) asks to connect to the account. Nothing else, so a link
 * cannot send someone to another site after they sign in.
 */
function nextUrl() {
  const next = new URLSearchParams(location.search).get('next') || '';
  if (/^oauth\.html\?authorization_id=[A-Za-z0-9_-]{8,128}$/.test(next)) return next;
  return `index.html${/^#\/[a-z0-9/-]*$/i.test(next) ? next : ''}`;
}

function notice(message, tone = 'error') {
  const el = $('#auth-notice');
  el.textContent = message;
  el.className = `auth__notice auth__notice--${tone}`;
  el.hidden = !message;
}

function show(name) {
  view = name;
  const v = VIEWS[name];
  $('#auth-title').textContent = v.title;
  $('#auth-lead').textContent = v.lead;
  submit.textContent = v.button;
  document.title = `${v.title} · FBNEX`;
  // The orange panel slides to the other side for every view but sign in.
  document.querySelector('.auth__duo')?.setAttribute('data-view', name);
  document.querySelectorAll('[data-for]').forEach((el) => {
    // The GitHub/Google block also waits until showProviders() knows a provider is switched on.
    el.hidden = !el.dataset.for.split(' ').includes(name) || (el.id === 'auth-social' && el.dataset.available !== 'yes');
  });
  ['display-name', 'email', 'password'].forEach((id) => {
    const input = $(`#${id}`);
    input.required = v.required.includes(id);
    input.removeAttribute('aria-invalid');
    $(`#${id}-error`).hidden = true;
  });
  if (v.passwordAutocomplete) $('#password').autocomplete = v.passwordAutocomplete;
  notice('');
  form.querySelector('.field:not([hidden]) input')?.focus();
}

function validate() {
  let firstBad = null;
  // New passwords must have 8+ characters; checked here because the browser only applies
  // minlength to typed input. Signing in accepts any existing password.
  const newPassword = view === 'sign-up' || view === 'update-password';
  for (const id of VIEWS[view].required) {
    const input = $(`#${id}`);
    // New passwords: 8+ characters with letters and numbers, the same rule as Supabase Auth.
    const longEnough = id !== 'password' || !newPassword || (input.value.length >= 8 && /[a-z]/i.test(input.value) && /\d/.test(input.value));
    const ok = input.value.trim() !== '' && input.checkValidity() && longEnough;
    input.toggleAttribute('aria-invalid', !ok);
    const error = $(`#${id}-error`);
    error.hidden = ok;
    if (!ok) {
      error.textContent = input.value.trim() === '' ? 'This field is required.'
        : input.type === 'email' ? 'Enter an email address like name@example.com.'
        : input.type === 'password' ? 'Use at least 8 characters, with letters and numbers.' : input.validationMessage;
      firstBad ??= input;
    }
  }
  firstBad?.focus();
  return !firstBad;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  notice('');
  if (!validate()) return;
  const email = $('#email').value.trim();
  const password = $('#password').value;
  submit.disabled = true;
  submit.setAttribute('aria-busy', 'true');
  try {
    if (view === 'sign-in') {
      await api.signIn(email, password);
      location.replace(nextUrl());
    } else if (view === 'sign-up') {
      const needsConfirmation = await api.signUp(email, password, $('#display-name').value.trim());
      if (needsConfirmation) {
        show('sign-in');
        notice(`Check ${email} for a link to confirm your account, then sign in.`, 'ok');
      } else {
        location.replace(nextUrl());
      }
    } else if (view === 'forgot') {
      await api.sendPasswordReset(email);
      notice(`If an account exists for ${email}, a reset link is on its way.`, 'ok');
    } else if (view === 'update-password') {
      await api.updatePassword(password);
      location.replace('index.html');
    }
  } catch (err) {
    if (err.code === 'email_not_confirmed') showUnconfirmed(email);
    else notice(err.code === 'invalid_credentials' ? 'Wrong email or password.' : err.message);
  } finally {
    submit.disabled = false;
    submit.removeAttribute('aria-busy');
  }
});

/** The account exists but its email is not confirmed yet: say so, and offer to send the link again. */
function showUnconfirmed(email) {
  notice(`Confirm your email first. Open the link we sent to ${email} (check the spam folder too), then sign in.`, 'warning');
  const resend = document.createElement('button');
  resend.type = 'button';
  resend.className = 'btn btn--sm auth__resend';
  resend.textContent = 'Resend confirmation email';
  resend.addEventListener('click', async () => {
    resend.disabled = true;
    try {
      await api.resendConfirmation(email);
      notice(`A new confirmation link is on its way to ${email}. It can take a minute; check the spam folder too.`, 'ok');
    } catch (err) {
      const limited = /rate limit|over_email_send_rate_limit/i.test(`${err.code} ${err.message}`);
      notice(limited ? 'Too many emails were sent in a short time. Wait about an hour, then try again.' : err.message);
    }
  });
  $('#auth-notice').append(document.createElement('br'), resend);
}

// An error line clears as soon as its field is filled in again.
form.addEventListener('input', (e) => {
  const input = e.target;
  if (!input.hasAttribute('aria-invalid') || input.value.trim() === '') return;
  input.removeAttribute('aria-invalid');
  $(`#${input.id}-error`).hidden = true;
});

document.addEventListener('click', async (e) => {
  const link = e.target.closest('[data-view]');
  if (link) show(link.dataset.view);
  const provider = e.target.closest('[data-provider]');
  if (provider) {
    provider.disabled = true;
    provider.setAttribute('aria-busy', 'true');
    // Back to this page, which sees the new session and continues to the dashboard (and ?next).
    const returnTo = new URL(location.pathname + location.search, location.origin).href;
    try {
      await api.signInWithProvider(provider.dataset.provider, returnTo);
    } catch (err) {
      notice(err.message);
      provider.disabled = false;
      provider.removeAttribute('aria-busy');
    }
  }
});

/** Shows a button for each provider switched on in Supabase; the whole block stays hidden otherwise. */
async function showProviders() {
  const enabled = await api.socialProviders().catch(() => ({}));
  let any = false;
  document.querySelectorAll('[data-provider]').forEach((b) => {
    b.hidden = !enabled[b.dataset.provider];
    any ||= !b.hidden;
  });
  const block = $('#auth-social');
  block.dataset.available = any ? 'yes' : 'no';
  block.hidden = !any || !block.dataset.for.split(' ').includes(view); // not show(): it would clear a notice
}

/** GitHub or Google sent the user back with an error, for example after pressing Cancel. */
function providerError() {
  const params = new URLSearchParams(location.hash.slice(1) || location.search);
  const error = params.get('error');
  if (!error) return '';
  if (error === 'access_denied') return 'Sign-in was cancelled. Try again, or use your email and password.';
  return params.get('error_description')?.replace(/\+/g, ' ') || 'Sign-in with that account did not work. Try again.';
}

async function start() {
  if (!api.isConfigured) {
    show('sign-in');
    form.querySelectorAll('input, button').forEach((el) => { el.disabled = true; });
    document.querySelectorAll('.auth__switch, .auth__panel').forEach((el) => { el.hidden = true; });
    notice('The backend is not configured yet. Add the Supabase URL and anon key to apps/dashboard/config.js. Until then, open the dashboard in preview mode.', 'warning');
    const preview = document.createElement('a');
    preview.className = 'btn btn--block';
    preview.href = 'index.html';
    preview.textContent = 'Open the preview';
    form.after(preview);
    return;
  }
  // The form is handled from here on, so the button can be used (auth.html ships it disabled).
  submit.disabled = false;
  // The reset email links back here and Supabase signs the user in from the URL: either with
  // #update-password kept (PKCE flow, ?code=...) or with tokens in the hash (type=recovery).
  const recovering = location.hash.startsWith('#update-password') || location.hash.includes('type=recovery');
  let recoveryEvent = false;
  try {
    await api.onAuthChange((event) => { if (event === 'PASSWORD_RECOVERY') { recoveryEvent = true; show('update-password'); } });
  } catch (err) {
    notice(err.message);
    return;
  }
  if (recovering) { show('update-password'); return; }
  // The website's "Criar conta grátis" links here with #sign-up.
  show(location.hash === '#sign-up' ? 'sign-up' : 'sign-in');
  showProviders();
  const failed = providerError();
  if (failed) notice(failed);
  try {
    if (await api.getSession() && !recoveryEvent) location.replace(nextUrl());
  } catch (err) {
    notice(err.message);
  }
}

start();

startTranslation();
document.querySelectorAll('.auth__lang [data-lang]').forEach((b) => b.addEventListener('click', () => setLanguage(b.dataset.lang)));
