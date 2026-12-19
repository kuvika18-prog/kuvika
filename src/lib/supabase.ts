import { createClient } from "@supabase/supabase-js";

// A publishable key is intended for browser use. Authorization is enforced by RLS.
// Override these defaults with Netlify environment variables when configuring deployments.
const supabaseUrl =
  import.meta.env["VITE_SUPABASE_URL"] ?? "https://zthrmxltbntzxtsfkfwj.supabase.co";
const supabasePublishableKey =
  import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? "sb_publishable_WLvX38g06hlmMH0x9AXtOw_KoWL1geQ";

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    autoRefreshToken: true,
    detectSessionInUrl: true,
    persistSession: true,
    storageKey: "kuvika.auth.v1",
  },
});
