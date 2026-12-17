# FBNEX

[![CI](https://github.com/Fbarata03/FBNEX/actions/workflows/ci.yml/badge.svg)](https://github.com/Fbarata03/FBNEX/actions/workflows/ci.yml)

Cloud hosting and deployment SaaS: connect a GitHub repository and every push becomes a deploy, with databases, private networking, logs, environment variables, health checks, rollbacks and custom domains.

> **Status: online and connected to Supabase.** Website: https://fbnex.com/ · Dashboard: https://fbnex.com/apps/dashboard/. Accounts use Supabase Auth; projects, services and early access requests are stored in Postgres protected by row level security (49 security tests, and checked on the live project: visitors are refused on all 10 tables). GitHub App `fbnex` is live: users connect GitHub in Settings and pick repositories; each push to a selected repository's default branch queues a deployment (verified live). The FBNEX Cloud Engine (`services/engine`) builds services into containers and runs them with health checks, zero-downtime switches and rollbacks; it runs on an Oracle Cloud Always Free server (Madrid, ARM, 4 cores, 24 GB) set up by `infra/engine-server/setup.sh`. Static sites are served by nginx. Services get environment variables, managed PostgreSQL and Redis on a private network per project with daily backups, CPU and memory monitoring, and custom domains with automatic HTTPS. Containers run with memory, CPU and process limits, without privilege escalation, and cannot reach the cloud metadata service, the private cloud network or the host's SSH. New accounts need approval before they deploy, each account runs at most 3 services at once, and custom domains need a TXT ownership record (TD-20). A real-Docker check (`services/engine/scripts/smoke.mjs`) passed on the server for Node, Python, Go, static and Dockerfile apps, crash restarts and both databases. **Plans** (`public.plans`, migrations `20261217120000_plans.sql` and `20261217160000_trial_only_and_static_ip.sql`): a card is needed to start: new accounts have no plan until they subscribe (migration `20261217220000_card_trial.sql`); Starter comes with 7 free days in Stripe Checkout, once per account (`trial_period_days`, card always collected, charged on day 8 unless cancelled; a trialing subscription counts as Starter), and Pro and Business are paid at once, then Starter (9 €: 3 parts, 512 MB per site, 1 database, own domains, 250 MB uploads), Pro (19 €: 10 parts, 1 GB, 3 databases, 1 GB uploads) and Business (39 €: 25 parts, 2 GB, 10 databases, 3 GB uploads), prices per month with VAT. When a trial ends without a subscription the account has no plan (the `free` row, nothing runs): the engine stops its sites at its next hourly check, keeping files and data, and publishing says the trial has ended (`expire_trials`). The **fixed outbound IP** add-on (5 €/month, Stripe price `STRIPE_PRICE_STATIC_IP`, or switched on by an administrator) shows the engine server's fixed address (`app_settings.static_outbound_ip`, read through `my_static_ip`) to allow in the firewalls of banks, payment providers or databases; it is shared by the sites on FBNEX. A plan's limits are copied onto the profile (`apply_plan`): the deploy check enforces parts and databases, a trigger refuses own domains on Free, and the engine starts each container with the plan's memory. The dashboard has a **Plans** page and a trial notice on the overview; the website has a pricing section. Payments go through Stripe Checkout and the customer portal (Edge Functions `billing-checkout`, `billing-portal`, `stripe-webhook`, which needs `--no-verify-jwt` like the others; on each event it re-reads all the customer's subscriptions from the Stripe API and keeps the best active plan, so the endpoint's API version and the order of events do not matter; checkout asks Stripe for an active subscription before creating another, opening the portal re-syncs the plan, administrators keep their own plan, and never uses Stripe Tax: customers pay exactly 9, 19 or 39 €); a Stripe key missing a permission makes checkout, the portal and the payments panel say which one (the `rak_...` name, never the key); they stay off until the secrets `STRIPE_SECRET_KEY` (a secret key, or a restricted `rk_live_` key with customers, subscriptions, Checkout, billing portal, invoices and payment methods), `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_PRO` and `STRIPE_PRICE_BUSINESS` are set, and until then an administrator sets a plan by hand on the Administration page (for example after a bank transfer). Paying for a plan approves the account to publish straight away. Paying again also brings back the sites and databases that stopped (when the trial or the last plan ended): they are queued again, oldest first, as far as the plan allows, each from its last commit or uploaded files (`restart_stopped`, migration `20261217240000_auto_restart.sql`). Moving to a smaller plan with more parts running than it allows starts a 7-day grace period shown on the overview and the Plans page (`profiles.over_limit_since`, `my_plan_usage`); after it the engine stops the newest extra sites and databases every hour (`enforce_plan_limits`), keeping their data and images, so they can run again on a bigger plan (migration `20261217140000_plan_changes.sql`). The brand icon (the cloud-and-server mark from the FBNEX artwork on a rounded navy tile) is the favicon in every size (`favicon.ico`, `favicon-32/48.png`, `apple-touch-icon.png`, `icon-192/512.png` in `apps/site` and `apps/dashboard`) and the logo in the site's nav, the legal pages, the dashboard sidebar and the sign-in page; Google Search shows the 48px icon. The website follows one order: hero ("Põe o teu site no ar em minutos", with the trial line under the buttons), how it works in three steps with real dashboard pictures (`apps/site/assets/shots`, captured by the browser test with `FBNEX_SITE_SHOTS=1`), benefits, the dashboard, prices, guarantees (only facts from the terms), FAQ and one closing call to action; news sign-up is an email field in the footer. The pricing cards read `public.plans` (`apps/site/js/plans.js`) and word the features as the dashboard does. The website's hero window sits on a slow WebGL silk-folds ground (`apps/site/assets/effects`, with a pause button and a still fallback); its pricing section shows the three paid plans and the fixed IP add-on. The website only claims what FBNEX does (no pull-request previews or scale-to-zero, no test step). The dashboard shows the account's state before anything is uploaded (start the plan with the date of the first charge, trial active with its end date, trial ended, or waiting for approval: one sentence and one button each), first steps for an account with no sites, hides an empty activity list, and only offers the upload area to accounts that can publish. The menu has three groups (Main, Resources, Account) under a Publish a site button; the language switch shows Português / English with the current one marked; the unverified "Connected to Supabase" line is gone; the guide states the memory per plan and how to ask for a restore. The dashboard sidebar uses the logo's colours (deep navy, light ink, a cyan current page), by redefining the colour tokens inside `.sidebar`. Stripe customers are created with Portuguese as their language and Checkout and the portal open in Portuguese, so invoices and receipts are in Portuguese. After paying, Stripe sends the customer back to `#/plans/paid`, which reads the profile again every few seconds until the webhook has given the plan, then says it is active with a Publish a site button. The Plans page has a **Your payments** panel (Edge Function `billing-summary`): the monthly total, each subscription with its next payment or end date, a failed payment warning, the card on file, and the last invoices with Pay now and PDF links; Stripe's portal is only for changing the card or cancelling, and customers carry their dashboard name to Stripe. Administrator accounts never pay: checkout refuses them, and the Plans page offers **View as customer** (free trial, Starter, Pro, Business or no plan), which shows the customer's notices, plan cards and a sample payments panel in that browser tab only; its buttons say what would happen and charge nothing. **Server capacity** (migration `20261217200000_server_capacity.sql`): each running part reserves its plan's memory (a database 512 MB); a new part waits with a clear message when the total would pass `app_settings.engine_capacity_mb` (set to 60000 MB on the 24 GB server: about 13 GB are free for sites and a typical part uses a fifth of its limit, so roughly 100 parts; adjust it as the meter and real memory show), while running parts always redeploy; the Administration page shows the meter. Help requests get a first answer in about two minutes from the **FBNEX assistant**: the engine asks an open-source model (Qwen 2.5 7B via Ollama; the 3B model answered faster but in Brazilian Portuguese and with made-up steps) running on the same Oracle server, bound to 127.0.0.1, with the FBNEX facts and the account's site states and last failed log lines (`services/engine/src/assistant.mjs`). It costs nothing and has no request limit (20 answers per account per day so one person cannot hog the server); the request stays open for an administrator, who can answer over it. An uptime check runs every 5 minutes and opens an `outage` issue if anything stops answering. The repository can deploy itself on the engine with its root `Dockerfile` (https://website.fbnex.com while that service exists; it was removed from the dashboard on 16 Dec 2026). See [docs/ROADMAP.md](docs/ROADMAP.md).

## What is here

| Path | What it is | State |
| `apps/site/` | The website (pt-PT): landing page that invites people to create a free account and publish (folder or GitHub), with an Entrar link to the dashboard and an email form for news; privacy and terms pages; the early access form script; the audited production assets with their icon credits | Live on fbnex.com; GitHub Pages publishes this folder |
| `apps/site/` | The website (pt-PT): landing page that (pt-PT): invites people to create a free account and publish (folder or GitHub), with an Entrar link to the dashboard; the email form stays for news plus privacy and terms pages, the early access form script and the audited production assets | Live on fbnex.com; GitHub Pages publishes this folder |
| `apps/site/robots.txt`, `sitemap.xml`, `google42cefee46bbd347c.html` | Search engines: what to index (not the dashboard), the page list, Google Search Console verification | Live on fbnex.com; verified in Google Search Console |
| `Dockerfile` | How the Cloud Engine builds this repository when it is published as a site (it was https://website.fbnex.com): nginx serving `apps/site` and the dashboard, the same files as fbnex.com | Ready; no such service at the moment |
| `.gitignore`, `.gitattributes` | Ignored paths (browser profiles, screenshots, secrets) and LF line endings | Current |
| `.github/workflows/` | CI (tests on every push; browser test failures also become GitHub annotations), GitHub Pages publishing, Cloudflare Pages publishing (runs only with its secrets), uptime check every 5 minutes | Current |
| `apps/dashboard/` | Dashboard: overview that leads with publishing (drop a folder or paste a GitHub link) and lists the user's sites with their fbnex.com addresses; no beta label; **Publish a site** assistant (paste a GitHub link, or drop the site's folder or a ZIP with no GitHub at all, like Netlify; see what FBNEX found, publish, watch the progress), projects, services, deployments, databases, domains, logs, settings; **Portuguese by default, English optional** (`src/i18n.js`, TD-21). Menu: Overview, projects and the rest, **Documentation** (Guia in Portuguese: how FBNEX works) and **Help** (Ajuda: ask FBNEX a question and read the answer); administrators also see Administration. Design: the website's light palette and type (light grey ground, white panels, blue `#1f2de6` for actions, Instrument Sans); sign in with email, GitHub or Google | Connected to Supabase when `config.js` has the keys; preview mode otherwise ([README](apps/dashboard/README.md)) |
| `PRODUCT.md` | Product truth for design work: users, stage, constraints, brand commitments | Current |
| `apps/api/` | Future API, only if Supabase is not enough | Not started |
| `services/engine/` | FBNEX Cloud Engine: claims queued deployments, builds images (Dockerfile or detected Node, Python, Go, static), runs containers, health checks, traffic switch, rollback, logs ([README](services/engine/README.md)) | Implemented and tested; runs on a machine with Docker |
| `services/builder/`, `services/orchestrator/` | Pointers to `services/engine` (TD-16) | Current |
| `infra/engine-server/` | Cloud server setup for the engine: install script (Docker, Node.js, Caddy, firewall), systemd service, HTTPS on demand | Running on the Oracle Cloud Always Free VM `fbnex-engine` |
| `packages/ui/`, `packages/shared/` | Future shared tokens, components and types | Not started |
| `infra/supabase/` | Database schema, RLS policies, triggers and their tests | Ready to apply ([README](infra/README.md)) |
| `infra/supabase/functions/` | GitHub App installation, repository selection and signed webhook Edge Functions | Live on the Supabase project, GitHub App `fbnex` configured |
| `infra/scripts/create-github-app.mjs` | Creates the GitHub App in one click from a manifest and stores its keys as Supabase secrets (never in the repository) | Used on 14 Dec 2026; needs `npx supabase login` first |
| `package.json` | Dev tooling and scripts: tests, and `npm run engine` | Current |
| `docs/` | Architecture, roadmap, decisions, asset audit | Current |

## Run locally

No build. Serve the repository root over HTTP (both apps use ES modules, so opening the files directly does not work):

```bash
python -m http.server 8080
```

- Website: http://localhost:8080/
- Dashboard: http://localhost:8080/apps/dashboard/ (uses the live Supabase project in `apps/dashboard/config.js`; empty both values there for preview mode)

Connect Supabase (free plan): follow [infra/README.md](infra/README.md), then create an account at http://localhost:8080/apps/dashboard/auth.html.

## Tests

```bash
npm install
npm run test:db    # row level security tests for the Supabase schema (PGlite)
npm run test:engine  # Cloud Engine: build detection, deploy flow, databases, metrics, domains, proxy (no Docker needed)
npm run test:e2e   # browser tests: dashboard and early access form (headless Chrome, fake Supabase)
npm test           # all of them
```

The GitHub App key handling has its own Deno test (`infra/supabase/functions/_shared/github.test.ts`), run in CI.

The browser tests live in `tests/e2e/` and need Chrome (`CHROME_PATH` overrides its path). They never touch the real Supabase project: `config.js` and supabase-js are swapped at the network layer for test values and an in-memory fake. CI runs all of them on every push.

## Publish

- **GitHub Pages** (`.github/workflows/pages.yml`): every push to `main` publishes the website at the root and the dashboard at `/apps/dashboard/`. Only public files are published (docs, infra and tooling stay out). Live at https://fbnex.com/ (custom domain bought at Amen.pt: apex A records to GitHub Pages, `www` CNAME to `fbarata03.github.io`; the old `fbarata03.github.io/FBNEX/` address redirects there). Pages source: GitHub Actions.
- **Cloudflare Pages** (`.github/workflows/dashboard-cloudflare.yml`): publishes the dashboard alone once the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` exist and a Pages project `fbnex-dashboard` is created.
- After the first publish, add the published dashboard address to the Supabase redirect URLs (see [infra/README.md](infra/README.md)).

## Architecture (target, free tier first)

| Part | Hosting |
|---|---|
| Website: landing and docs | GitHub Pages |
| Dashboard: projects, services, deployments, account | Cloudflare Pages |
| Backend and database: auth, data, API | Supabase Free |
| Customer databases (later, the Databases product) | Neon, considered for the Cloud Engine (TD-13) |
| FBNEX Cloud Engine: builds, containers, servers | Oracle Cloud Always Free ARM VM (`infra/engine-server`) |

Details: [docs/PROJECT_ARCHITECTURE.md](docs/PROJECT_ARCHITECTURE.md) and [docs/TECHNICAL_DECISIONS.md](docs/TECHNICAL_DECISIONS.md).

## Known limitations

- The early access form stores requests only once `apps/dashboard/config.js` has the Supabase keys; until then it opens a `mailto:` to a placeholder address.
- The privacy policy has no own email address yet; requests go through GitHub Issues.
- No canonical URL until the domain is chosen.
- The dashboard needs a Supabase project: add its URL and anon key to `apps/dashboard/config.js` (see [infra/README.md](infra/README.md)).
- Dashboard forms trim pasted spaces before checking a field, so `Fbarata03/FBNEX` copied with a space is accepted.
- Every site gets a unique public name; it is served at `https://<name>.fbnex.com` (wildcard DNS record `*.fbnex.com` at Amen pointing at the engine server, TD-24). The engine's health report is at https://fbnex-status.fbnex.com/. Custom domains work through a DNS record. Database backups are daily (kept 7 days) and restored by hand; cron jobs cannot be deployed yet. All customers share one server and one Docker: isolation is good for trusted users, not yet for untrusted ones. No billing.
- Supabase project: `lcvhxiluuyaqangvpddj` (Free plan). Auth Site URL is the published dashboard, with redirect URLs for it and for `localhost:8080` (see [infra/README.md](infra/README.md)). Free projects pause after a week without activity.
- Each account keeps at most 100 MB of uploaded site files (50 MB per upload); the engine keeps the 3 newest uploads per site and the live one, and removes uploads of deleted sites. New accounts are approved by an administrator on the dashboard's Administration page.
- Oracle runs Pay-As-You-Go with Always Free resources only; the budget `fbnex-1-euro` emails the owner if any cost appears (it alerts, it does not block).
- New accounts must confirm their email before signing in. The sign-in page says so and offers "Resend confirmation email"; the free Supabase mail service sends only a few emails per hour.
- The dashboard uses the website's palette and type too (light grey ground, white panels, the blue `#1f2de6` for actions, Instrument Sans; tokens at the top of `apps/dashboard/styles.css`), so the website, sign-in and dashboard read as one product.
- The sign-in page (`apps/dashboard/auth.html`, `body.site-look`) uses the website's look (light ground, blue action, Instrument Sans, one centred column), so fbnex.com and signing in feel like one place. The website's calls to action open the sign-up form ("Criar conta", "Começar grátis"); the email form only signs people up for news. The early-access browser test loads `apps/site/`, the folder GitHub Pages publishes.
- Administration (`#/admin`, administrators only): help requests to answer and close, every account with its limits (parts that may run, uploaded storage) and deploy approval, and every site of every account with its owner, address and a Remove button. Everyone has a Help page (`#/support`) to ask FBNEX for help and read the answers (`support_requests`, migration `20261217020000_admin_and_support.sql`). Administrator accounts get at least 20 parts and 1 GB of uploads.
- Removing a project that has a GitHub repository selected releases the repository first (`projects_release_repositories` trigger), so the project can always be removed and the repository chosen again elsewhere.
- Sign in with GitHub or Google: the sign-in page shows a button for each provider switched on in Supabase Auth (Authentication → Sign In / Providers) and hides the rest. Both use the callback `https://lcvhxiluuyaqangvpddj.supabase.co/auth/v1/callback`; the profile takes its name from the provider account. SSO (SAML) needs the Supabase Pro plan, so it is not offered. The privacy page (`apps/site/privacidade.html`) says what these logins share, as Google requires before publishing the consent screen; Google asks for `https://fbnex.com/privacidade.html` and `https://fbnex.com/termos.html`.

## Conventions

- Code, comments and docs in English. Interface: the website in Portuguese (pt-PT); the dashboard in Portuguese by default with English as an option. New dashboard text needs its Portuguese line in `apps/dashboard/src/i18n.js`.
- Commits are authored as `Fbarata03`, the GitHub account (repository-local Git config).
- Every change updates this README.
- No secrets in the repository: `.env*` files, keys and browser profiles are ignored (see `.gitignore`). The Supabase anon key may be committed (it is public and only works within RLS); the `service_role` key never.
- Database changes are new migration files, each new rule with a test.

## Documentation

- [Project architecture](docs/PROJECT_ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Technical decisions](docs/TECHNICAL_DECISIONS.md)
- [Asset audit](docs/ASSET_AUDIT.md)
- [Testing with external users](docs/USER_TESTING.md): who to invite, the Portuguese task sheet, what to measure; testers answer through the `feedback` issue form
- [Production readiness](docs/PRODUCTION_READINESS.md): security review, load test, restore test, failure and onboarding runs, and what is left before public launch
