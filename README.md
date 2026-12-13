# FBNEX

Cloud hosting and deployment SaaS: connect a GitHub repository and every push becomes a deploy, with databases, private networking, logs, environment variables, health checks, rollbacks and custom domains.

> **Status: Phase 01 done (repository foundation).** Today the repository holds the landing page only. The product (dashboard, API, deploys) is not built yet; the screens on the landing page are illustrations. See [docs/ROADMAP.md](docs/ROADMAP.md).

## What is here

| Path | What it is | State |
|---|---|---|
| `index.html` | Landing page (pt-PT) | Live, static |
| `assets/` | Design system and kit used by the page | 42 files used, the rest is kit (see [asset audit](docs/ASSET_AUDIT.md)) |
| `favicon.svg`, `share.jpg` | Logo mark and social preview image | Live |
| `.gitignore`, `.gitattributes` | Ignored paths (browser profiles, screenshots, secrets) and LF line endings | Current |
| `_old/index-v1.html` | First version of the landing page | Kept for reference |
| `apps/site/` | Future home of the website | Empty (README), see TD-03 |
| `apps/dashboard/` | Future dashboard (Cloudflare Pages) | Not started |
| `apps/api/` | Future API, only if Supabase is not enough | Not started |
| `services/builder/`, `services/orchestrator/` | Future FBNEX Cloud Engine | Not started |
| `packages/ui/`, `packages/shared/` | Future shared tokens, components and types | Not started |
| `infra/` | Future infrastructure as code | Not started |
| `docs/` | Architecture, roadmap, decisions, asset audit | Current |

## Run the website locally

No install and no build. Serve the folder over HTTP (the page uses ES modules, so opening the file directly does not work):

```bash
python -m http.server 8080
# then open http://localhost:8080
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
- Nothing is deployed yet.

## Conventions

- Code, comments and docs in English; the interface in Portuguese (pt-PT).
- Commits are authored as `FBARATA03` (repository-local Git config).
- Every change updates this README.
- No secrets in the repository: `.env*` files, keys and browser profiles are ignored (see `.gitignore`).

## Documentation

- [Project architecture](docs/PROJECT_ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Technical decisions](docs/TECHNICAL_DECISIONS.md)
- [Asset audit](docs/ASSET_AUDIT.md)
