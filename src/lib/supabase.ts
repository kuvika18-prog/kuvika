import { createClient } from "@supabase/supabase-js";

// Publishable/anon keys are intended for browser use; access control is enforced by RLS.
// Support both Netlify variable names used during the project's configuration transition.
const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL ?? "https://zthrmxltbntzxtsfkfwj.supabase.co";
const supabasePublishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
  import.meta.env.VITE_SUPABASE_ANON_KEY ??
  "sb_publishable_WLvX38g06hlmMH0x9AXtOw_KoWL1geQ";

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    "Configuração Supabase incompleta: defina VITE_SUPABASE_URL e uma chave publishable/anon.",
  );
}

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    autoRefreshToken: true,
    detectSessionInUrl: true,
    persistSession: true,
    storageKey: "kuvika.auth.v1",
  },
});
