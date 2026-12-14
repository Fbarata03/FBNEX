// Supabase connection for the dashboard.
// Both values are public by design: the anon key only works within the row level security rules
// of infra/supabase/migrations. Never put the service_role key here.
// Find them in Supabase: Project Settings > API: the Project URL and the publishable key
// (sb_publishable_...) or, on older projects, the anon public key. Either works here.
// Leave them empty to run the dashboard in preview mode, with no backend.
export const SUPABASE_URL = 'https://lcvhxiluuyaqangvpddj.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_p5ZTK5WdwdnR-tToEua6DA_f_piR5wI';
