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

- Move the website to `apps/site/` following TD-03, keeping only used assets
- GitHub Pages workflow (`.github/workflows/site.yml`); deploy only after approval
- Connect the access form to Supabase (table `access_requests`, insert-only RLS)
- Privacy policy and terms pages (GDPR) before collecting emails
- Self-host the fonts; set the canonical URL once the domain is chosen
- Automated checks in CI: link check and a Lighthouse run

## Phase 03: Authentication and dashboard data

- Supabase project (free tier), migrations in `infra/supabase/`
- Sign up, log in, password reset (Supabase Auth)
- Dashboard on Cloudflare Pages: load projects and services from Postgres with RLS into the existing pages
- Shared tokens in `packages/ui` so website and dashboard keep one identity

## Phase 04: GitHub integration and deploy queue

- GitHub App: connect repositories, receive push webhooks (Edge Function)
- `deployments` table as the queue (TD-04); the dashboard shows queued deployments honestly

## Phase 05: FBNEX Cloud Engine

- Builder: clone, detect language or use the Dockerfile, build an image
- Orchestrator: run containers, health checks, traffic switch, rollbacks, logs
- Environment variables, custom domains with HTTPS
- Choose paid compute (VMs or a container platform)

## Later

- Billing by usage (Stripe), teams and permissions, preview deployments per pull request, managed Postgres and Redis
