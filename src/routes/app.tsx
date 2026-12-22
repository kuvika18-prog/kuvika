import { createFileRoute, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/app-shell";
import { supabase } from "@/lib/supabase";
import { PasswordSetupGuard } from "@/components/auth/password-setup-guard";

export const Route = createFileRoute("/app")({
  beforeLoad: async () => {
    // This route guard runs in the browser where the persisted Supabase session is available.
    if (typeof window === "undefined") return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;
    const { data: profile, error } = await supabase
      .from("profiles")
      .select("needs_password_setup")
      .eq("id", session.user.id)
      .maybeSingle();
    if (error) throw error;
    if (profile?.needs_password_setup) {
      throw redirect({ to: "/definir-senha", replace: true });
    }
  },
  head: () => ({ meta: [{ name: "robots", content: "noindex" }] }),
  component: () => <PasswordSetupGuard><AppShell portal="empresa" /></PasswordSetupGuard>,
});
