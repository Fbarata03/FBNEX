# apps/site

The FBNEX website: landing page, privacy policy and terms.

**Status:** migration target of TD-03. It contains the audited production files used by the live page. The repository-root copies are preserved until the migrated deployment is verified.

**Hosting:** GitHub Pages. The publishing workflow copies this folder to the published site root.

## Run locally

From the repository root:

```bash
python -m http.server 8080
# open http://localhost:8080/apps/site/
```

The early access form uses the dashboard's public Supabase configuration. The script resolves that module for both `/apps/site/` local URLs and the published root URL.
