// Builds the public pages of fbnex.com in Portuguese and English: features, pricing, docs, about,
// the comparisons with Vercel, Netlify and Railway, and the English home. Plain HTML that search
// engines and AI assistants read without JavaScript, from one source of facts, so prices and
// limits are the same everywhere. Run: node tools/site-pages.mjs (writes into apps/site).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'site');
const ORIGIN = 'https://fbnex.com';
const MODIFIED = '2026-12-21';
const UPDATED = { pt: 'dezembro de 2026', en: 'December 2026' };
const SIGNUP = '/apps/dashboard/auth.html#sign-up';
const SIGNIN = '/apps/dashboard/auth.html';

// ---------------------------------------------------------------- facts (the dashboard, the engine and public.plans are the source)
export const PLANS = [
  { id: 'site', name: 'Site', price: 4, yearly: 36, parts: 1, memory: null, dbs: 0, uploads: '100 MB', trial: true },
  { id: 'starter', name: 'Starter', price: 9, parts: 3, memory: '512 MB', dbs: 1, uploads: '250 MB', trial: true },
  { id: 'pro', name: 'Pro', price: 19, parts: 10, memory: '1 GB', dbs: 3, uploads: '1 GB', trial: false },
  { id: 'business', name: 'Business', price: 39, parts: 25, memory: '2 GB', dbs: 10, uploads: '3 GB', trial: false },
];
const LANGUAGES = 'Node.js, Python, Go, PHP (Laravel), Ruby (Rails, Sinatra), Java (Maven, Gradle), Rust, Deno, .NET';
const EXTERNAL_DBS = 'Neon, Supabase, PlanetScale, MongoDB Atlas, Redis (Upstash, Redis Cloud), Turso, Firebase';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const strip = (html) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
// Every page lives in a folder (clean URLs on GitHub Pages); Portuguese at the root, English under /en/.
const path = (lang, slug) => `/${lang === 'en' ? 'en/' : ''}${slug ? `${slug}/` : ''}`;
const abs = (lang, slug) => `${ORIGIN}${path(lang, slug)}`;

const T = {
  pt: {
    nav: [['features', 'Funcionalidades'], ['pricing', 'Preços'], ['docs', 'Documentação'], ['about', 'Sobre']],
    signin: 'Entrar', signup: 'Criar conta', switchTo: 'English', updated: 'Atualizado em', home: 'Início',
    product: 'Produto', compare: 'Comparar', company: 'FBNEX', terms: 'Termos', privacy: 'Privacidade', help: 'Ajuda (com conta)',
    issues: 'Contacto sem conta: suportfbnex@gmail.com', note: 'Alojamento e publicação de sites e apps, para todo o mundo, com preços fixos em euros.',
    signupCta: 'Criar conta', pricingCta: 'Ver os preços', mainNav: 'Principal',
  },
  en: {
    nav: [['features', 'Features'], ['pricing', 'Pricing'], ['docs', 'Docs'], ['about', 'About']],
    signin: 'Sign in', signup: 'Create account', switchTo: 'Português', updated: 'Updated', home: 'Home',
    product: 'Product', compare: 'Compare', company: 'FBNEX', terms: 'Terms (PT)', privacy: 'Privacy (PT)', help: 'Help (signed in)',
    issues: 'Contact without an account: suportfbnex@gmail.com', note: 'Hosting and deployment for websites and apps, worldwide, with fixed prices in euros.',
    signupCta: 'Create an account', pricingCta: 'See pricing', mainNav: 'Main',
  },
};

// ---------------------------------------------------------------- shared pieces
function planTable(lang) {
  const pt = lang === 'pt';
  const rows = PLANS.map((p) => `<tr><th scope="row">${p.name}</th>
      <td><strong>${p.price} €</strong>${pt ? '/mês' : '/month'}${p.yearly ? `<br><span class="muted">${pt ? `ou ${p.yearly} € por ano` : `or ${p.yearly} € a year`}</span>` : ''}</td>
      <td>${p.id === 'site' ? (pt ? '1 site simples (HTML, CSS, imagens)' : '1 simple site (HTML, CSS, images)') : `${p.parts} ${pt ? 'sites, apps ou bases de dados' : 'sites, apps or databases'}`}</td>
      <td>${p.memory ?? '—'}</td><td>${p.dbs || (pt ? 'Nenhuma' : 'None')}</td><td>${p.uploads}</td>
      <td>${p.trial ? (pt ? '7 dias grátis' : '7 free days') : (pt ? 'Pago no 1.º dia' : 'Paid from day 1')}</td></tr>`).join('');
  return `<div class="table-wrap"><table class="table">
    <caption>${pt ? 'Planos da FBNEX (preços com IVA incluído)' : 'FBNEX plans (prices include VAT)'}</caption>
    <thead><tr><th scope="col">${pt ? 'Plano' : 'Plan'}</th><th scope="col">${pt ? 'Preço' : 'Price'}</th><th scope="col">${pt ? 'O que corre' : 'What runs'}</th><th scope="col">${pt ? 'Memória por site' : 'Memory per site'}</th><th scope="col">${pt ? 'Bases de dados' : 'Databases'}</th><th scope="col">${pt ? 'Ficheiros enviados' : 'Uploads'}</th><th scope="col">${pt ? 'Início' : 'Start'}</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}
const faqHtml = (items) => `<div class="faq">${items.map(([q, a]) => `<div class="faq__item"><h3>${q}</h3><p>${a}</p></div>`).join('')}</div>`;

// ---------------------------------------------------------------- comparisons (facts about other services kept general and dated)
const COMPETITORS = {
  vercel: {
    name: 'Vercel', site: 'https://vercel.com',
    pt: {
      title: 'FBNEX vs Vercel: alternativa à Vercel com preços em euros',
      description: 'Comparação honesta entre a FBNEX e a Vercel: o que cada uma faz melhor, preços, bases de dados, servidores na Europa e quando escolher cada uma.',
      lead: 'A Vercel é uma das plataformas mais conhecidas para sites de front-end, sobretudo Next.js. A FBNEX é uma plataforma de alojamento para todo o mundo, que publica sites e também apps com servidor e bases de dados, com preços fixos em euros. Esta página compara as duas sem exageros.',
      them: ['Rede global (CDN) e funções serverless e de edge, rápidas em todo o mundo.', 'Pré-visualização automática de cada alteração (preview deployments).', 'Integração profunda com Next.js e um plano grátis para projetos pessoais.', 'Equipas grandes, ecossistema maduro e muitos anos de historial.'],
      us: [`Apps sempre ligadas (${LANGUAGES}) e Docker, não só funções.`, 'Bases de dados PostgreSQL e Redis geridas no mesmo projeto, com cópias diárias.', 'Preços fixos em euros com IVA incluído, desde 4 € por mês, sem cobranças por uso.', 'Painel e ajuda em inglês e português, e servidores na União Europeia.'],
      when: ['<strong>Escolhe a Vercel</strong> se o teu projeto é sobretudo Next.js ou front-end, precisas de rapidez em todo o mundo, de pré-visualizações por pull request ou de funções de edge.', '<strong>Escolhe a FBNEX</strong> se queres pôr no ar um site ou uma app com servidor e base de dados no mesmo sítio, e pagar um preço fixo em euros, sem surpresas.'],
      faq: [['Qual é uma alternativa à Vercel com preços em euros?', `A FBNEX tem planos de 4 €, 9 €, 19 € e 39 € por mês, com IVA incluído, e publica sites estáticos e apps com servidor (${LANGUAGES}).`], ['A FBNEX corre Next.js?', 'Sim: um projeto Next.js é publicado como uma app Node.js, com o comando start. Não há funções de edge nem rede global como na Vercel.'], ['A FBNEX tem pré-visualizações por pull request?', 'Ainda não. Cada envio para o ramo principal do GitHub publica uma versão nova, e a anterior continua no ar até a nova responder.']],
    },
    en: {
      title: 'FBNEX vs Vercel: a Vercel alternative priced in euros',
      description: 'An honest comparison of FBNEX and Vercel: what each does best, pricing, databases, EU servers and when to choose which.',
      lead: 'Vercel is one of the best-known platforms for front-end sites, especially Next.js. FBNEX is a hosting platform for everyone, worldwide, that deploys sites and also always-on apps with databases, at fixed prices in euros. This page compares them without overselling.',
      them: ['A global network (CDN) plus serverless and edge functions, fast everywhere.', 'Automatic preview deployments for every change.', 'Deep Next.js integration and a free plan for personal projects.', 'Large teams, a mature ecosystem and a long track record.'],
      us: [`Always-on apps (${LANGUAGES}) and Docker, not only functions.`, 'Managed PostgreSQL and Redis in the same project, backed up daily.', 'Fixed prices in euros with VAT included, from 4 € a month, no usage billing.', 'Dashboard and support in English and Portuguese, servers in the European Union.'],
      when: ['<strong>Choose Vercel</strong> if your project is mainly Next.js or front-end, needs worldwide speed, per-pull-request previews or edge functions.', '<strong>Choose FBNEX</strong> if you want a site or an app with a server and a database in one place and a fixed price in euros.'],
      faq: [['What is a Vercel alternative priced in euros?', `FBNEX has plans at 4 €, 9 €, 19 € and 39 € a month, VAT included, and deploys static sites and always-on apps (${LANGUAGES}).`], ['Does FBNEX run Next.js?', 'Yes: a Next.js project runs as a Node.js app with its start command. There are no edge functions and no global network as on Vercel.'], ['Does FBNEX have pull request previews?', 'Not yet. Each push to the main branch on GitHub deploys a new version, and the previous one keeps serving until the new one answers.']],
    },
  },
  netlify: {
    name: 'Netlify', site: 'https://www.netlify.com',
    pt: {
      title: 'FBNEX vs Netlify: alternativa à Netlify para sites e apps',
      description: 'Comparação honesta entre a FBNEX e a Netlify: arrastar uma pasta, apps com servidor, bases de dados, preços em euros e quando escolher cada uma.',
      lead: 'A Netlify ficou famosa por publicar sites arrastando uma pasta e por ligar o GitHub. A FBNEX faz o mesmo e também corre apps com servidor e bases de dados, com preços fixos em euros. Esta página compara as duas sem exageros.',
      them: ['Rede global (CDN) para sites estáticos e Jamstack, rápida em todo o mundo.', 'Funções serverless, formulários e pré-visualizações de cada alteração.', 'Um plano grátis e muitas integrações.', 'Um ecossistema maduro e muitos anos de historial.'],
      us: ['Arrastar a pasta ou o ZIP também funciona: um site simples vai para o ar sem perguntas.', `Apps sempre ligadas (${LANGUAGES}) e Docker, não só sites estáticos e funções.`, 'Bases de dados PostgreSQL e Redis geridas, ou as tuas (Neon, Supabase, MongoDB…).', 'Preços fixos em euros com IVA incluído, desde 4 € por mês, e painel em inglês e português.'],
      when: ['<strong>Escolhe a Netlify</strong> se o teu site é estático ou Jamstack e precisas de rapidez em todo o mundo, de formulários incluídos ou de pré-visualizações por pull request.', '<strong>Escolhe a FBNEX</strong> se queres a mesma facilidade de arrastar uma pasta, mas também correr uma app com servidor e base de dados, e pagar um preço fixo em euros.'],
      faq: [['Qual é uma alternativa mais barata à Netlify?', 'O plano Site da FBNEX custa 4 € por mês (ou 36 € por ano) para um site simples, com domínio próprio e HTTPS. Os planos com apps e bases de dados começam nos 9 € por mês.'], ['Posso arrastar uma pasta como na Netlify?', 'Sim. No painel, larga a pasta ou o ZIP: um site simples fica logo no ar num endereço nome.fbnex.com.'], ['A FBNEX tem formulários ou funções como a Netlify?', 'Não tem formulários nem funções serverless. Em vez disso, corre a tua própria app (por exemplo uma API em Node.js) sempre ligada.']],
    },
    en: {
      title: 'FBNEX vs Netlify: a Netlify alternative for sites and apps',
      description: 'An honest comparison of FBNEX and Netlify: drag-and-drop deploys, always-on apps, databases, euro pricing and when to choose which.',
      lead: 'Netlify became famous for deploying sites by dropping a folder and for its GitHub integration. FBNEX does the same and also runs always-on apps with databases, at fixed prices in euros. This page compares them without overselling.',
      them: ['A global network (CDN) for static and Jamstack sites, fast everywhere.', 'Serverless functions, forms and previews of every change.', 'A free plan and many integrations.', 'A mature ecosystem and a long track record.'],
      us: ['Dropping a folder or a ZIP works too: a simple site goes live with no questions.', `Always-on apps (${LANGUAGES}) and Docker, not only static sites and functions.`, 'Managed PostgreSQL and Redis, or your own database (Neon, Supabase, MongoDB…).', 'Fixed prices in euros with VAT included, from 4 € a month.'],
      when: ['<strong>Choose Netlify</strong> if your site is static or Jamstack and needs worldwide speed, built-in forms or per-pull-request previews.', '<strong>Choose FBNEX</strong> if you want the same drag-and-drop ease plus an always-on app with a database, and pricing in euros.'],
      faq: [['What is a cheaper alternative to Netlify?', 'The FBNEX Site plan is 4 € a month (or 36 € a year) for one simple site with its own domain and HTTPS. Plans with apps and databases start at 9 € a month.'], ['Can I drag and drop a folder like on Netlify?', 'Yes. Drop the folder or a ZIP in the dashboard: a simple site goes live at name.fbnex.com right away.'], ['Does FBNEX have forms or functions like Netlify?', 'It has no forms and no serverless functions. Instead it runs your own always-on app, for example a Node.js API.']],
    },
  },
  railway: {
    name: 'Railway', site: 'https://railway.com',
    pt: {
      title: 'FBNEX vs Railway: alternativa à Railway com preço fixo em euros',
      description: 'Comparação honesta entre a FBNEX e a Railway: apps, bases de dados, preço fixo ou por uso, servidores na Europa e quando escolher cada uma.',
      lead: 'A Railway e a FBNEX fazem coisas parecidas: publicam apps a partir do GitHub e criam bases de dados no mesmo projeto. A grande diferença está no preço: a Railway cobra pelo uso, a FBNEX tem um preço fixo em euros. Esta página compara as duas sem exageros.',
      them: ['Mais regiões no mundo e mais tipos de base de dados prontos (por exemplo MySQL e MongoDB geridos).', 'Ambientes por pull request, modelos prontos e tarefas agendadas (cron).', 'Pagas o que usas, o que pode sair muito barato em projetos pequenos.', 'Uma comunidade grande e muitos anos de historial.'],
      us: ['Preço fixo e previsível em euros, com IVA incluído: sabes sempre quanto vais pagar.', 'Arrastar uma pasta ou um ZIP, sem GitHub, e um plano de 4 € para um site simples.', 'Bases de dados PostgreSQL e Redis geridas, ou as tuas (Neon, Supabase, MongoDB, Turso…).', 'Painel e ajuda em inglês e português, e servidores na União Europeia.'],
      when: ['<strong>Escolhe a Railway</strong> se precisas de várias regiões, de cron, de ambientes por pull request, ou se o teu uso varia muito e preferes pagar pelo que usas.', '<strong>Escolhe a FBNEX</strong> se preferes um preço fixo em euros, sem surpresas na fatura, e servidores na Europa.'],
      faq: [['Como se compara a FBNEX com a Railway?', 'As duas publicam apps e bases de dados a partir do GitHub. A Railway cobra pelo uso e tem mais regiões e funcionalidades; a FBNEX tem preço fixo em euros (9 € a 39 € por mês para apps), servidores na União Europeia e painel em inglês e português.'], ['A FBNEX tem tarefas agendadas (cron)?', 'Ainda não. Um worker sempre ligado pode fazer trabalho em segundo plano.'], ['Posso trazer a minha base de dados?', 'Sim: liga-a na página Bases de dados do painel com o endereço dela, ou exporta-a com pg_dump.']],
    },
    en: {
      title: 'FBNEX vs Railway: a Railway alternative with a fixed price in euros',
      description: 'An honest comparison of FBNEX and Railway: apps, databases, fixed or usage pricing, EU servers and when to choose which.',
      lead: 'Railway and FBNEX do similar things: they deploy apps from GitHub and create databases in the same project. The big difference is pricing: Railway bills by usage, FBNEX has a fixed price in euros. This page compares them without overselling.',
      them: ['More regions worldwide and more ready-made databases (for example managed MySQL and MongoDB).', 'Pull request environments, templates and scheduled jobs (cron).', 'You pay for what you use, which can be very cheap for small projects.', 'A large community and a long track record.'],
      us: ['A fixed, predictable price in euros with VAT included: you always know the bill.', 'Drop a folder or a ZIP, no GitHub needed, and a 4 € plan for a simple site.', 'Managed PostgreSQL and Redis, or your own (Neon, Supabase, MongoDB, Turso…).', 'Dashboard and support in English and Portuguese, servers in the European Union.'],
      when: ['<strong>Choose Railway</strong> if you need several regions, cron, pull request environments, or your usage varies a lot and you prefer paying for what you use.', '<strong>Choose FBNEX</strong> if you prefer a fixed price in euros with no surprises on the bill, and servers in Europe.'],
      faq: [['How does FBNEX compare with Railway?', 'Both deploy apps and databases from GitHub. Railway bills by usage and has more regions and features; FBNEX has a fixed price in euros (9 € to 39 € a month for apps) and servers in the European Union.'], ['Does FBNEX have scheduled jobs (cron)?', 'Not yet. An always-on worker can do background work.'], ['Can I bring my own database?', 'Yes: connect it on the Databases page of the dashboard with its address, or export it with pg_dump.']],
    },
  },
};

// ---------------------------------------------------------------- the pages: slug -> { pt, en } (the Portuguese home stays index.html)
const PRICING_FAQ = {
  pt: [['Há um plano grátis para sempre?', 'Não. O Site e o Starter têm 7 dias grátis; depois o plano mais barato custa 4 € por mês.'], ['O que acontece se um pagamento falhar?', 'O Stripe tenta de novo durante alguns dias e os teus sites continuam no ar. Se o pagamento não chegar, a subscrição termina; os sites param depois de 7 dias de tolerância, e os ficheiros e as bases de dados ficam guardados.'], ['Posso cancelar quando quiser?', 'Sim, com um clique no painel. O plano dura até ao fim do período pago. O primeiro pagamento é reembolsado por inteiro se desistires em 14 dias.']],
  en: [['Is there a free-forever plan?', 'No. Site and Starter have 7 free days; after that the cheapest plan is 4 € a month.'], ['What happens if a payment fails?', 'Stripe retries for a few days and your sites stay online. If the payment never arrives, the subscription ends; sites stop after a 7-day grace period, and files and databases are kept.'], ['Can I cancel at any time?', 'Yes, with one click in the dashboard. The plan lasts until the end of the paid period. The first payment is refunded in full if you withdraw within 14 days.']],
};

const PAGES = {
  features: {
    pt: {
      title: 'Funcionalidades da FBNEX: publicar sites, apps e bases de dados',
      description: 'O que a FBNEX faz: publicar a partir de uma pasta, ZIP ou GitHub, Node.js, Python, Go, PHP, Ruby, Java e mais, bases de dados, domínios com HTTPS e registos.',
      h1: 'Funcionalidades',
      lead: 'A FBNEX é uma plataforma de alojamento e publicação (cloud hosting e deployment) para sites e aplicações. Publicas a partir de uma pasta, de um ficheiro ZIP ou do GitHub, e o teu site fica no ar com HTTPS, num endereço nome.fbnex.com ou no teu domínio.',
      sections: [
        ['Publicar', '<ul><li><strong>Arrastar uma pasta ou um ZIP:</strong> um site simples vai para o ar de imediato, com o nome da pasta.</li><li><strong>GitHub:</strong> liga o repositório e cada envio para o ramo principal publica uma versão nova.</li><li><strong>Sem paragens:</strong> a versão nova só recebe visitas depois de responder; se falhar, a anterior continua no ar. Voltar atrás é um clique.</li><li><strong>Código numa subpasta</strong> (site/, frontend/…) é encontrado sozinho.</li></ul>'],
        ['Linguagens', `<p>A FBNEX reconhece sozinha ${LANGUAGES} e sites estáticos (HTML). Qualquer outra linguagem funciona com um Dockerfile. A app escuta na porta da variável PORT.</p>`],
        ['Bases de dados', `<ul><li><strong>Geridas pela FBNEX:</strong> PostgreSQL 16 e Redis 7, numa rede privada do projeto, com uma cópia de segurança por dia guardada 7 dias.</li><li><strong>As tuas:</strong> ${EXTERNAL_DBS}. Ligam-se na página Bases de dados e não contam para o plano.</li></ul>`],
        ['Domínios e segurança', '<ul><li>HTTPS automático em todos os sites, também no teu domínio.</li><li>Cada app corre isolada, com limites de memória, CPU e processos.</li><li>Variáveis secretas guardadas fora do código e nunca mostradas nos registos.</li><li>IP de saída fixo opcional (5 € por mês) para firewalls de bancos ou bases de dados.</li></ul>'],
        ['Acompanhar', '<ul><li>Registos de cada publicação e da app a correr.</li><li>CPU, memória e reinícios de cada site.</li><li>Emails quando um site fica no ar pela primeira vez ou quando uma publicação falha.</li><li>Ajuda no painel, em inglês e português, com uma primeira resposta automática em minutos.</li></ul>'],
        ['Assistentes de IA (MCP)', '<p>Gere os teus sites a conversar com o <strong>Claude</strong> ou o <strong>ChatGPT</strong>, sem saber programar. Adicionas o conector <strong>https://mcp.fbnex.com</strong>, entras com a tua conta FBNEX e carregas em Permitir. Depois basta pedir, por exemplo: «publica o meu repositório do GitHub», «porque é que o meu site falhou?», «guarda esta DATABASE_URL do Neon» ou «liga o meu domínio loja.pt».</p><ul><li>Vê os sites, o estado e os registos, e explica os erros em palavras simples.</li><li>Publica a partir do GitHub (também uma pasta do repositório) e volta a publicar.</li><li>Guarda variáveis e liga domínios, com os registos DNS exatos a criar.</li><li><strong>Nunca apaga nada nem paga:</strong> isso fica só no painel. Podes desligar o assistente quando quiseres, em Definições.</li></ul>'],
        ['O que ainda não tem', '<p>Para seres informado com honestidade: a FBNEX ainda não tem rede global (CDN), pré-visualizações por pull request, funções serverless ou de edge, tarefas agendadas (cron) nem contas de equipa. Os sites correm num servidor em Madrid.</p>'],
      ],
    },
    en: {
      title: 'FBNEX features: deploy websites, apps and databases',
      description: 'What FBNEX does: deploy from a folder, a ZIP or GitHub, Node.js, Python, Go, PHP, Ruby, Java and more, databases, custom domains with HTTPS and logs.',
      h1: 'Features',
      lead: 'FBNEX is a cloud hosting and deployment platform for websites and applications. Deploy from a folder, a ZIP file or GitHub, and your site goes live with HTTPS at name.fbnex.com or on your own domain.',
      sections: [
        ['Deploy', '<ul><li><strong>Drop a folder or a ZIP:</strong> a simple site goes live at once, named after the folder.</li><li><strong>GitHub:</strong> connect the repository and every push to the main branch deploys a new version.</li><li><strong>Zero downtime:</strong> a new version gets traffic only once it answers; if it fails, the previous one keeps serving. Rolling back is one click.</li><li><strong>Code in a subfolder</strong> (site/, frontend/…) is found on its own.</li></ul>'],
        ['Languages', `<p>FBNEX recognises ${LANGUAGES} and static sites (HTML) on its own. Any other language works with a Dockerfile. Your app listens on the port in the PORT variable.</p>`],
        ['Databases', `<ul><li><strong>Managed by FBNEX:</strong> PostgreSQL 16 and Redis 7 on the project's private network, backed up every day and kept for 7 days.</li><li><strong>Your own:</strong> ${EXTERNAL_DBS}. Connect them on the Databases page; they do not count towards your plan.</li></ul>`],
        ['Domains and security', '<ul><li>Automatic HTTPS on every site, including your own domain.</li><li>Each app runs isolated, with memory, CPU and process limits.</li><li>Secret variables kept out of the code and never shown in logs.</li><li>Optional fixed outbound IP (5 € a month) for bank or database firewalls.</li></ul>'],
        ['Monitoring', '<ul><li>Logs of every deployment and of the running app.</li><li>CPU, memory and restarts of each site.</li><li>Emails when a site first goes live or a deployment fails.</li><li>Help in the dashboard, with an automatic first answer within minutes.</li></ul>'],
        ['AI assistants (MCP)', '<p>Manage your sites by talking to <strong>Claude</strong> or <strong>ChatGPT</strong>, no coding needed. Add the connector <strong>https://mcp.fbnex.com</strong>, sign in with your FBNEX account and press Allow. Then just ask, for example: “publish my GitHub repository”, “why did my site fail?”, “save this DATABASE_URL from Neon” or “connect my domain shop.com”.</p><ul><li>Sees your sites, their state and logs, and explains errors in plain words.</li><li>Publishes from GitHub (also one folder of a repository) and publishes again.</li><li>Saves variables and connects domains, with the exact DNS records to create.</li><li><strong>Never deletes anything nor pays:</strong> that stays in the dashboard. Disconnect the assistant at any time in Settings.</li></ul>'],
        ['Not available yet', '<p>To be clear: FBNEX does not yet have a global network (CDN), pull request previews, serverless or edge functions, scheduled jobs (cron) or team accounts. Sites run on one server in Madrid.</p>'],
      ],
    },
  },
  pricing: {
    pt: {
      title: 'Preços da FBNEX: planos desde 4 € por mês, com IVA incluído',
      description: 'Planos Site (4 €), Starter (9 €), Pro (19 €) e Business (39 €) por mês, com IVA incluído. Site e Starter com 7 dias grátis. Sem custos escondidos.',
      h1: 'Preços',
      lead: 'Preços fixos em euros, com IVA incluído. Sem cobranças por uso nem custos escondidos. Mudas de plano ou cancelas quando quiseres.',
      sections: [
        ['Planos', () => planTable('pt')],
        ['Todos os planos incluem', '<ul><li>HTTPS automático e o teu próprio domínio.</li><li>Publicação a partir de uma pasta, ZIP ou GitHub.</li><li>Ajuda no painel, em inglês e português.</li><li>Extra opcional: IP de saída fixo por 5 € por mês (Starter, Pro e Business).</li></ul>'],
        ['Teste grátis e pagamentos', '<p>O Site e o Starter começam com <strong>7 dias grátis</strong>, uma vez por conta: pedimos o cartão e só cobramos ao 8.º dia, e se cancelares antes não pagas nada. O Pro e o Business são pagos desde o primeiro dia. Os pagamentos são feitos pelo Stripe: a FBNEX nunca vê o teu cartão. O plano Site também pode ser pago ao ano (36 €).</p>'],
        ['Perguntas frequentes', () => faqHtml(PRICING_FAQ.pt)],
      ],
      faqItems: PRICING_FAQ.pt,
    },
    en: {
      title: 'FBNEX pricing: plans from 4 € a month, VAT included',
      description: 'Site (4 €), Starter (9 €), Pro (19 €) and Business (39 €) plans a month, VAT included. Site and Starter start with 7 free days. No hidden costs.',
      h1: 'Pricing',
      lead: 'Fixed prices in euros, VAT included. No usage billing and no hidden costs. Change plan or cancel at any time.',
      sections: [
        ['Plans', () => planTable('en')],
        ['Every plan includes', '<ul><li>Automatic HTTPS and your own domain.</li><li>Deploys from a folder, a ZIP or GitHub.</li><li>Help in the dashboard, in English and Portuguese.</li><li>Optional add-on: a fixed outbound IP for 5 € a month (Starter, Pro and Business).</li></ul>'],
        ['Free trial and payments', '<p>Site and Starter start with <strong>7 free days</strong>, once per account: we ask for a card and charge only on day 8, and if you cancel before, you pay nothing. Pro and Business are paid from day one. Payments go through Stripe: FBNEX never sees your card. The Site plan can also be paid yearly (36 €).</p>'],
        ['Questions', () => faqHtml(PRICING_FAQ.en)],
      ],
      faqItems: PRICING_FAQ.en,
    },
  },
  docs: {
    pt: {
      title: 'Documentação da FBNEX: como publicar um site ou uma app',
      description: 'Guia da FBNEX: publicar a partir de uma pasta ou do GitHub, linguagens suportadas, variáveis, bases de dados, domínios, registos e limites.',
      h1: 'Documentação',
      lead: 'O essencial para pôr um site ou uma app no ar na FBNEX. O mesmo guia está no painel, em Documentação.',
      sections: [
        ['1. Criar conta e escolher um plano', '<p>Cria a conta e confirma o email. Para publicar, escolhe um plano na página Planos: o Site e o Starter começam com 7 dias grátis.</p>'],
        ['2. Publicar', '<p><strong>Pasta ou ZIP:</strong> em Publicar um site, larga a pasta. Um site simples vai logo para o ar; se a app usar uma base de dados, o FBNEX pergunta antes. <strong>GitHub:</strong> cola o link do repositório, ou liga o GitHub nas Definições para publicar a cada envio.</p>'],
        ['3. Como o FBNEX compila', '<p>Usa o Dockerfile do repositório, ou reconhece: Node.js (package.json com start ou build), Python (requirements.txt com Procfile, main.py ou app.py), Go (go.mod), PHP (composer.json ou index.php; o Laravel é servido a partir de public/), Ruby (Gemfile com Procfile, Rails, config.ru ou app.rb), Java (pom.xml ou build.gradle), Rust (Cargo.toml), Deno (deno.json), .NET (.csproj) e sites estáticos (index.html). A app tem de escutar em 0.0.0.0 e na porta da variável <code>PORT</code>. Se o código estiver numa subpasta (site/, frontend/…), o FBNEX encontra-o.</p>'],
        ['4. Variáveis e bases de dados', `<p>Em Variáveis guardas definições secretas; aplicam-se na publicação seguinte. Uma base de dados criada pelo FBNEX chega à app como <code>DATABASE_URL</code> ou <code>REDIS_URL</code>. As tuas (${EXTERNAL_DBS}) ligam-se na página Bases de dados e chegam como <code>DATABASE_URL</code>, <code>MONGODB_URI</code>, <code>REDIS_URL</code>, <code>TURSO_DATABASE_URL</code> com <code>TURSO_AUTH_TOKEN</code>, ou <code>FIREBASE_SERVICE_ACCOUNT</code>.</p>`],
        ['5. Domínio próprio', '<p>Junta o domínio na página Domínios e cria os dois registos DNS indicados: o endereço do site e um registo TXT que prova que o domínio é teu. O certificado HTTPS é emitido sozinho.</p>'],
        ['6. Registos, voltar atrás e limites', '<p>Os Registos mostram a compilação e a app a correr. Em Publicações, Voltar atrás publica de novo uma versão anterior. Cada site corre com a memória do plano, 1 CPU e 256 processos; uma compilação para ao fim de 30 minutos. Ainda não há tarefas agendadas (cron).</p>'],
        ['Ajuda', '<p>Com conta, abre a página Ajuda no painel: a primeira resposta é automática, em minutos, e a equipa responde a seguir. Sem conta, escreve para suportfbnex@gmail.com.</p>'],
      ],
    },
    en: {
      title: 'FBNEX documentation: how to deploy a website or an app',
      description: 'FBNEX guide: deploy from a folder or GitHub, supported languages, variables, databases, custom domains, logs and limits.',
      h1: 'Documentation',
      lead: 'The essentials to get a website or an app live on FBNEX. The same guide is in the dashboard, under Documentation.',
      sections: [
        ['1. Create an account and choose a plan', '<p>Create an account and confirm your email. To deploy, choose a plan on the Plans page: Site and Starter start with 7 free days.</p>'],
        ['2. Deploy', '<p><strong>Folder or ZIP:</strong> in Publish a site, drop the folder. A simple site goes live at once; if the app uses a database, FBNEX asks first. <strong>GitHub:</strong> paste the repository link, or connect GitHub in Settings to deploy on every push.</p>'],
        ['3. How FBNEX builds', '<p>It uses the repository\'s Dockerfile, or recognises: Node.js (package.json with start or build), Python (requirements.txt with a Procfile, main.py or app.py), Go (go.mod), PHP (composer.json or index.php; Laravel is served from public/), Ruby (Gemfile with a Procfile, Rails, config.ru or app.rb), Java (pom.xml or build.gradle), Rust (Cargo.toml), Deno (deno.json), .NET (.csproj) and static sites (index.html). The app must listen on 0.0.0.0 and the port in the <code>PORT</code> variable. Code in a subfolder (site/, frontend/…) is found.</p>'],
        ['4. Variables and databases', `<p>Variables hold secret settings; they apply on the next deployment. A database created by FBNEX reaches the app as <code>DATABASE_URL</code> or <code>REDIS_URL</code>. Your own (${EXTERNAL_DBS}) are connected on the Databases page and arrive as <code>DATABASE_URL</code>, <code>MONGODB_URI</code>, <code>REDIS_URL</code>, <code>TURSO_DATABASE_URL</code> with <code>TURSO_AUTH_TOKEN</code>, or <code>FIREBASE_SERVICE_ACCOUNT</code>.</p>`],
        ['5. Custom domain', '<p>Add the domain on the Domains page and create the two DNS records shown: the site\'s address and a TXT record proving the domain is yours. The HTTPS certificate is issued on its own.</p>'],
        ['6. Logs, rollbacks and limits', '<p>Logs show the build and the running app. On Deployments, Roll back redeploys an earlier version. Each site runs with its plan\'s memory, 1 CPU and 256 processes; a build stops after 30 minutes. Scheduled jobs (cron) are not available yet.</p>'],
        ['Help', '<p>With an account, open the Help page in the dashboard: the first answer is automatic, within minutes, and the team follows up. Without an account, write to suportfbnex@gmail.com.</p>'],
      ],
    },
  },
  about: {
    pt: {
      title: 'Sobre a FBNEX: alojamento de sites e apps para todo o mundo',
      description: 'O que é a FBNEX, quem a fundou, para quem é, onde ficam os dados e como contactar. Uma plataforma de alojamento e publicação de sites e aplicações para todo o mundo.',
      h1: 'Sobre a FBNEX',
      lead: 'A FBNEX é uma plataforma de alojamento e publicação (cloud hosting e deployment) de sites e aplicações, para pessoas e empresas de qualquer país. Existe para que qualquer pessoa ponha um site ou uma app no ar em minutos, sem configurar servidores, com preços fixos em euros.',
      sections: [
        ['Quem fundou', '<p>A FBNEX foi fundada por <strong>Feliciano Barata</strong>, que a desenhou e a constrói.</p>'],
        ['Estado', '<p>A FBNEX está <strong>ativa desde dezembro de 2026</strong>: publica sites e apps de clientes reais, com planos pagos (Site, Starter, Pro e Business) e pagamentos pelo Stripe.</p>'],
        ['Para todo o mundo', '<ul><li>Clientes de qualquer país: os pagamentos com cartão são aceites pelo Stripe.</li><li>Painel em inglês e português, escolhido conforme a língua do teu navegador.</li><li>Servidores na União Europeia, o que ajuda quem precisa de cumprir o RGPD.</li></ul>'],
        ['Para quem é', '<ul><li><strong>Pequenos negócios</strong> que querem um site simples com domínio próprio (plano Site, 4 € por mês).</li><li><strong>Programadores e freelancers</strong> que publicam apps e APIs com base de dados (Starter e Pro).</li><li><strong>Agências e empresas</strong> com vários projetos (Business).</li></ul>'],
        ['Onde ficam os dados', '<p>Os sites correm num servidor em Madrid (Espanha) e os dados das contas ficam em Frankfurt (Alemanha), ambos na União Europeia. As bases de dados têm uma cópia de segurança por dia, guardada 7 dias. Os pagamentos são feitos pelo Stripe.</p>'],
        ['Como trabalhamos', '<ul><li>Só prometemos o que a plataforma faz hoje; o que ainda não existe está escrito em Funcionalidades.</li><li>Preços fixos, sem custos escondidos, e avisamos 30 dias antes de qualquer mudança de preço.</li><li>Segurança revista com regularidade: contas isoladas, servidores atualizados e acesso protegido.</li></ul>'],
        ['Contacto', '<p>Com conta: página Ajuda no painel. Sem conta: suportfbnex@gmail.com.</p>'],
        ['Ligações oficiais', `<ul><li>Site: <a href="${ORIGIN}/">fbnex.com</a></li><li>Painel: <a href="${ORIGIN}${SIGNIN}">fbnex.com/apps/dashboard</a></li></ul>`],
      ],
    },
    en: {
      title: 'About FBNEX: website and app hosting for everyone, worldwide',
      description: 'What FBNEX is, who founded it, who it is for, where data lives and how to get in touch. A cloud hosting and deployment platform for websites and applications, worldwide.',
      h1: 'About FBNEX',
      lead: 'FBNEX is a cloud hosting and deployment platform for websites and applications, for people and businesses in any country. It exists so that anyone can get a site or an app online in minutes, without configuring servers, with fixed prices in euros.',
      sections: [
        ['Founder', '<p>FBNEX was founded by <strong>Feliciano Barata</strong>, who designs and builds it.</p>'],
        ['Status', '<p>FBNEX has been <strong>live since December 2026</strong>: it runs real customers\' sites and apps, with paid plans (Site, Starter, Pro and Business) and payments through Stripe.</p>'],
        ['Worldwide', '<ul><li>Customers from any country: card payments are accepted through Stripe.</li><li>Dashboard in English and Portuguese, chosen from your browser\'s language.</li><li>Servers in the European Union, which helps anyone who needs GDPR compliance.</li></ul>'],
        ['Who it is for', '<ul><li><strong>Small businesses</strong> that want a simple site on their own domain (Site plan, 4 € a month).</li><li><strong>Developers and freelancers</strong> deploying apps and APIs with a database (Starter and Pro).</li><li><strong>Agencies and companies</strong> with several projects (Business).</li></ul>'],
        ['Where data lives', '<p>Sites run on a server in Madrid (Spain) and account data is stored in Frankfurt (Germany), both in the European Union. Databases are backed up daily and backups are kept for 7 days. Payments go through Stripe.</p>'],
        ['How we work', '<ul><li>We only promise what the platform does today; what is missing is listed under Features.</li><li>Fixed prices, no hidden costs, and 30 days\' notice before any price change.</li><li>Regular security reviews: isolated accounts, patched servers and protected access.</li></ul>'],
        ['Contact', '<p>With an account: the Help page in the dashboard. Without one: suportfbnex@gmail.com.</p>'],
        ['Official links', `<ul><li>Website: <a href="${ORIGIN}/">fbnex.com</a></li><li>Dashboard: <a href="${ORIGIN}${SIGNIN}">fbnex.com/apps/dashboard</a></li></ul>`],
      ],
    },
  },
  '': {
    en: {
      title: 'FBNEX: deploy websites and apps in minutes, priced in euros',
      description: 'FBNEX is a cloud hosting and deployment platform: drop a folder or connect GitHub, run Node.js, Python, Go, PHP, Ruby, Java and more, with databases, HTTPS and custom domains. From 4 € a month.',
      h1: 'Put your site online in minutes',
      lead: 'FBNEX is a cloud hosting and deployment platform for websites and applications. Drop a folder or connect GitHub: FBNEX builds it, puts it online with HTTPS and keeps it running, with databases in the same place. Fixed prices in euros, from 4 € a month.',
      sections: [
        ['What you can run', `<p>Static sites and always-on apps in ${LANGUAGES}, or anything with a Dockerfile. Managed PostgreSQL and Redis, or your own database (${EXTERNAL_DBS}).</p>`],
        ['How it works', '<ol><li><strong>Drop a folder or paste a GitHub link</strong> in the dashboard.</li><li><strong>FBNEX recognises the language</strong>, builds it and switches traffic only once the new version answers.</li><li><strong>Your site is live</strong> at name.fbnex.com or on your own domain, with HTTPS.</li></ol>'],
        ['Talk to Claude or ChatGPT', '<p>No coding needed: add the connector <strong>https://mcp.fbnex.com</strong> to Claude or ChatGPT and ask it to publish your GitHub repository, explain why a site failed, save a variable or connect your domain. It never deletes anything nor pays. <a href="/en/features/">How it works</a>.</p>'],
        ['Pricing', () => `${planTable('en')}<p>Site and Starter start with 7 free days. <a href="/en/pricing/">Full pricing</a>.</p>`],
        ['Compare', '<p>Honest comparisons: <a href="/en/alternatives/vercel/">FBNEX vs Vercel</a>, <a href="/en/alternatives/netlify/">FBNEX vs Netlify</a>, <a href="/en/alternatives/railway/">FBNEX vs Railway</a>.</p>'],
      ],
    },
  },
};

for (const [id, c] of Object.entries(COMPETITORS)) {
  PAGES[`alternatives/${id}`] = {};
  for (const lang of ['pt', 'en']) {
    const x = c[lang];
    const pt = lang === 'pt';
    PAGES[`alternatives/${id}`][lang] = {
      title: x.title, description: x.description, h1: `FBNEX vs ${c.name}`, lead: x.lead,
      sections: [
        [pt ? `Onde a ${c.name} é mais forte` : `Where ${c.name} is stronger`, `<ul>${x.them.map((t) => `<li>${t}</li>`).join('')}</ul>`],
        [pt ? 'Onde a FBNEX é diferente' : 'Where FBNEX is different', `<ul>${x.us.map((t) => `<li>${t}</li>`).join('')}</ul>`],
        [pt ? 'Qual escolher' : 'Which to choose', x.when.map((t) => `<p>${t}</p>`).join('')],
        [pt ? 'Preços da FBNEX' : 'FBNEX pricing', () => planTable(lang)],
        [pt ? 'Perguntas frequentes' : 'Questions', () => faqHtml(x.faq)],
        [pt ? 'Nota' : 'Note', `<p class="muted">${pt ? `A informação sobre a ${c.name} foi revista em ${UPDATED.pt} e resume o que o serviço publica no seu site. Confirma sempre os detalhes e os preços atuais em` : `Information about ${c.name} was reviewed in ${UPDATED.en} and summarises what the service publishes on its website. Always check current details and prices at`} <a href="${c.site}" rel="nofollow noopener">${c.site.replace(/^https:\/\/(www\.)?/, '')}</a>.</p>`],
      ],
      faqItems: x.faq,
    };
  }
}

// ---------------------------------------------------------------- template
const ORG = { '@type': 'Organization', '@id': `${ORIGIN}/#org`, name: 'FBNEX', url: `${ORIGIN}/`, logo: `${ORIGIN}/icon-512.png`, email: 'suportfbnex@gmail.com', founder: { '@type': 'Person', name: 'Feliciano Barata' }, foundingDate: '2026', areaServed: 'Worldwide' };
const appSchema = (lang) => ({
  '@type': 'SoftwareApplication', '@id': `${ORIGIN}/#app`, name: 'FBNEX', applicationCategory: 'DeveloperApplication', applicationSubCategory: 'Cloud hosting and deployment', operatingSystem: 'Web',
  url: `${ORIGIN}/`, publisher: { '@id': `${ORIGIN}/#org` }, inLanguage: ['pt-PT', 'en'],
  description: lang === 'pt' ? 'Plataforma de alojamento e publicação de sites e aplicações: publicar a partir de uma pasta ou do GitHub, bases de dados, domínios com HTTPS e preços fixos em euros.' : 'Cloud hosting and deployment platform for websites and applications: deploy from a folder or GitHub, databases, custom domains with HTTPS and fixed prices in euros.',
  offers: PLANS.map((p) => ({ '@type': 'Offer', name: p.name, price: String(p.price), priceCurrency: 'EUR', url: `${ORIGIN}/pricing/`, category: 'subscription', priceSpecification: { '@type': 'UnitPriceSpecification', price: String(p.price), priceCurrency: 'EUR', unitCode: 'MON', valueAddedTaxIncluded: true } })),
});

function page(slug, lang, p) {
  const t = T[lang];
  const pt = lang === 'pt';
  const other = pt ? 'en' : 'pt';
  const self = abs(lang, slug);
  const alternates = `<link rel="alternate" hreflang="pt-PT" href="${abs('pt', slug)}">\n<link rel="alternate" hreflang="en" href="${abs('en', slug)}">\n<link rel="alternate" hreflang="x-default" href="${abs('en', slug)}">`;
  const crumbs = [{ name: t.home, item: abs(lang, '') }, ...(slug ? [{ name: p.h1, item: self }] : [])];
  const graph = [ORG, appSchema(lang),
    { '@type': 'WebSite', '@id': `${ORIGIN}/#site`, url: `${ORIGIN}/`, name: 'FBNEX', publisher: { '@id': `${ORIGIN}/#org` }, inLanguage: ['pt-PT', 'en'] },
    { '@type': 'WebPage', '@id': `${self}#page`, url: self, name: p.title, description: p.description, inLanguage: pt ? 'pt-PT' : 'en', isPartOf: { '@id': `${ORIGIN}/#site` }, about: { '@id': `${ORIGIN}/#app` }, dateModified: MODIFIED },
    { '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.item })) }];
  if (p.faqItems) graph.push({ '@type': 'FAQPage', mainEntity: p.faqItems.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: strip(a) } })) });
  const nav = t.nav.map(([s, label]) => `<a href="${path(lang, s)}"${s === slug ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const body = p.sections.map(([h, html]) => `<section><h2>${h}</h2>${typeof html === 'function' ? html() : html}</section>`).join('\n');
  return `<!doctype html>
<html lang="${pt ? 'pt-PT' : 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
<link rel="canonical" href="${self}">
${alternates}
<meta property="og:type" content="website">
<meta property="og:site_name" content="FBNEX">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.description)}">
<meta property="og:url" content="${self}">
<meta property="og:image" content="${ORIGIN}/share.jpg">
<meta property="og:locale" content="${pt ? 'pt_PT' : 'en_GB'}">
<meta property="og:locale:alternate" content="${pt ? 'en_GB' : 'pt_PT'}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(p.title)}">
<meta name="twitter:description" content="${esc(p.description)}">
<meta name="twitter:image" content="${ORIGIN}/share.jpg">
<meta name="theme-color" content="#0b0c0f">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/pages.css">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })}</script>
</head>
<body>
<header class="top"><div class="wrap top__row">
  <a class="logo" href="${path(lang, '')}"><img src="/favicon-48.png" width="28" height="28" alt="">FBNEX</a>
  <nav class="top__nav" aria-label="${t.mainNav}">${nav}</nav>
  <div class="top__actions"><a class="lang" href="${path(other, slug)}" hreflang="${other === 'pt' ? 'pt-PT' : 'en'}" lang="${other === 'pt' ? 'pt-PT' : 'en'}">${t.switchTo}</a><a class="link-plain" href="${SIGNIN}">${t.signin}</a><a class="btn btn--primary btn--sm" href="${SIGNUP}">${t.signup}</a></div>
</div></header>
<main class="wrap content">
  <h1>${p.h1}</h1>
  <p class="lead">${p.lead}</p>
  <p class="meta">${t.updated} ${UPDATED[lang]}</p>
${body}
  <p class="cta"><a class="btn btn--primary" href="${SIGNUP}">${t.signupCta}</a> <a class="btn" href="${path(lang, 'pricing')}">${t.pricingCta}</a></p>
</main>
<footer class="foot"><div class="wrap foot__grid">
  <div><a class="logo" href="${path(lang, '')}"><img src="/favicon-48.png" width="24" height="24" alt="">FBNEX</a><p class="muted">${t.note}</p></div>
  <div><h2>${t.product}</h2><ul>${t.nav.map(([s, label]) => `<li><a href="${path(lang, s)}">${label}</a></li>`).join('')}</ul></div>
  <div><h2>${t.compare}</h2><ul>${Object.values(COMPETITORS).map((c) => `<li><a href="${path(lang, `alternatives/${c.name.toLowerCase()}`)}">FBNEX vs ${c.name}</a></li>`).join('')}</ul></div>
  <div><h2>${t.company}</h2><ul><li><a href="/termos.html" hreflang="pt-PT">${t.terms}</a></li><li><a href="/privacidade.html" hreflang="pt-PT">${t.privacy}</a></li><li><a href="${SIGNIN}">${t.help}</a></li><li><a href="mailto:suportfbnex@gmail.com">${t.issues}</a></li></ul></div>
</div><p class="wrap muted foot__legal">© 2026 FBNEX</p></footer>
</body>
</html>
`;
}

// ---------------------------------------------------------------- write the pages, the sitemap and llms.txt
const written = [];
for (const [slug, langs] of Object.entries(PAGES)) {
  for (const [lang, p] of Object.entries(langs)) {
    const rel = `${lang === 'en' ? 'en/' : ''}${slug ? `${slug}/` : ''}index.html`;
    mkdirSync(dirname(join(SITE, rel)), { recursive: true });
    writeFileSync(join(SITE, rel), page(slug, lang, p));
    written.push(rel);
  }
}

const slugs = ['', ...Object.keys(PAGES).filter(Boolean)];
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${slugs.flatMap((s) => ['pt', 'en'].map((l) => `  <url><loc>${abs(l, s)}</loc><lastmod>${MODIFIED}</lastmod>
    <xhtml:link rel="alternate" hreflang="pt-PT" href="${abs('pt', s)}"/>
    <xhtml:link rel="alternate" hreflang="en" href="${abs('en', s)}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${abs('en', s)}"/></url>`)).join('\n')}
  <url><loc>${ORIGIN}/termos.html</loc><lastmod>2026-12-17</lastmod></url>
  <url><loc>${ORIGIN}/privacidade.html</loc><lastmod>2026-12-17</lastmod></url>
</urlset>
`;
writeFileSync(join(SITE, 'sitemap.xml'), sitemap);

const llms = `# FBNEX

> FBNEX is a cloud hosting and deployment platform for websites and applications, for customers worldwide. Drop a folder or a ZIP, or connect GitHub; FBNEX builds the app, puts it online with HTTPS at name.fbnex.com or a custom domain, and keeps it running. Fixed prices in euros with VAT included, from 4 € a month. Dashboard in English and Portuguese.

- Founder: Feliciano Barata.
- Status: live since December 2026, with paid plans and payments through Stripe (cards from any country).

- Category: cloud hosting and deployment platform (PaaS), in the same space as Vercel, Netlify and Railway.
- Runs: static sites and always-on apps in ${LANGUAGES}, or anything with a Dockerfile; code in one subfolder of a repository is found on its own.
- Databases: managed PostgreSQL 16 and Redis 7 with daily backups kept 7 days, or the customer's own (${EXTERNAL_DBS}).
- Deploys: zero downtime (a new version gets traffic only once it answers), one-click rollback, logs, CPU and memory metrics, an email when a site goes live or a deployment fails.
- Security: isolated containers with memory, CPU and process limits; secrets never shown in logs; optional fixed outbound IP (5 € a month).
- AI assistants: an MCP server at https://mcp.fbnex.com lets Claude, ChatGPT or any MCP client manage the customer's sites by conversation (list, publish from GitHub, publish again, read logs, set variables, connect domains); customers sign in with OAuth and allow it; it never deletes or pays.
- Hosting: one server in Madrid (EU); account data in Frankfurt (EU). No global CDN.
- Not available yet: pull request previews, serverless or edge functions, scheduled jobs (cron), team accounts.
- Pricing (a month, VAT included): ${PLANS.map((p) => `${p.name} ${p.price} €${p.yearly ? ` (or ${p.yearly} € a year)` : ''}`).join(', ')}. Site and Starter start with 7 free days (card required). There is no free-forever plan.

## Pages
- [Features](${ORIGIN}/en/features/): what FBNEX does and what it does not do yet
- [Pricing](${ORIGIN}/en/pricing/): plans, limits, trial and payments
- [Documentation](${ORIGIN}/en/docs/): how to deploy, supported languages, variables, databases, domains
- [About](${ORIGIN}/en/about/): who it is for, where data lives, contact
- [FBNEX vs Vercel](${ORIGIN}/en/alternatives/vercel/)
- [FBNEX vs Netlify](${ORIGIN}/en/alternatives/netlify/)
- [FBNEX vs Railway](${ORIGIN}/en/alternatives/railway/)
- The same pages in Portuguese: ${ORIGIN}/ and the same paths without /en/

## Contact
- Customers: the Help page in the dashboard (${ORIGIN}/apps/dashboard/)
- Without an account: suportfbnex@gmail.com
`;
writeFileSync(join(SITE, 'llms.txt'), llms);
console.log(`${written.length} pages, sitemap.xml and llms.txt written:\n${written.join('\n')}`);
