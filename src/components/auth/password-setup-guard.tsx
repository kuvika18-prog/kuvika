import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/lib/supabase";

export function PasswordSetupGuard({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [state, setState] = useState<"checking" | "ready" | "error">("checking");

  useEffect(() => {
    let active = true;
    const verify = async () => {
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (session?.user) {
          const { data: profile, error } = await supabase.from("profiles")
            .select("needs_password_setup").eq("id", session.user.id).maybeSingle();
          if (error) throw error;
          if (profile?.needs_password_setup) {
            await navigate({ to: "/definir-senha", replace: true });
            return;
          }
        }
        if (active) setState("ready");
      } catch {
        if (active) setState("error");
      }
    };
    void verify();
    return () => { active = false; };
  }, [navigate]);

  if (state === "checking") {
    return <main className="grid min-h-screen place-items-center bg-slate-50 p-6"><p className="text-sm text-slate-600">A validar a segurança da conta…</p></main>;
  }
  if (state === "error") {
    return <main className="grid min-h-screen place-items-center bg-slate-50 p-6"><section className="max-w-md rounded-2xl border bg-white p-6 text-center"><h1 className="font-semibold text-slate-900">Não foi possível validar a conta</h1><p className="mt-2 text-sm text-slate-600">Por segurança, o painel fica bloqueado até conseguirmos confirmar o estado da activação. Actualiza a página para tentar novamente.</p><button className="mt-4 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white" onClick={() => window.location.reload()}>Tentar novamente</button></section></main>;
  }
  return <>{children}</>;
}
