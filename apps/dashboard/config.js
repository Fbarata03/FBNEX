// Supabase connection for the dashboard.
// Both values are public by design: the anon key only works within the row level security rules
// of infra/supabase/migrations. Never put the service_role key here.
// Find them in Supabase: Project Settings > API > Project URL and Project API keys (anon, public).
// Leave them empty to run the dashboard in preview mode, with no backend.
export const SUPABASE_URL = '';
export const SUPABASE_ANON_KEY = '';
