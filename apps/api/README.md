# apps/api

Reserved for the FBNEX API, if one is needed beyond Supabase (webhooks from GitHub, actions that need a service key).

**Status:** not started. Supabase covers auth, data and row-level security first; an API (Supabase Edge Functions or Cloudflare Workers, both with free tiers) is added only for logic that must not run in the browser.
