# services/engine: FBNEX Cloud Engine

Builds and runs FBNEX services in containers. One Node.js process (no dependencies) that works with the Docker on the machine it runs on.

## What it does

1. **Queue.** Every few seconds it claims the next queued deployment (`claim_next_deployment()`, service role only). Older queued deployments of the same service are cancelled, so a burst of pushes builds once.
2. **Source.** Uploaded sites: it downloads the ZIP from the private `uploads` bucket, refuses more than 500 MB unzipped and unpacks it safely (TD-22). Otherwise it resolves the commit (the push commit, or the latest commit of the default branch for a manual deploy) and downloads that commit from GitHub as a tarball. Public repositories need nothing; private ones need the GitHub App credentials.
3. **Build.** It uses the repository's `Dockerfile`, or writes one for a detected stack:

   | Found at the root | Image |
   |---|---|
   | `Dockerfile` | Built as is |
   | `package.json` with `start` | Node 22: install (npm, pnpm or yarn by lockfile), `build` if present, `start` |
   | `package.json` with only `build` | Node 22: build, then serve `dist`, `build`, `out` or `public` as static files |
   | `requirements.txt` or `pyproject.toml` | Python 3.12: the `web:` line of the `Procfile`, else `main.py`, `app.py` or `server.py` |
   | `go.mod` | Go 1.23, compiled into a small Alpine image |
   | `index.html` (and no app `package.json`) | Static site served by nginx (a folder address without the final `/` redirects to it, as on any static host) |

4. **Run.** It starts the new container next to the current one, with `PORT=8080`, a memory and CPU limit, and `--restart unless-stopped`. The app must listen on `0.0.0.0:$PORT`.
5. **Health check.** A web service must answer HTTP (any status below 500) within 90 s; a worker must still be running after 10 s.
6. **Traffic switch.** Only then does the built-in proxy route the service's address to the new container. The previous deployment becomes `superseded` and its container is removed. If anything fails, the new container is removed and **the previous deployment keeps serving** (automatic rollback).
7. **Logs.** Build output and the running container's output are stored in `deployment_logs` and shown on the dashboard Logs page.
8. **Variables.** A service runs with its own variables (dashboard, Variables) plus the connection URLs of the databases in its project, passed through an env file so values never show in the process list. An external PostgreSQL connection takes precedence over a managed PostgreSQL URL for `DATABASE_URL`.
9. **Managed databases.** PostgreSQL 16 and Redis 7 run in one container each with a persistent volume, on the private Docker network of the project (`fbnex-net-<project>`), reachable by service name. Their URL is stored as a managed variable (`DATABASE_URL`, `REDIS_URL`); a redeploy keeps the password and the data. They are never published.
10. **Monitoring.** Every 30 s the engine stores CPU, memory and restart counts of each container (`service_metrics`, kept 24 h).
11. **Custom domains.** Every minute the engine resolves each domain; when it points at `ENGINE_PUBLIC_IP` it becomes active, the proxy routes it and Caddy issues its certificate on the first visit.
12. **Cleanup.** Containers and volumes of services deleted in the dashboard are removed; every 6 hours old build cache and unused images are pruned.
13. **Backups.** Once a day each running database is dumped (`pg_dump`, or the Redis RDB file), gzipped and uploaded to the private Supabase Storage bucket `backups`; 7 days are kept (`ENGINE_BACKUP_DAYS`). Owners download them from the Databases page. To restore PostgreSQL: `gunzip -c backup.sql.gz | docker exec -i fbnex-db-<route> psql -U fbnex -d app` on the server.
14. **Health.** `https://fbnex-status.<ip>.sslip.io` returns JSON: Docker up, the queue loop ran in the last 2 minutes, at least 10% disk free (HTTP 503 otherwise). The Uptime workflow checks it every 5 minutes.
15. **Hardening.** Every container gets memory (without extra swap), CPU and a 256-process limit, `no-new-privileges`, no raw sockets, device nodes, chroot, audit writes or file capabilities, and logs capped at 3 x 10 MB.
16. **Restart-safe.** On start it marks interrupted deployments as failed and routes traffic to the live containers again.

Rollback by hand: on the dashboard Deployments page, **Roll back** on a replaced deployment queues a new deployment of that commit.

## Addresses

Each web service gets one address from `ENGINE_URL_TEMPLATE`, where `{route}` is the site's unique public name (`services.slug`, TD-24). On the cloud server that is `https://{route}.fbnex.com` (a wildcard DNS record `*.fbnex.com` points at it); with no domain, `https://{route}.<ip with dashes>.sslip.io` works too; on a development machine the default is `http://{route}.localhost:8088` (browsers resolve `*.localhost` to that machine).

## External PostgreSQL connections

In the dashboard, open **Databases**, add a connection to a project, provide a display name and a standard `postgres://` or `postgresql://` URL, then test and save it. Each project can have one external connection because applications receive it through the single `DATABASE_URL` variable. The connection is AES-GCM encrypted in Supabase; the dashboard only receives its name and test status. The engine retrieves the URL server-side when deploying and supplies it to the application as `DATABASE_URL`. Disconnecting removes the saved connection, but already-running containers retain their current environment until redeployed.

The connection test requires a publicly resolvable host and verified TLS, and rejects private, loopback, link-local and reserved addresses. At deploy time the hostname is checked again. The engine host's Docker firewall blocks private IPv4/IPv6 ranges, prevents containers from reaching host services, and preserves traffic between containers on the same project bridge. Rerun `infra/engine-server/setup.sh` on an existing engine host to install these rules. External databases do not count against FBNEX's managed database quota; the FBNEX hosting, deployment and management plan still applies.

For a Supabase project, apply the migration, set a persistent 32-byte encryption key, and deploy both Edge Functions:

```bash
supabase db push --workdir infra --project-ref <project-ref>
supabase secrets set --workdir infra --yes --project-ref <project-ref> EXTERNAL_DATABASE_ENCRYPTION_KEY="$(openssl rand -base64 32)"
supabase functions deploy --no-verify-jwt --use-api external-databases --workdir infra --project-ref <project-ref>
supabase functions deploy --no-verify-jwt --use-api external-database-runtime --workdir infra --project-ref <project-ref>
```

The runtime function disables gateway JWT verification because it authenticates the engine's service-role bearer key itself, including `sb_secret_...` keys, by checking its access to the service-only connection table. Keep the encryption key stable: changing it without first re-encrypting saved connections makes them unreadable. Apply the migration, set the secret and deploy both functions before updating/restarting the engine; then publish the dashboard with the matching UI and translations.

## Run it in the cloud

On a fresh Ubuntu server (for example an Oracle Cloud Always Free ARM VM), as a user with sudo:

```bash
curl -fsSL https://raw.githubusercontent.com/Fbarata03/FBNEX/main/infra/engine-server/setup.sh | sudo bash
```

[`infra/engine-server/setup.sh`](../../infra/engine-server/setup.sh) installs Docker, Node.js 22 and Caddy, clones the repository to `/opt/fbnex`, opens ports 80 and 443, and runs the engine as the `fbnex-engine` systemd service (restarted on failure and on boot). Put the service role key in `/etc/fbnex/engine.env` (readable only by root and the engine) and restart the service. Services are then published at `https://<service>-<project>.<server ip with dashes>.sslip.io`: sslip.io resolves those names to the server without buying a domain, and Caddy issues a certificate on the first visit, only for addresses the engine confirms are live. Running the script again updates the code (pulled as the `fbnex` user, who owns `/opt/fbnex`). On a fresh VM it first waits for cloud-init and unattended upgrades to release apt. The secret key is the Supabase `sb_secret_...` key (`supabase projects api-keys --reveal`); pipe it into `/etc/fbnex/engine.env` over SSH rather than pasting it anywhere.

## Run it on any machine

Needs Node.js 22+ and Docker (Docker Desktop on Windows or macOS).

```bash
cp services/engine/.env.example services/engine/.env   # then fill in the service role key
npm run engine
```

`services/engine/.env` is ignored by Git. The service role key bypasses row level security: keep it on the engine machine only, never in the repository or the dashboard.

## Tests

On the engine server, with real Docker (builds every app in `examples/`, crashes one, provisions both databases, removes everything):

```bash
sudo node services/engine/scripts/smoke.mjs
```

Backups end to end (PostgreSQL and Redis dumped, uploaded to Storage, downloaded and restored into new databases):

```bash
sudo bash -c 'set -a; . /etc/fbnex/engine.env; set +a; node services/engine/scripts/restore-check.mjs'
```

To restore Redis by hand: stop its container, copy `dump.rdb` into its volume, then start it with `--appendonly no` once (with append-only on, Redis would load its empty AOF instead) and turn append-only back on with `CONFIG SET appendonly yes`.

Without Docker:

```bash
npm run test:engine
```

Build detection, log cleaning and the whole deployment flow (build, health check, traffic switch, failure keeps the previous deployment) run with Docker, GitHub and Supabase replaced by in-memory fakes and a real HTTP server as the container.

## Limits now

- One engine, one machine; deployments are built one at a time.
- One external PostgreSQL connection per project; MySQL and other external database engines are not supported yet.
