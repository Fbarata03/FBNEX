# services/engine: FBNEX Cloud Engine

Builds and runs FBNEX services in containers. One Node.js process (no dependencies) that works with the Docker on the machine it runs on.

## What it does

1. **Queue.** Every few seconds it claims the next queued deployment (`claim_next_deployment()`, service role only). Older queued deployments of the same service are cancelled, so a burst of pushes builds once.
2. **Source.** It resolves the commit (the push commit, or the latest commit of the default branch for a manual deploy) and downloads that commit from GitHub as a tarball. Public repositories need nothing; private ones need the GitHub App credentials.
3. **Build.** It uses the repository's `Dockerfile`, or writes one for a detected stack:

   | Found at the root | Image |
   |---|---|
   | `Dockerfile` | Built as is |
   | `package.json` with `start` | Node 22: install (npm, pnpm or yarn by lockfile), `build` if present, `start` |
   | `package.json` with only `build` | Node 22: build, then serve `dist`, `build`, `out` or `public` as static files |
   | `requirements.txt` or `pyproject.toml` | Python 3.12: the `web:` line of the `Procfile`, else `main.py`, `app.py` or `server.py` |
   | `go.mod` | Go 1.23, compiled into a small Alpine image |
   | `index.html` (and no app `package.json`) | Static site |

4. **Run.** It starts the new container next to the current one, with `PORT=8080`, a memory and CPU limit, and `--restart unless-stopped`. The app must listen on `0.0.0.0:$PORT`.
5. **Health check.** A web service must answer HTTP (any status below 500) within 90 s; a worker must still be running after 10 s.
6. **Traffic switch.** Only then does the built-in proxy route the service's address to the new container. The previous deployment becomes `superseded` and its container is removed. If anything fails, the new container is removed and **the previous deployment keeps serving** (automatic rollback).
7. **Logs.** Build output and the running container's output are stored in `deployment_logs` and shown on the dashboard Logs page.
8. **Restart-safe.** On start it marks interrupted deployments as failed and routes traffic to the live containers again.

Rollback by hand: on the dashboard Deployments page, **Roll back** on a replaced deployment queues a new deployment of that commit.

## Addresses

Each web service gets `http://<service>-<project id, 8 chars>.localhost:8088` (browsers resolve `*.localhost` to this machine). To publish services on the internet, put a domain or a Cloudflare Tunnel in front of the proxy and set `ENGINE_URL_TEMPLATE`, for example `https://{route}.apps.example.com`.

## Run it

Needs Node.js 22+ and Docker (Docker Desktop on Windows or macOS).

```bash
cp services/engine/.env.example services/engine/.env   # then fill in the service role key
npm run engine
```

`services/engine/.env` is ignored by Git. The service role key bypasses row level security: keep it on the engine machine only, never in the repository or the dashboard.

## Tests

```bash
npm run test:engine
```

Build detection, log cleaning and the whole deployment flow (build, health check, traffic switch, failure keeps the previous deployment) run with Docker, GitHub and Supabase replaced by in-memory fakes and a real HTTP server as the container.

## Limits now

- One engine, one machine; deployments are built one at a time.
- No environment variables per service yet, no custom domains or HTTPS (both need the public entry point above).
- Databases (PostgreSQL, Redis) are not provisioned yet.
