# Technical decisions

Each decision: context, decision, consequences. New decisions are appended with the next number.

## TD-01: Static site, no framework, for the landing page

- **Context:** the landing page is one page with product illustrations. It must load fast and be hosted free.
- **Decision:** keep plain HTML, CSS and ES modules with no build step for Phase 01.
- **Consequences:** zero dependencies and nothing to build; adding pages means repeating markup. Revisit when docs pages arrive (TD-03).

## TD-02: Free-tier first, split by responsibility

- **Context:** the product must start without cost but grow without a rewrite.
- **Decision:** Website on GitHub Pages, Dashboard on Cloudflare Pages, Auth/DB/API on Supabase Free, Cloud Engine on paid compute later.
- **Consequences:** each part can be replaced alone. Supabase Free pauses inactive projects; acceptable before launch.

## TD-03: Keep the website at the repository root during Phase 01

- **Context:** the monorepo target puts the website in `apps/site/`. Moving it now risks breaking paths and the future Pages deployment while nothing verifies it.
- **Decision:** the live site stays at the root. `apps/site/` is created empty with a README.
- **Migration plan (Phase 02):**
  1. Copy (not move) `index.html`, `favicon.svg`, `share.jpg` and the used assets listed in `docs/ASSET_AUDIT.md` into `apps/site/`.
  2. Serve `apps/site/` locally and capture requests in headless Chrome; the list must match the root (44 requests, all `200`).
  3. Point the GitHub Pages workflow at `apps/site/`.
  4. Only after the deployed site is verified, remove the root copies in a separate commit.

## TD-04: The deploy queue is the seam between product and compute

- **Context:** real deploys need compute that is not free; the dashboard should not wait for it.
- **Decision:** deployments are rows in Postgres. The dashboard requests and reads them; only the Cloud Engine changes their state.
- **Consequences:** no fake deploys are shown as real. Until the engine exists, a deploy stays "queued" and the UI says so.

## TD-05: Security defaults

- **Decision:** no secrets in the repository (`.env*`, keys and certificates are ignored); the Supabase anon key is public by design and only safe with row-level security on every table; service keys live only in server-side environments (Edge Functions, CI secrets).
- **Decision:** headless browser profiles used for design checks (`.taste-skill/`) are ignored: they hold cookies and session data.

## TD-06: Language

- **Decision:** code, identifiers, comments and docs in English; the user interface in Portuguese (pt-PT).

## TD-07: Commit identity

- **Decision:** commits are authored as `FBARATA03`, set in the repository-local Git config (the machine-wide identity is a placeholder and is not used).
