// The pricing cards follow the same plans as the dashboard: public.plans in Supabase, read with the
// public key. The HTML holds the same values, so the page reads well before (or without) this script.
// The features are worded exactly as on the dashboard's Plans page.
const inSiteFolder = window.location.pathname.includes('/apps/site/');
const configPath = inSiteFolder ? '../../apps/dashboard/config.js' : '../apps/dashboard/config.js';

const size = (mb) => (mb >= 1000 ? `${mb % 1000 ? (mb / 1024).toFixed(1) : mb / 1000} GB` : `${mb} MB`);
const memory = (mb) => (mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`);

export function features(plan) {
  if (plan.id === 'site') {
    return ['1 site simples (HTML, CSS e imagens)', 'O teu próprio domínio com HTTPS', `${size(plan.storage_limit_mb)} de ficheiros enviados`, 'Sem apps nem base de dados (o Starter tem)'];
  }
  return [
    `${plan.service_limit} ${plan.service_limit === 1 ? 'site a funcionar' : 'sites ou bases de dados a funcionar'}`,
    `${memory(plan.memory_mb)} de memória por site`,
    plan.database_limit ? `${plan.database_limit} ${plan.database_limit === 1 ? 'base de dados com cópias diárias' : 'bases de dados com cópias diárias'}` : 'Sem base de dados',
    `${size(plan.storage_limit_mb)} de ficheiros enviados`,
    plan.custom_domains ? 'O teu próprio domínio com HTTPS' : 'Endereço em fbnex.com com HTTPS',
  ];
}

async function refresh() {
  const cards = document.querySelectorAll('[data-plans] [data-plan]');
  if (!cards.length) return;
  let config;
  try { config = await import(configPath); } catch { return; }
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = config;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return;
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/plans?select=id,price_cents,service_limit,storage_limit_mb,memory_mb,database_limit,custom_domains&order=sort`, {
      headers: { apikey: SUPABASE_ANON_KEY, ...(SUPABASE_ANON_KEY.startsWith('eyJ') ? { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } : {}) },
    });
    if (!response.ok) return;
    const plans = await response.json();
    for (const card of cards) {
      const plan = plans.find((p) => p.id === card.dataset.plan);
      if (!plan) continue;
      const price = card.querySelector('[data-price]');
      if (price) price.textContent = String(plan.price_cents / 100).replace('.', ',');
      const list = card.querySelector('.price__list');
      if (list) list.replaceChildren(...features(plan).map((text) => Object.assign(document.createElement('li'), { textContent: text })));
    }
  } catch { /* offline or blocked: the HTML already shows the same plans */ }
}

refresh();
