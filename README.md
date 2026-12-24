# FBNEX

[![CI](https://github.com/Fbarata03/FBNEX/actions/workflows/ci.yml/badge.svg)](https://github.com/Fbarata03/FBNEX/actions/workflows/ci.yml)

Cloud hosting and deployment for websites and apps, for customers worldwide: drop a folder or connect GitHub, and the site goes live with HTTPS at `name.fbnex.com` or your own domain. Fixed prices in euros, from 4 € a month.

**Founder:** Feliciano Barata. **Status:** live since December 2026, with paid plans (Stripe).

- **Website:** https://fbnex.com (English: https://fbnex.com/en/; features, pricing, docs, about and comparisons with Vercel, Netlify and Railway; the site does not link this repository)
- **Dashboard:** https://fbnex.com/apps/dashboard/

## What it does

- Publish from a folder, a ZIP or a GitHub repository; a dropped static folder goes live at once under its name, and every push deploys a new version without downtime. The Deployments page lists each site once with its newest version; earlier versions fold under it, where Roll back lives. A push publishes every site of the owner built from that repository, in any project (a site and its API often share one), and never restarts a database. Each project page flags what needs the customer: variables changed after the last publish, newer code on GitHub than the version online, and automatic updates that are off (turned on in one click when the GitHub App sees the repository). The Logs page explains known errors in plain words with the fix: Express behind the proxy without trust proxy, a database looked for on localhost, a wrong database password or missing SSL, MongoDB Atlas network access, a Stripe webhook secret that does not match, CORS, listening on localhost, out of memory and missing packages.
- Node.js, Python, Go, PHP (Laravel), Ruby (Rails, Sinatra), Java (Maven, Gradle), Rust, Deno, .NET, static sites (including a Next.js static export, served from out/; a single-page app opens on any address such as /login) or any Dockerfile, also when the app sits in one folder of the repository (found on its own, or chosen in "Folder of the app" or by pasting the GitHub link of that folder, like Render's Root Directory, so a repository with a frontend and a backend publishes each as its own site; a lock file that no longer matches package.json falls back to a normal install instead of failing the build, like Vercel and Netlify; a custom domain reaches its site only once its DNS check passes, and a stranger's name pointed at the server never reaches a site nor gets a certificate); managed PostgreSQL and Redis with daily backups, or your own database (Neon, Supabase, PlanetScale, MongoDB, Redis, Turso, Firebase) connected from the Databases page or while publishing.
- Variables set one by one or by pasting a whole `.env` (the public ones a front end reads while it is built, such as `VITE_API_URL` or `NEXT_PUBLIC_API_URL`, also reach the build, like on Vercel and Netlify; secrets never do); own domains with automatic HTTPS (the Domains page shows the exact records for each one: an A record to the server for the domain itself, a CNAME for www or api, and the TXT that proves ownership; checked against public DNS resolvers, so a stale cache never switches a working domain off), a fixed outbound IP add-on, logs, usage and a read-only activity history of the last 90 days.
- Plans in euros (Site 4 € or 36 € a year, Starter 9 €, Pro 19 €, Business 39 €) paid through Stripe; Site and Starter start with 7 free days; the Plans page says when the plan renews.
- No manual approval: every account publishes with a plan; an administrator can block one that breaks the rules. Administrators run their own projects free, with 4 GB of the server kept for them, and see revenue, customers per plan and sites that are down on the Administration page.
- Help page (the one way customers contact FBNEX, linked from every email) with an automatic first answer from an open-source assistant; in English and Portuguese, following the visitor's browser language.
- **AI assistants (MCP):** customers connect Claude (claude.ai, the app or Claude Code) or ChatGPT to `https://mcp.fbnex.com` (served by Caddy on the FBNEX server in front of the Supabase Edge Function `mcp`, whose own address keeps working; shown with the steps in Settings and on the public Features page and home) and manage their sites by conversation: list sites, publish a GitHub repository (also one folder), publish again, read logs, set variables and connect domains with the exact DNS records. They sign in with their FBNEX account through the Supabase OAuth 2.1 server and press Allow on `apps/dashboard/oauth.html`; the tools run with the customer's own token under row level security, and the database refuses deletes and administrator powers to any connected app (`client_id` claim). Settings lists connected apps and disconnects them. On ChatGPT Plus and Pro, custom connectors can only read.
- Emails to customers when a site goes live or a publish fails (Resend, from avisos@fbnex.com); payment emails and receipts from Stripe.

## Folder map

- **Browser:** `apps/site` (fbnex.com, graphite with a dim orange glow), `apps/dashboard` (dashboard and sign-in, where the form and an orange panel swap sides; all text in Portuguese; passwords need 8 characters with letters and numbers).
- **Server:** `services/engine` (Cloud Engine on Oracle), `infra/supabase` (database, migrations, functions), `infra/engine-server` (server setup).
- **Around them:** `tools/site-pages.mjs` (builds the public pages in Portuguese and English, the sitemap and `llms.txt`: run `npm run site:pages`), `tests`, `docs`, `.github`, and `examples/database-test` (a small app to check a database from Neon, Supabase or FBNEX).

## Run the tests

```bash
npm install
npm test
```

GitHub Actions runs the same checks on every push (security tests, engine tests, public pages, translations, syntax and type checks, browser tests, which wait up to 60 s for Chrome on a busy CI machine and show its own messages if it does not start), on the current Node 24 actions.

## More

Security audit (18 Dec 2026) and full technical notes, decisions and history: [docs/DETAILS.md](docs/DETAILS.md), [docs/ROADMAP.md](docs/ROADMAP.md).
