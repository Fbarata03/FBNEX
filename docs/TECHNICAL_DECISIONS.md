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

**Migration status (14 Dec 2026):** `apps/site/` now contains a copy of the landing page, legal pages and audited production assets. The GitHub Pages workflow publishes this folder; the repository-root copy remains intentionally preserved until the deployed site is verified.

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

- **Decision:** commits are authored as `Fbarata03`, the GitHub account, set in the repository-local Git config (the machine-wide identity is a placeholder and is not used). The first four commits used the spelling `FBARATA03`.

## TD-08: Dashboard as a static app with reusable string components

- **Context:** the dashboard needs reusable components and client-side navigation, but there is no backend yet and the free hosting is static (Cloudflare Pages).
- **Decision:** plain ES modules: components are functions that return HTML strings (every dynamic value escaped), pages are functions in a route table, and one delegated click handler wires behaviour through `data-action` attributes. Hash routing, so any static host serves every page.
- **Consequences:** no dependencies or build. If the dashboard outgrows this (forms with heavy state, live data), the components map one-to-one onto a framework such as Preact or Svelte; the design tokens in `styles.css` move to `packages/ui`.

## TD-09: Honest empty states instead of demo data

- **Context:** without a backend, a dashboard can either invent data or show empty states.
- **Decision:** show the real empty state of a new workspace, with a visible Preview notice; metrics show 0 or a dash; actions that need a backend open a dialog that says it is not available yet.
- **Consequences:** nothing on screen claims work that did not happen. Pages switch to real data without changing their layout.

## TD-10: The dashboard talks to Supabase directly, guarded by RLS

- **Context:** the dashboard is a static app on a free host; an extra API server would cost money and add a moving part.
- **Decision:** the browser uses supabase-js with the public anon key and the session of the user. Every rule lives in the database: RLS policies per table, column-level grants (users may rename, never set status or ownership), check constraints for input. `src/api.js` is the only module that calls Supabase. supabase-js is loaded from jsDelivr at a pinned version, only in live mode.
- **Consequences:** no server to run. Whatever users must not do themselves (deployments, runtime state) is done with the service role by a trusted service: the future Cloud Engine or an Edge Function.

## TD-11: Runtime state belongs to the Cloud Engine

- **Context:** users configure services, but only the system that runs them knows whether they run.
- **Decision:** `services.status` and the `deployments` table cannot be written by users. New services are always `not_deployed`; the activity feed is written by triggers.
- **Consequences:** the dashboard never shows a deployment or a running service that does not exist. Phase 04 adds the engine as the only writer.

## TD-12: Database security is tested without Docker

- **Context:** RLS mistakes are silent; testing needs Postgres, and Docker is not always available.
- **Decision:** `infra/supabase/tests/rls.test.mjs` runs the migrations on PGlite (Postgres in WebAssembly, free) with a stub of the Supabase `auth` schema and roles, and checks every rule as two users, a visitor and the service role.
- **Consequences:** `npm run test:db` runs anywhere Node 22+ runs, in about 15 seconds. The stub must follow Supabase if its defaults change; the real project should still be checked once after the migration is applied.

## TD-13: Supabase for accounts and the dashboard; Neon kept for customer databases

- **Context:** the owner also has a Neon account. Neon is managed serverless Postgres; Supabase bundles Postgres with Auth and an API the browser can call under RLS.
- **Decision:** keep Supabase for accounts, the dashboard data and the early access list, because the static dashboard needs auth and an RLS-guarded API without running a server. Consider Neon later for the databases FBNEX provisions for its customers (the Databases product of the Cloud Engine), where branching and scale-to-zero fit.
- **Consequences:** one backend to configure now. The schema is plain Postgres apart from `auth.uid()` and the API roles, so moving away from Supabase later means replacing auth and those policies, not the tables.

## TD-14: Publish the dashboard on GitHub Pages until Cloudflare Pages is set up

- **Context:** the target host for the dashboard is Cloudflare Pages (TD-02), which needs an account token; GitHub Pages needs only a repository setting.
- **Decision:** the Pages workflow publishes the website at the root and the dashboard at `/apps/dashboard/`, the same paths as in the repository, so every link works locally and online. The Cloudflare workflow is ready and runs only when its secrets exist.
- **Consequences:** one free address for everything now. Moving the dashboard to Cloudflare later is adding two secrets and updating the Supabase redirect URLs.

## TD-15: GitHub App and signed webhooks

- **Context:** repository access needs installation-level permissions and push events, while personal tokens and OAuth passwords should not be stored for every FBNEX account.
- **Decision:** use a GitHub App. Installation state and selected repositories are stored in Postgres; the App private key and webhook secret live only in Supabase Edge Function secrets. Installation tokens are minted briefly for API calls and are never persisted.
- **Consequences:** users install the App, select repositories and link each repository to an FBNEX project. Signed push webhooks create queued deployments only for selected repositories on their default branch. GitHub App setup and credentials remain external configuration.

## TD-16: The Cloud Engine is one process next to Docker, fed by the deployments table

- **Context:** builds and containers need real compute, which is not free (TD-02). The engine must run on whatever machine is available now (the owner's PC with Docker Desktop) and move to a paid server later without a rewrite.
- **Decision:** `services/engine` is one Node.js process with no dependencies. It talks to Supabase with the service role key over REST, claims work through `claim_next_deployment()` (row locks, so a second engine never takes the same deployment), drives Docker through its CLI, and routes traffic through its own small proxy by host name. Users ask for deployments only through `request_deploy()` and `request_rollback()`; they still cannot write deployments (TD-11). Build and runtime output go to `deployment_logs`, readable only by the owner.
- **Zero downtime:** the new container starts next to the old one and gets traffic only after its health check passes; a failure leaves the previous deployment serving.
- **Consequences:** moving to a VPS is copying the `.env` and running `npm run engine` there with Docker. Public addresses, HTTPS and custom domains need a domain or a tunnel in front of the proxy. The builder and orchestrator folders point to this package until they need to be separate processes.

## TD-17: The engine runs on an Oracle Cloud Always Free VM, published through sslip.io and Caddy

- **Context:** the owner wants everything in the cloud and nothing on their PC, at no cost. Free platforms that run containers do not let a service run its own Docker builds.
- **Decision:** an Oracle Cloud Always Free ARM VM (up to 4 cores and 24 GB) runs Docker, the engine (systemd) and Caddy. Services get `https://<route>.<ip>.sslip.io`: sslip.io maps the name to the server's IP, and Caddy issues certificates on demand, asking the engine first so only live routes get one.
- **Consequences:** €0 and always on. Images are built for ARM (official Node, Python and Go images are multi-architecture). Oracle may reclaim idle free VMs; the engine is stateless apart from Docker, so recreating the VM and running the setup script again restores it (live deployments are redeployed by pushing or pressing Deploy). An own domain replaces sslip.io later by changing `ENGINE_URL_TEMPLATE`.

## TD-18: Databases, variables, metrics and domains are run by the same engine

- **Context:** applications need a database, configuration, a view of their resource use and their own domain. Each could be a separate managed product, but the project runs on one free server.
- **Decision:** the engine provisions PostgreSQL and Redis as containers with named volumes on a private Docker network per project, and passes their URLs to the project's services as managed variables. Owners set their own variables; managed ones can only be written by the service role (RLS). Metrics come from `docker stats` every 30 s and are kept 24 h to stay inside the Supabase free quota. Custom domains are rows the owner creates; the engine activates them only when DNS points at the server, and Caddy asks the engine before issuing a certificate.
- **Consequences:** a complete small platform on one machine. Databases share the server's disk and have no automatic backups yet; moving them to a managed service (Neon, TD-13) later only changes how the URL variable is produced.

## TD-19: Backups in Supabase Storage, uptime from GitHub Actions

- **Context:** the engine is one free server; if it is lost, its disk is lost with it, and nobody notices an outage unless something checks from outside.
- **Decision:** database dumps go to a private Supabase Storage bucket (free 1 GB), readable only by the owner of each database through a storage policy; 7 days are kept. A scheduled GitHub Actions workflow checks the dashboard, a live site, the engine health report and Supabase every 5 minutes and manages one `outage` issue, which GitHub emails to the owner.
- **Consequences:** both cost nothing and live outside the server they watch. Large databases will outgrow the free Storage quota; GitHub pauses scheduled workflows after 60 days without commits, so the check must be re-enabled then.

## TD-20: Launch safety: approval to deploy, quotas, domain proof, container firewall

- **Context:** a security review before accepting real users found that any new account could run code on the shared server, customer containers could read the Oracle instance metadata and reach the host's SSH port, and an account could claim a domain that already pointed at the server without owning it.
- **Decision:** new accounts set up projects freely but deploy only once `profiles.can_deploy` is set by an administrator (accounts that existed before keep access); each account runs at most `service_limit` services at once (default 3), checked in the database for dashboard deploys, rollbacks and push webhooks. Custom domains need a TXT record `_fbnex.<domain> = fbnex-verify=<token>` besides pointing at the server, and owners cannot choose the token. On the server, the `DOCKER-USER` chain drops container traffic to 169.254.0.0/16 (except DNS) and 10.0.0.0/8, the host refuses SSH from container bridges, and rpcbind is off. The webhook signature is checked with WebCrypto `verify` (constant time). The dashboard sends a Content Security Policy.
- **Consequences:** onboarding has a manual approval step (`update profiles set can_deploy = true where id = ...` with the service role). Containers still share one kernel: hostile code remains a risk to accept only from reviewed accounts.

## TD-21: Simpler than Railway and Render: a publish assistant and plain Portuguese

- **Context:** the owner wants FBNEX to be much simpler than Railway and Render, usable by people who cannot configure servers or do not understand technology, in Portuguese and English.
- **Decision:** the first item of the dashboard is "Publicar um site", a three-step assistant: paste a GitHub link (or pick a connected repository); the browser reads the repository through the public GitHub API and describes it with the same rules as the engine (kind of app, what may stop it, whether it needs PostgreSQL or Redis); press Publish, which creates the project, the site and its database, deploys them and shows a progress page until the link appears. Engine errors are rewritten into what to do next. The interface is written in English in code and translated on screen by `src/i18n.js` (a MutationObserver over text and labels), Portuguese by default and English from Settings or the sign-in page; the help guide has its own Portuguese text.
- **Consequences:** every page, dialog and toast is translated without touching each call site; a new English string needs its Portuguese line in `i18n.js`, or it shows in English. The public GitHub API allows 60 unauthenticated requests per hour per visitor, enough for the assistant (3 to 5 requests per check).

## TD-22: Publishing without GitHub, like Netlify Drop

- **Context:** the owner wants people who only have a front end (a folder of HTML, CSS and JavaScript, or a built React site) to put it online without GitHub or any setup.
- **Decision:** the publish assistant also takes the site's files: a folder (chosen or dropped, zipped in the browser with JSZip loaded from jsDelivr only when needed) or a ZIP, up to 50 MB. It is described with the same rules as a repository, uploaded to the private Storage bucket `uploads` under the site's folder (a storage policy allows owners to write only there), and deployed through `request_upload_deploy`, with the usual approval and quota. The engine downloads the ZIP, refuses more than 500 MB unzipped, unpacks it with Python's extractor (which drops absolute and `..` paths), builds from inside a single top folder, and deploys with the same zero-downtime switch. Sites made this way get "Upload a new version".
- **Consequences:** no Git needed for static sites and prebuilt front ends; anything the engine can build from a repository also builds from a ZIP. Uploaded files count against the free Supabase Storage quota (1 GB, shared with backups); old uploads are not pruned yet.

## TD-23: Quotas, pruning and approval by administrators

- **Context:** uploads and backups share the free Supabase Storage quota (1 GB), and approving accounts by SQL does not scale past the first testers.
- **Decision:** the `uploads` bucket refuses files above 50 MB; each account may keep `profiles.storage_limit_mb` (default 100 MB) of uploads, checked when an upload is deployed; the engine prunes every hour, keeping the three newest uploads per site and the one its live deployment runs, and everything of deleted sites. Administrators (`profiles.is_admin`, initially the owner) list accounts and grant or withdraw deploy access through security-definer functions that check the caller; the dashboard shows them an Administration page. Custom domains cannot end in fbnex.com.
- **Consequences:** storage stays within the free tier for about ten active uploaders plus backups; quotas and limits are changed per account with one SQL update until plans exist.

## TD-24: Site names on fbnex.com, like Netlify

- **Context:** the owner wants every site published on FBNEX to end with FBNEX's name, as Netlify sites end in netlify.app, instead of an sslip.io address with an IP in it.
- **Decision:** each web service gets a unique public name (`services.slug`), set by the engine on its first deployment (or when the engine starts, for sites already live): the service name, then name-2, name-3..., never a reserved name such as www, admin, login or status. Its address is `https://<slug>.fbnex.com` once a wildcard DNS record `*.fbnex.com` points at the engine server; until then the same name works on sslip.io. The engine keeps routing the first address too, and container names stay on the first address so deployments keep switching without downtime. Caddy issues each site's certificate on its first visit.
- **Consequences:** short, branded addresses. Customer sites share the registrable domain fbnex.com with the dashboard; the dashboard keeps its session in browser storage, not cookies, so a customer site cannot read it, but a separate domain for customer sites (as Netlify does with netlify.app) is the safer long-term choice. Let's Encrypt allows about 50 new certificates per week for fbnex.com, enough for the preview.
