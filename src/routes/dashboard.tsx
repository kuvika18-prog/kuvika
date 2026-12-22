import { createFileRoute, redirect } from "@tanstack/react-router";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/dashboard")({
  beforeLoad: async () => {
    if (typeof window !== "undefined") {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        const { data: profile, error } = await supabase.from("profiles")
          .select("needs_password_setup").eq("id", session.user.id).maybeSingle();
        if (error) throw error;
        if (profile?.needs_password_setup) throw redirect({ to: "/definir-senha", replace: true });
      }
    }
    throw redirect({ to: "/app/dashboard", replace: true });
  },
  component: () => null,
});
