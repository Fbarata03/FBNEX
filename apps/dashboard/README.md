# apps/dashboard

The FBNEX dashboard: sign in, overview, projects, services, deployments, databases, domains, logs and settings.

**Status:** connected to Supabase (Phase 03).

- **Live mode** (`config.js` has the Supabase URL and anon key): accounts with Supabase Auth (sign up, sign in, password reset, sign out); projects and services are created, edited and deleted in Postgres; the overview, activity feed and databases page show real data. Row level security keeps every account to its own data.
- **Preview mode** (`config.js` empty): honest empty states and a Preview notice; nothing is stored.
- **Not available yet:** deployments, logs, domains and running services need the FBNEX Cloud Engine; services are saved as configuration with the status "Not deployed". Paid plans and the GitHub connection open a dialog that says so.

**Hosting:** Cloudflare Pages (free tier), not deployed yet.

## Run locally

From the repository root:

```bash
python -m http.server 8080
# open http://localhost:8080/apps/dashboard/
```

For live mode, set up Supabase as in [infra/README.md](../../infra/README.md), fill `config.js`, and add `http://localhost:8080/apps/dashboard/` to the Supabase redirect URLs.

## Structure

| File | Role |
|---|---|
| `index.html` | Shell: sidebar, top bar, content area, form, confirm and placeholder dialogs |
| `auth.html` | Sign in, create account, reset password, choose a new password |
| `config.js` | Supabase URL and anon key (public); empty means preview mode |
| `styles.css` | Design tokens (dark navy, electric blue), layout, components, responsive rules |
| `src/icons.js` | One stroke icon set and the FBNEX arc mark |
| `src/components.js` | Reusable components: `Button`, `Badge`, `PageHeader`, `PreviewBanner`, `Card`, `MetricCard`, `EmptyState`, `Tabs`, `Field` |
| `src/api.js` | Data layer: the only module that talks to Supabase (supabase-js 2.120.0 from jsDelivr, pinned, loaded only in live mode) |
| `src/pages.js` | Pages (preview and live), forms and the route table, including `#/projects/<id>` |
| `src/app.js` | Session check, hash router, actions (create, edit, delete, sign out), dialogs, toasts, popovers, search palette (Ctrl K or /) |
| `src/auth.js` | Logic of the sign-in page |

No framework, no build step (see TD-01, TD-08 and TD-10 in `docs/TECHNICAL_DECISIONS.md`).

## How data flows

`src/pages.js` renders each page from `src/api.js` calls. Writes go straight to Supabase with the session of the signed-in user; the database decides what is allowed (RLS), and `api.js` turns its error codes into readable messages. The activity feed is written by database triggers, so it only lists changes that really happened.
