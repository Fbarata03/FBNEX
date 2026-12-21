# Roadmap

Phases are done in order. A phase is finished only when its checks pass and the README is updated.

## Phase 01: Repository foundation (done)

- [x] Inspect the repository, keep the landing page and its identity
- [x] `.gitignore` (browser profiles, screenshots, secrets, build output)
- [x] Secret scan (none found)
- [x] Asset audit with runtime evidence (`docs/ASSET_AUDIT.md`)
- [x] Fix the one broken reference (`share.jpg`)
- [x] Monorepo folders with purpose READMEs
- [x] Architecture, decisions and roadmap docs
- [x] First local commit (not pushed)

## Phase 02: Dashboard UI redesign (done)

- [x] Dark navy and electric blue design system, brand mark and type kept from the website
- [x] Sidebar (Overview, Projects, Deployments, Databases, Domains, Logs, Settings), top bar (search, notifications, profile)
- [x] Overview: welcome, metrics, projects empty state, recent activity, Free plan with upgrade entry point
- [x] Every page reachable; actions that need a backend open an explicit placeholder
- [x] Verified in headless Chrome at 1440x900 and 390x844: no console errors, no failed requests, no horizontal scroll

## Phase 02b: Website production-ready

- [x] Connect the access form to Supabase (table `access_requests`, insert-only RLS, 2 tests)
- [x] Privacy policy and terms pages (pt-PT, pre-launch)
- [x] Entrar link from the website to the dashboard
- [x] GitHub Pages workflow (`.github/workflows/pages.yml`) and CI (`ci.yml`)
- [x] Enable GitHub Pages: live at https://fbarata03.github.io/FBNEX/ (14 Dec 2026)
- [x] Move the website copy to `apps/site/` following TD-03, keeping only used assets
- [x] Own domain fbnex.com for the website and dashboard; Supabase Auth URLs and the GitHub App return address moved to it (16 Dec 2026)
- [ ] Self-host the website fonts; set the canonical URL to https://fbnex.com/
- [ ] An own contact email for privacy requests
- [x] Browser tests in CI (`tests/e2e`, 40 steps)
- [ ] A Lighthouse run in CI

## Phase 03: Supabase backend foundation (done)

- [x] Schema in `infra/supabase/migrations/`: profiles, projects, services, deployments, activity
- [x] Row level security on every table; runtime state (service status, deployments) writable only by the service role
- [x] 15 security tests on PGlite (`npm run test:db`), plus a mutation check showing broken policies fail them
- [x] Supabase Auth in the dashboard: sign up, sign in, password reset, new password, sign out, session check
- [x] Real data in the dashboard: projects (create, edit, delete), services (add, remove), overview counts, activity feed, databases, profile name
- [x] Preview mode kept when `config.js` is empty
- [x] Supabase project `fbnex` (Free plan): both migrations applied, Auth Site URL and redirect URLs set to the published dashboard, publishable key in `apps/dashboard/config.js` (14 Dec 2026)
- [ ] Publish the dashboard on Cloudflare Pages (needs approval)

## Phase 03b: Shared identity

- Shared tokens in `packages/ui` so website and dashboard keep one identity

## Phase 04: GitHub integration and deploy queue

- [x] GitHub App database schema and RLS
- [x] Edge Functions for installation, callback, repository sync, repository selection and signed webhooks
- [x] Dashboard GitHub connection and repository selection UI
- [x] Create and configure the real GitHub App (`fbnex`, id 6220633) and Supabase secrets (14 Dec 2026)
- [x] Deploy and verify the Edge Functions: GitHub migrations applied, 5 functions live, unauthenticated calls and unsigned webhooks refused, visitors refused on the 4 GitHub tables (14 Dec 2026)
- [x] Signed push webhooks from GitHub received and verified on the live project (14 Dec 2026)
- [x] Push webhook creates queued deployments: push `b2a4fa3` to Fbarata03/FBNEX queued a deployment for the `website` service (14 Dec 2026)
- `deployments` table remains the queue (TD-04)

## Phase 05: FBNEX Cloud Engine

- [x] Deployment queue functions: `claim_next_deployment` (engine), `request_deploy` and `request_rollback` (users), `deployment_logs` with RLS; 4 security tests
- [x] Builder: download the commit, use the Dockerfile or detect Node, Python, Go or a static site, build an image (`services/engine`)
- [x] Orchestrator: run containers with limits, health checks, traffic switch through the engine proxy, automatic rollback on failure, image pruning, restart recovery
- [x] Logs: build and runtime output per deployment on the dashboard Logs page; Deploy and Roll back buttons in the dashboard
- [x] 15 engine tests (detection, deploy flow with fakes, proxy) in CI
- [x] Apply the migration to the live project (14 Dec 2026)
- [x] Cloud server setup: `infra/engine-server` (Docker, Node.js, Caddy with on-demand HTTPS on sslip.io, systemd, firewall)
- [x] Oracle Cloud Always Free VM `fbnex-engine` (Madrid, ARM, 4 cores, 24 GB, 100 GB disk) running the engine; the FBNEX website deployed from GitHub and live with HTTPS at https://website.fbnex.com (16 Dec 2026)
- [x] Environment variables per service (owners), with managed database URLs (engine only); applied on the next deployment
- [x] Managed PostgreSQL 16 and Redis 7: one container and persistent volume per database, private network per project, `DATABASE_URL` / `REDIS_URL` injected into the project's services
- [x] Monitoring: CPU, memory and restarts of every container every 30 s (kept 24 h), shown per service; build and runtime logs
- [x] Custom domains: owners add a domain to a web service, the engine verifies its DNS every minute, routes it and Caddy issues the certificate
- [x] Cleanup: containers and volumes of deleted services are removed
- [ ] An own domain for the default service addresses (sslip.io today)
- [x] Real-Docker check on the ARM server (`services/engine/scripts/smoke.mjs`): Node, Python, Go, static build and Dockerfile apps built and answering; crash restart; hardening; PostgreSQL and Redis reachable only inside their project network; cleanup (16 Dec 2026, 10/10)
- [x] Container hardening: memory (no extra swap), CPU and 256-process caps, no privilege escalation, dropped raw-socket and device capabilities, log files capped at 30 MB
- [x] Daily database backups to the private Supabase Storage bucket `backups`, kept 7 days, downloadable by the owner from the Databases page
- [x] Uptime check every 5 minutes (GitHub Actions): dashboard, website, engine health, Supabase; opens and closes an `outage` issue
- [x] Disk maintenance every 6 hours (old build cache, unused images); the health report fails below 10% free disk
- [x] Security review before real users (16 Dec 2026): deploy approval and per-account quota, domain TXT ownership proof, container firewall (no metadata, private network or host SSH), rpcbind off, constant-time webhook signature, dashboard Content Security Policy (TD-20)
- [x] Readiness runs on the live system (16 Dec 2026): load test, real backup restore, engine kill during a build, full server reboot, onboarding a new account end to end; four bugs found and fixed (see docs/PRODUCTION_READINESS.md)
- [x] Getting-started guide on the dashboard Documentation page; search engine files and metadata on fbnex.com
- [x] Simpler than Railway and Render (16 Dec 2026): "Publicar um site" assistant in three steps with repository detection and database suggestion, progress page, plain-language errors, dashboard in Portuguese by default and English optional (TD-21)
- [x] Publishing without GitHub, like Netlify Drop (16 Dec 2026): drop a folder or a ZIP in the assistant, it is described, uploaded to private storage and deployed; "Upload a new version" on such sites (TD-22)
- [x] Old uploads pruned hourly (3 newest per site plus the live one); 100 MB of uploads per account, 50 MB per upload (16 Dec 2026)
- [x] Account approval on a dashboard Administration page for administrators; language button (PT/EN) in the top bar of every page; fbnex.com names cannot be claimed as custom domains
- [x] Guide and feedback form for tests with external users (docs/USER_TESTING.md)
- [x] Site names like Netlify: unique public name per site, `https://<name>.fbnex.com` (TD-24)
- [x] Wildcard DNS `*.fbnex.com` at Amen and the engine on `https://{route}.fbnex.com`; sites already live moved on their own (16 Dec 2026)
- [x] Ready-to-use pass (16 Dec 2026): no beta label; the overview leads with publishing (drop zone and GitHub link) and lists the sites with their addresses and states; the website invites people to create a free account and publish instead of an early access list
- [ ] Run the external user tests; support email address
- [ ] Cron jobs; restoring a backup from the dashboard (manual for now)
- [ ] Stronger isolation for untrusted customers (gVisor or one VM per customer) and per-service disk quotas
- [ ] More than one engine server
- [ ] **Before the first yearly renewal (no earlier than December 2027):** an email from the engine through Resend 30 days before a Site yearly plan renews, with the date, the amount (36 €) and how to cancel. Stripe's own renewal reminder is off because it would reach monthly customers every month; check the rules on reminders before automatic renewal in the customer's country.
- [ ] When customers ask for it: paste a whole `.env` into Variables; import a database dump; a "2 days left" trial email.

## Later

- Billing by usage (Stripe), teams and permissions, preview deployments per pull request, managed Postgres and Redis
