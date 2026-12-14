# FBNEX project architecture

FBNEX is a cloud hosting and deployment SaaS (in the family of Railway, Vercel and Fly.io): connect a GitHub repository and every push becomes a deploy, with databases, private networking, logs, environment variables, health checks, rollbacks and custom domains.

This document describes what exists **today** and the **target** the project grows into.

## 1. Current architecture (Phase 01)

Today FBNEX is one static landing page. There is no backend, no database, no authentication and no build step.

```
Browser ──> index.html (static)
              ├── assets/system.css, layout.css, ui/*.css   design system
              ├── assets/system.js, motion.js, layout.js     behaviour (ES modules, no bundler)
              ├── assets/ui/*/fragment.js                     animated product mock-ups (deploy run, terminal, lists)
              ├── assets/diagrams/*                           network diagrams with real tool icons
              └── Google Fonts (Instrument Sans, DM Mono)
```

| Area | Technology | Notes |
|---|---|---|
| Markup | One HTML file (`index.html`, pt-PT) | Code and comments in English, interface in Portuguese |
| Styles | Plain CSS with custom properties | Tokens in the `:root` block of `index.html` and `assets/system.css` |
| Scripts | Vanilla ES modules, no framework, no bundler | Loaded with `<script type="module">` |
| Fonts | Google Fonts | Instrument Sans + DM Mono |
| Forms | `js/access-form.js` to Supabase `access_requests` | Stores requests once Supabase is configured; `mailto:` fallback before that |
| Hosting | GitHub Pages workflow ready | Website at the root, dashboard at `/apps/dashboard/` (TD-14) |

The product screens on the page (deploy pipeline, deploy list, terminal, settings) are **illustrations in HTML**, not a working product.

## 2. Repository structure

```
FBNEX/
├── index.html            live landing page (served from the root, see TD-03)
├── privacidade.html, termos.html, legal.css   privacy policy and terms
├── js/access-form.js     early access form to Supabase
├── .github/workflows/    CI, GitHub Pages, Cloudflare Pages
├── favicon.svg           logo mark
├── share.jpg             social preview image
├── assets/               design system and kit (see docs/ASSET_AUDIT.md)
├── _old/index-v1.html    first landing version, kept for reference
├── apps/
│   ├── site/             future home of the website (empty, README only)
│   ├── dashboard/        dashboard with Supabase Auth and data (Cloudflare Pages)
│   └── api/              future API, only if Supabase is not enough
├── services/
│   ├── builder/          future Cloud Engine build service
│   └── orchestrator/     future Cloud Engine runtime (containers, health checks)
├── packages/
│   ├── ui/               future shared design tokens and components
│   └── shared/           future shared types and validation
├── infra/supabase/       schema, RLS policies, triggers and tests
└── docs/                 architecture, roadmap, decisions, asset audit
```

## 3. Target architecture

```
                ┌──────────────────────────┐
  visitors ───> │ FBNEX Website            │  GitHub Pages (free)
                │ landing + docs           │
                └────────────┬─────────────┘
                             │ sign up / log in
                ┌────────────▼─────────────┐
  customers ──> │ FBNEX Dashboard          │  Cloudflare Pages (free)
                │ projects, services,      │
                │ deployments, account     │
                └────────────┬─────────────┘
                             │ supabase-js (anon key + RLS)
                ┌────────────▼─────────────┐
                │ Backend & Database       │  Supabase Free
                │ Auth, Postgres, RLS,     │  (+ Edge Functions for
                │ deploy queue, API        │   server-only logic)
                └────────────┬─────────────┘
                             │ reads queued deploys, writes status and logs
                ┌────────────▼─────────────┐
                │ FBNEX Cloud Engine       │  real compute (paid, later)
                │ builder + orchestrator   │
                └──────────────────────────┘
```

The key seam is the **deploy queue in Postgres**: the dashboard only writes "deploy requested" rows and reads their status. The Cloud Engine is the only component that changes the state of a deployment. That lets the dashboard and the database ship on free tiers before any compute exists, and the engine be added later without rewriting either.

## 4. Current limitations

- Accounts, projects and services work once Supabase is configured; deployments, logs, domains and running services need the Cloud Engine.
- `assets/` carries the whole design kit (37 MB, about 0.6 MB used).
- No canonical URL: the domain is not decided.
- Google Fonts sends the IP address of each visitor to Google (self-hosting the fonts fixes it).
- No CI, no automated checks.

## 5. Free-tier hosting strategy

| Part | Service | Free tier fits because |
|---|---|---|
| Website | GitHub Pages | Static files, custom domain, HTTPS |
| Dashboard | Cloudflare Pages | Static app with unlimited requests; Workers if server code is needed |
| Auth, data, API | Supabase Free | Postgres, Auth, RLS and Edge Functions; note: free projects pause after a week without activity |
| Cloud Engine | none on free tiers | Building and running customer containers needs paid compute (VMs or a container platform) |
