# Production readiness

Status of FBNEX before it accepts real users, with the evidence behind each line. Checked on 16 Dec 2026 against the live system (fbnex.com, Supabase project `lcvhxiluuyaqangvpddj`, Oracle VM `fbnex-engine`).

## 1. HTTPS on fbnex.com

| Check | Result |
|---|---|
| DNS at Amen: apex A records to GitHub Pages, `www` CNAME to `fbarata03.github.io` | Correct (resolved through Google DNS) |
| Certificate for fbnex.com | Let's Encrypt, valid until 16 Mar 2027 |
| `http://` redirects to `https://` | **Open:** tick "Enforce HTTPS" in the repository's Pages settings |
| Search engines | `robots.txt`, `sitemap.xml`, canonical URLs, Open Graph and JSON-LD published; Google site verification file `google42cefee46bbd347c.html` at the root; the dashboard is `noindex` |

## 2. Security and isolation between customers

| Finding | Fix | Evidence |
|---|---|---|
| Any new account could run code on the shared server | Deploy approval (`profiles.can_deploy`) and a quota of 3 running services per account, enforced in the database for dashboard deploys, rollbacks and push webhooks | 4 RLS tests; live: an unapproved account was refused, then deployed after approval |
| Containers could read the Oracle instance metadata (169.254.169.254) | `DOCKER-USER` drops 169.254.0.0/16 (DNS excepted) and 10.0.0.0/8 | Live: metadata request times out from a container |
| Containers could reach the host's SSH port | Host drops port 22 from Docker bridges | Live: SSH blocked from a container |
| rpcbind listened on all interfaces | Disabled | Live: port 111 closed |
| An account could claim a domain it does not own | TXT ownership record `_fbnex.<domain>`, token set by the database | RLS and engine tests |
| Webhook signature compared byte by byte | WebCrypto `verify` (constant time) | Live: forged signature refused (401) |
| Dashboard had no Content Security Policy | CSP meta on the dashboard pages | Browser tests run with no CSP violations |
| Already in place | RLS on every table (33 tests), secrets only on the server and in Supabase, SSH by key only, unattended security upgrades, containers without privilege escalation and with memory, CPU and process limits | `npm run test:db`, `smoke.mjs` |

**Accepted risk:** all customers share one kernel and one Docker daemon. Hostile code is kept out by approving accounts; strong isolation (gVisor or a VM per customer) is not in place.

## 3. Load and capacity

Static site over HTTPS through Caddy and the engine proxy, measured on the server (`autocannon`, 20 s):

| Connections | Requests/s | p50 | p99 | Errors |
|---|---|---|---|---|
| 50 | about 1,630 | 28 ms | 53 ms | 0 |
| 200 | about 1,560 | 61 ms | 2.3 s | 0 |

The proxy saturates around 1,600 requests/s (well above any expected preview traffic). Memory: 23 GB free; at the 1 GB limit per service about 20 services fit, many more in practice (a static site uses about 4 MB).

## 4. Backups and restore

`services/engine/scripts/restore-check.mjs`, run on the server: a PostgreSQL with 5,000 rows and a Redis key were backed up exactly as the engine does, uploaded to the private Storage bucket, downloaded, and restored into brand-new databases; the PostgreSQL data matched by checksum and the Redis key came back. Daily backups keep 7 days; owners download them from the Databases page.

## 5. Failures and recovery

| Scenario | Result (live) |
|---|---|
| Engine killed during a build | systemd restarted it in seconds; the build was marked failed with its reason; the site kept answering |
| Whole server rebooted | Everything back in about 30 s: engine, Caddy, Docker, the live site, firewall rules |
| A container crashes | Restarted by Docker and answering again (`smoke.mjs`) |
| A deployment fails (build, health check) | The previous deployment keeps serving (engine tests) |
| Disk below 10% | New builds refused with a clear message; running services unaffected; build cache pruned every 6 hours |
| Outage | Uptime workflow every 5 minutes opens an `outage` issue (emailed) and closes it on recovery |

## 6. Onboarding a new user (run live on fbnex.com)

Sign in, empty overview with the route to a first deploy, create a project, add a web service from a public repository, Deploy refused while unapproved, approved, deployed, live over HTTPS, account deleted, its container and route removed.

Found and fixed during the run: the refusal showed a generic "permission" message instead of the reason; Settings showed an old approval status; **deleting an account failed** (activity triggers wrote events for the owner being deleted); a deleted service's address answered 502 instead of 404.

## 7. Documentation and support

The dashboard's Documentation page is a getting-started guide (account and approval, projects, deploying from GitHub and supported stacks, variables and databases, domains, logs, limits, help). Support goes through GitHub Issues until FBNEX has its own email address.

## 8. Before opening to the public

- [x] Tick "Enforce HTTPS" for fbnex.com (GitHub Pages settings; ticked by the owner, the redirect from http may take a while to apply)
- [x] Verify fbnex.com in Google Search Console and submit `https://fbnex.com/sitemap.xml` (done by the owner, 16 Dec 2026)
- [x] Oracle budget `fbnex-1-euro` (whole tenancy, monthly) with an email alert to the owner, created 16 Dec 2026 (cost analysis showed no costs for 1 to 16 Dec 2026). An alert only emails, it never blocks spending; lowering its threshold to 0.01 reports any charge at all
- [ ] An own support and privacy email address; final terms and privacy policy
- [ ] Decide how accounts are approved (who reviews, how fast)
- [ ] Billing and plans (deliberately left for later)
- [ ] Service addresses on `*.apps.fbnex.com` instead of sslip.io (one DNS record)
