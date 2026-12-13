# apps/dashboard

The FBNEX dashboard UI: overview, projects, deployments, databases, domains, logs and settings.

**Status:** UI preview (Phase 02). No backend is connected: every list shows the real empty state of a new workspace, metrics show zero, and actions that need a backend (create project, connect GitHub, sign in, upgrade) open a dialog that says so. Nothing pretends to deploy.

**Hosting:** Cloudflare Pages (free tier), not deployed yet.

## Preview locally

From the repository root:

```bash
python -m http.server 8080
# open http://localhost:8080/apps/dashboard/
```

## Structure

| File | Role |
|---|---|
| `index.html` | Shell: sidebar, top bar, content area, dialogs |
| `styles.css` | Design tokens (dark navy, electric blue), layout, components, responsive rules |
| `src/icons.js` | One stroke icon set and the FBNEX arc mark |
| `src/components.js` | Reusable components: `Button`, `Badge`, `PageHeader`, `PreviewBanner`, `Card`, `MetricCard`, `EmptyState`, `Tabs`, `Field` |
| `src/pages.js` | Pages and the route table; sidebar items (`NAV_ITEMS`) |
| `src/app.js` | Hash router, mobile navigation, notifications and profile popovers, search palette (Ctrl K or /), placeholder dialogs |

No framework, no build step, no dependencies (see TD-01 and TD-08 in `docs/TECHNICAL_DECISIONS.md`).

## Connecting a backend later

Pages render from functions in `src/pages.js`. When Supabase arrives (Phase 03), each page reads its data first and passes it to the same components; the empty states stay for workspaces that really are empty.
