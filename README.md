# FBNEX

Cloud hosting and deployment SaaS: connect a GitHub repository and every push becomes a deploy, with databases, private networking, logs, environment variables, health checks, rollbacks and custom domains.

> **Status: Phase 03 done (Supabase backend foundation).** The dashboard has accounts (Supabase Auth) and stores projects and services in Postgres protected by row level security, with 15 security tests. Without Supabase keys it runs in preview mode. Nothing is deployed yet and no customer code runs: that needs the FBNEX Cloud Engine. See [docs/ROADMAP.md](docs/ROADMAP.md).

## What is here

| Path | What it is | State |
|---|---|---|
| `index.html` | Landing page (pt-PT) | Live, static |
| `assets/` | Design system and kit used by the page | 42 files used, the rest is kit (see [asset audit](docs/ASSET_AUDIT.md)) |
| `favicon.svg`, `share.jpg` | Logo mark and social preview image | Live |
| `.gitignore`, `.gitattributes` | Ignored paths (browser profiles, screenshots, secrets) and LF line endings | Current |
| `_old/index-v1.html` | First version of the landing page | Kept for reference |
| `apps/site/` | Future home of the website | Empty (README), see TD-03 |
| `apps/dashboard/` | Dashboard: sign in, projects, services, deployments, databases, domains, logs, settings (English) | Connected to Supabase when `config.js` has the keys; preview mode otherwise ([README](apps/dashboard/README.md)) |
| `apps/api/` | Future API, only if Supabase is not enough | Not started |
| `services/builder/`, `services/orchestrator/` | Future FBNEX Cloud Engine | Not started |
| `packages/ui/`, `packages/shared/` | Future shared tokens, components and types | Not started |
| `infra/supabase/` | Database schema, RLS policies, triggers and their tests | Ready to apply ([README](infra/README.md)) |
| `package.json` | Dev tooling only: `npm run test:db` (PGlite, free) | Current |
| `docs/` | Architecture, roadmap, decisions, asset audit | Current |

## Run locally

No build. Serve the repository root over HTTP (both apps use ES modules, so opening the files directly does not work):

```bash
python -m http.server 8080
```

- Website: http://localhost:8080/
- Dashboard: http://localhost:8080/apps/dashboard/ (preview mode until `apps/dashboard/config.js` has the Supabase keys)

Connect Supabase (free plan): follow [infra/README.md](infra/README.md), then create an account at http://localhost:8080/apps/dashboard/auth.html.

## Tests

```bash
npm install
npm run test:db   # row level security tests for the Supabase schema
```

## Architecture (target, free tier first)

| Part | Hosting |
|---|---|
| Website: landing and docs | GitHub Pages |
| Dashboard: projects, services, deployments, account | Cloudflare Pages |
| Backend and database: auth, data, API | Supabase Free |
| FBNEX Cloud Engine: builds, containers, servers | Paid compute, later |

Details: [docs/PROJECT_ARCHITECTURE.md](docs/PROJECT_ARCHITECTURE.md) and [docs/TECHNICAL_DECISIONS.md](docs/TECHNICAL_DECISIONS.md).

## Known limitations

- The access form is not connected: it uses a `mailto:` stand-in, so sign-ups are not stored.
- No privacy policy or terms yet (needed before collecting emails).
- No canonical URL until the domain is chosen.
- The dashboard needs a Supabase project: add its URL and anon key to `apps/dashboard/config.js` (see [infra/README.md](infra/README.md)).
- Services are stored as configuration only; deployments, logs, domains and running services need the FBNEX Cloud Engine.
- Nothing is deployed yet.

## Conventions

- Code, comments and docs in English. Interface: the website in Portuguese (pt-PT), the dashboard in English for now.
- Commits are authored as `FBARATA03` (repository-local Git config).
- Every change updates this README.
- No secrets in the repository: `.env*` files, keys and browser profiles are ignored (see `.gitignore`). The Supabase anon key may be committed (it is public and only works within RLS); the `service_role` key never.
- Database changes are new migration files, each new rule with a test.

## Documentation

- [Project architecture](docs/PROJECT_ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Technical decisions](docs/TECHNICAL_DECISIONS.md)
- [Asset audit](docs/ASSET_AUDIT.md)
