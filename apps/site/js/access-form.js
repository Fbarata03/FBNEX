// News form in the website's footer: stores the email in Supabase (table access_requests, app "novidades").
// It shares the Supabase URL and anon key of the dashboard, so there is one place to configure.
// While those are empty, the form keeps its mailto: fallback and this script does nothing.
// assets/system.js validates the fields first; this handler only sends a form that is valid.
const inSiteFolder = window.location.pathname.includes('/apps/site/');
const configUrl = inSiteFolder
  ? '../../apps/dashboard/config.js'
  : '../apps/dashboard/config.js';
const { SUPABASE_URL, SUPABASE_ANON_KEY } = await import(configUrl);

const form = document.querySelector('#novidades');

if (form && SUPABASE_URL && SUPABASE_ANON_KEY) {
  const status = form.querySelector('[data-form-status]');
  const button = form.querySelector('[type="submit"]');
  const say = (text) => { if (status) status.textContent = text; };

  form.addEventListener('submit', async (event) => {
    const email = form.elements.email.value.trim();
    const app = form.elements.app.value.trim();
    // Invalid input: assets/system.js shows the errors and stops the submit.
    if (!email || !app || !form.checkValidity()) return;
    event.preventDefault();

    button.disabled = true;
    say('A enviar…');
    try {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/access_requests`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          // A legacy anon key is a JWT and also goes in Authorization; a new publishable key
          // (sb_publishable_...) is not a JWT and is sent as apikey only.
          ...(SUPABASE_ANON_KEY.startsWith('eyJ') ? { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } : {}),
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({ email, app }),
      });
      if (response.status === 409) {
        say('Este email já está na lista. Vamos escrever-te quando houver lugar.');
      } else if (!response.ok) {
        throw new Error(String(response.status));
      } else {
        form.reset();
        say(form.dataset.sent || 'Pedido enviado.');
      }
    } catch {
      say('Não foi possível enviar agora. O que escreveste continua aqui; tenta de novo daqui a pouco.');
    } finally {
      button.disabled = false;
    }
  });
}
