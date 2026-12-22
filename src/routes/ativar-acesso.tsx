import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Mail, RefreshCw, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/ativar-acesso")({
  head: () => ({ meta: [{ title: "Activar acesso — Kuvika" }, { name: "robots", content: "noindex" }] }),
  component: ActivateAccessPage,
});

function ActivateAccessPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(true);
  const [resending, setResending] = useState(false);
  const [sent, setSent] = useState(false);
  const [alreadyActive, setAlreadyActive] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const check = async () => {
      const { data } = await supabase.auth.getSession();
      if (!alive) return;
      if (data.session?.user) {
        const { data: profile } = await supabase.from("profiles").select("needs_password_setup").eq("id", data.session.user.id).maybeSingle();
        if (profile?.needs_password_setup) {
          await navigate({ to: "/definir-senha", replace: true });
          return;
        }
        const { data: roleProfile } = await supabase.from("profiles").select("role").eq("id", data.session.user.id).maybeSingle();
        const destination = roleProfile?.role === "contabilista" ? "/accountant" : "/app/dashboard";
        setAlreadyActive(true);
        setBusy(false);
        window.setTimeout(() => { void navigate({ to: destination, replace: true }); }, 3000);
      } else {
        setBusy(false);
      }
    };
    void check();
    return () => { alive = false; };
  }, [navigate]);

  const resend = async () => {
    setError("");
    setResending(true);
    try {
      const normalized = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new Error("Indique um endereço de e-mail válido.");
      const { error: authError } = await supabase.auth.signInWithOtp({
        email: normalized,
        options: { emailRedirectTo: `${window.location.origin}/definir-senha`, shouldCreateUser: false },
      });
      if (authError) throw authError;
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível reenviar o link.");
    } finally { setResending(false); }
  };

  if (busy) return <main className="grid min-h-screen place-items-center bg-slate-50 p-6"><p className="text-sm text-slate-600">A confirmar o estado do acesso…</p></main>;

  return <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-emerald-50 via-white to-sky-50 p-5">
    <section className="w-full max-w-lg rounded-3xl border border-emerald-100 bg-white p-8 shadow-xl shadow-emerald-900/5 sm:p-10">
      <div className="mb-6 grid size-14 place-items-center rounded-2xl bg-emerald-100 text-emerald-700"><CheckCircle2 className="size-7" /></div>
      <p className="text-xs font-bold uppercase tracking-[.2em] text-emerald-700">Kuvika · Fintech &amp; Conciliação</p>
      <h1 className="mt-3 text-2xl font-bold text-slate-900">{alreadyActive ? "Pagamento confirmado! O teu plano foi actualizado." : "Pagamento recebido!"}</h1>
      <p className="mt-3 leading-7 text-slate-600">{alreadyActive ? "A tua subscrição está activa. Vamos encaminhar-te para o teu painel Kuvika." : "Enviámos um link exclusivo de activação para o teu e-mail. Abre a mensagem recebida para confirmares o acesso, definires a tua palavra-passe e entrares no painel Kuvika."}</p>
      {!alreadyActive && <div className="mt-7 rounded-2xl bg-slate-50 p-5">
        <div className="flex items-center gap-2 font-semibold text-slate-800"><Mail className="size-5 text-sky-700" /> Ainda não recebeste o link?</div>
        <label htmlFor="activation-email" className="mt-4 block text-sm font-medium text-slate-700">E-mail usado no checkout</label>
        <Input id="activation-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nome@empresa.ao" className="mt-2 bg-white" />
        {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
        {sent && <p role="status" className="mt-2 text-sm text-emerald-700">Se existir uma conta com esse endereço, enviaremos um novo link. Verifica também a pasta de spam.</p>}
        <Button onClick={() => void resend()} disabled={resending} className="mt-4 w-full bg-emerald-700 hover:bg-emerald-800"><RefreshCw className={resending ? "mr-2 size-4 animate-spin" : "mr-2 size-4"} />{resending ? "A reenviar…" : "Reenviar link de activação"}</Button>
      </div>}
      <div className="mt-6 flex items-center gap-2 text-xs text-slate-500"><ShieldCheck className="size-4 text-emerald-700" /> Nunca partilhes o teu link de acesso com terceiros.</div>
      <p className="mt-6 text-center text-sm text-slate-600">Já tens acesso? <Link to="/login" className="font-semibold text-sky-700 hover:underline">Ir para o login</Link></p>
    </section>
  </main>;
}
