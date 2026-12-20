# infra

Infrastructure for FBNEX. Today: the Supabase schema (database, row level security, triggers) and its tests. Later: GitHub Pages and Cloudflare Pages configuration, and the compute that runs the Cloud Engine.

```
infra/
└── supabase/
    ├── migrations/20261213120000_foundation.sql        tables, triggers, RLS policies
    ├── migrations/20261214100000_access_requests.sql   early access requests from the website
    └── tests/rls.test.mjs                         security tests (npm run test:db)
```

## What the schema holds

| Table | Holds | Who can write |
|---|---|---|
| `profiles` | Display name of each user (one row per Supabase Auth user, created by a trigger) | The user, own row, `display_name` only |
| `projects` | A user's projects: name, description | The owner |
| `services` | Configuration of each service: name, kind (web, worker, cron, postgres, redis), GitHub repository | The project owner: name and repository; `status` never |
| `deployments` | Builds and releases of a service | Only the Cloud Engine (service role); users read |
| `activity` | Feed of real changes, written by triggers | Nobody through the API; users read their own |
| `access_requests` | Early access requests from the website form: email and what they want to host | Anyone may insert; nobody reads through the API (read them in the Supabase Table Editor) |
| `external_database_connections` | Per-project PostgreSQL connection metadata and AES-GCM ciphertext | Service role only; users manage connections through the authenticated Edge Function |

Security rules, all tested in `tests/rls.test.mjs`:

- Visitors who are not signed in read nothing.
- Each user sees and changes only their own rows; ownership cannot be transferred.
- A service is always created as `not_deployed`, and users cannot change its status: only the Cloud Engine reports runtime state.
- Users cannot create deployments or activity events, so the dashboard can never show work that did not happen.
- The database validates names, kinds, repository format and lengths.
- External database credentials are never directly readable through the browser API and are bound to their project owner.

## Set up Supabase (free plan)

1. Create a project at https://supabase.com (Free plan). Pick the region closest to your users.
2. **Database:** open SQL Editor and run each file of `supabase/migrations/` once, in filename order.
3. **Auth settings** (Authentication > URL Configuration):
   - Site URL: `https://fbnex.com/apps/dashboard/` (the published dashboard).
   - Redirect URLs: `https://fbnex.com/apps/dashboard/**`, `http://fbnex.com/apps/dashboard/**`, `https://www.fbnex.com/apps/dashboard/**`, the old `https://fbarata03.github.io/FBNEX/apps/dashboard/**` and, for local testing, `http://localhost:8080/apps/dashboard/**`.
   - Email confirmation is on by default; keep it on.
4. **Keys:** Project Settings > API. Copy the **Project URL** and the **publishable** key (`sb_publishable_...`; on older projects the **anon public** key) into `apps/dashboard/config.js`. The website form reads the same file.
   - The anon key is public by design; RLS protects the data.
   - Never put the `service_role` key in the dashboard or the repository. It is for the Cloud Engine only, stored as a server secret.

With the Supabase CLI instead of the SQL Editor: `supabase link --workdir infra` then `supabase db push --workdir infra`.

## External PostgreSQL connections

The dashboard's **Databases** page stores one external PostgreSQL connection per project. Credentials are AES-GCM encrypted with a 32-byte key; the browser receives metadata only. The connection tester requires a publicly resolvable host and verified TLS, rejects private/reserved IP addresses, and is rate limited. The Engine rechecks DNS during deploy and supplies the URL to application containers as `DATABASE_URL`; an external URL takes precedence over managed PostgreSQL. It does not consume managed database quota or use FBNEX's managed backups.

After linking the Supabase project, apply the migration, set the encryption secret, and deploy both functions:

```bash
supabase db push --workdir infra
supabase secrets set --workdir infra --yes EXTERNAL_DATABASE_ENCRYPTION_KEY="$(openssl rand -base64 32)"
supabase functions deploy --no-verify-jwt --use-api external-databases --workdir infra
supabase functions deploy --no-verify-jwt --use-api external-database-runtime --workdir infra
```

Keep `EXTERNAL_DATABASE_ENCRYPTION_KEY` stable; saved connections cannot be decrypted after an unplanned key rotation. `external-databases` verifies the user's Supabase session itself. The runtime function disables gateway JWT checks so it can authenticate the Engine's service-role key, including `sb_secret_...` keys, against the service-only connection table.

## GitHub App integration

The GitHub integration uses a GitHub App, not an OAuth password or personal access token.

**Quickest way (one click):** log in once with `npx supabase login` in your own terminal, then run

```bash
node infra/scripts/create-github-app.mjs
```

A local page opens and sends GitHub a manifest with every setting below; click **Create GitHub App** on GitHub. The script receives the App id, slug, private key and webhook secret from GitHub and stores them directly as Supabase secrets through a temporary file it deletes at once; nothing secret is printed or written into the repository. Set `GITHUB_APP_NAME` to choose another name if "FBNEX Deploy" is taken.

**By hand:** create the app under **GitHub Settings > Developer settings > GitHub Apps** with:

| Setting | Value |
|---|---|
| Homepage URL | `https://fbnex.com/` |
| Setup URL | `https://<project-ref>.supabase.co/functions/v1/github-app-callback` |
| Callback URL | `https://<project-ref>.supabase.co/functions/v1/github-app-callback` |
| Webhook URL | `https://<project-ref>.supabase.co/functions/v1/github-webhook` |
| Repository permissions | Metadata: read-only; Contents: read-only |
| Webhook events | Push |

Generate and download a private key (GitHub's PKCS#1 format is accepted, as is PKCS#8). Configure these Supabase secrets, never commit them:

```bash
supabase secrets set \
  GITHUB_APP_ID="<numeric app id>" \
  GITHUB_APP_SLUG="<app slug>" \
  GITHUB_APP_PRIVATE_KEY="$(cat path/to/private-key.pem)" \
  GITHUB_WEBHOOK_SECRET="<random webhook secret>" \
  GITHUB_APP_DASHBOARD_URL="https://fbnex.com/apps/dashboard/"
```

Deploy the migrations and functions:

Deploy the functions with `--no-verify-jwt`: GitHub calls the callback and the webhook without a Supabase login, and the other three check the user themselves (`authenticatedUser`). From a non-interactive shell the CLI also needs `--yes` for every change to the hosted project. The first two migrations were applied by hand in the SQL editor, so they were marked applied once with `supabase migration repair --status applied 20261213120000 20261214100000 --linked --workdir infra`.

```bash
supabase db push --workdir infra
supabase functions deploy --no-verify-jwt --use-api github-app-start --workdir infra
supabase functions deploy --no-verify-jwt --use-api github-app-callback --workdir infra
supabase functions deploy --no-verify-jwt --use-api github-app-repositories --workdir infra
supabase functions deploy --no-verify-jwt --use-api github-app-select --workdir infra
supabase functions deploy --no-verify-jwt --use-api github-webhook --workdir infra
```

The dashboard starts installation through `github-app-start`. GitHub redirects installation to `github-app-callback`; repository access is synchronized through `github-app-repositories`; repository-to-project selection uses `github-app-select`; signed push events enqueue deployments through `github-webhook`.

The public Supabase publishable key never grants GitHub App access. Installation IDs, repository access and webhook processing are server-side operations.

## Run the tests

```bash
npm install
npm run test:db
```

The tests load every migration into PGlite (Postgres compiled to WebAssembly, no Docker needed) after a small stub of what Supabase provides (the `auth` schema, `auth.uid()`, the `anon`, `authenticated` and `service_role` roles and their default grants), then check each security rule as two different users, as a visitor and as the service role.

## Changing the schema

Add a new file in `supabase/migrations/` named `YYYYMMDDHHMMSS_what_it_does.sql`; never edit a migration that has been applied. Add a test for every new rule, and run `npm run test:db` before committing.
