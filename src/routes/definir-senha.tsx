import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/definir-senha")({
  head: () => ({ meta: [{ title: "Definir palavra-passe — Kuvika" }, { name: "robots", content: "noindex" }] }),
  component: SetPasswordPage,
});

function SetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [companyNif, setCompanyNif] = useState("");
  const [accountRole, setAccountRole] = useState<"empresa" | "contabilista">("empresa");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const initialize = async () => {
      // Supabase client has detectSessionInUrl enabled and consumes the magic-link callback.
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (!alive) return;
      if (sessionError || !data.session?.user) {
        setError("O link de activação é inválido ou expirou. Solicita um novo link na página de activação.");
        setReady(true);
        return;
      }
      const { data: profile, error: profileError } = await supabase.from("profiles").select("needs_password_setup,role").eq("id", data.session.user.id).maybeSingle();
      if (profileError || !profile) {
        setError("Não foi possível validar o perfil desta conta. Contacta o suporte Kuvika.");
      } else if (!profile.needs_password_setup) {
        await navigate({ to: profile.role === "contabilista" ? "/accountant" : "/app/dashboard", replace: true });
        return;
      } else {
        setAccountRole(profile.role === "contabilista" ? "contabilista" : "empresa");
      }
      setReady(true);
    };
    void initialize();
    return () => { alive = false; };
  }, [navigate]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (password.length < 8) return setError("A palavra-passe deve ter pelo menos 8 caracteres.");
    if (password !== confirm) return setError("As palavras-passe não coincidem.");
    setBusy(true);
    try {
      const { data, error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      if (!data.user) throw new Error("Não foi possível confirmar a conta autenticada.");
      const { data: roleProfile, error: roleError } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
      if (roleError) throw roleError;
      if (roleProfile?.role !== "contabilista" && companyName.trim()) {
        const { error: companyError } = await supabase.from("companies").update({
          trade_name: companyName.trim(),
          nif: companyNif.trim() || "PENDENTE",
        }).eq("owner_user_id", data.user.id);
        if (companyError) throw new Error("A palavra-passe foi guardada, mas não foi possível actualizar os dados da empresa: " + companyError.message);
      }
      const { error: completionError } = await supabase.rpc("kuvika_complete_password_setup");
      if (completionError) throw completionError;
      await navigate({ to: roleProfile?.role === "contabilista" ? "/accountant" : "/app/dashboard", replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível guardar a palavra-passe.");
    } finally { setBusy(false); }
  };

  if (!ready) return <main className="grid min-h-screen place-items-center bg-slate-50 p-6"><p className="text-sm text-slate-600">A validar o link seguro…</p></main>;

  return <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-emerald-50 via-white to-sky-50 p-5">
    <section className="w-full max-w-lg rounded-3xl border border-emerald-100 bg-white p-8 shadow-xl shadow-emerald-900/5 sm:p-10">
      <div className="mb-6 grid size-14 place-items-center rounded-2xl bg-sky-100 text-sky-700"><KeyRound className="size-7" /></div>
      <p className="text-xs font-bold uppercase tracking-[.2em] text-emerald-700">Kuvika · Activação segura</p>
      <h1 className="mt-3 text-2xl font-bold text-slate-900">Define a tua palavra-passe</h1>
      <p className="mt-3 leading-7 text-slate-600">Este passo é obrigatório para proteger a tua conta e concluir a activação do painel.</p>
      {error && <p role="alert" className="mt-5 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-4">
        <div><label htmlFor="new-password" className="block text-sm font-medium text-slate-700">Nova palavra-passe</label><div className="relative mt-2"><Input id="new-password" type={show ? "text" : "password"} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required className="bg-white pr-11" /><button type="button" onClick={() => setShow((value) => !value)} className="absolute inset-y-0 right-0 grid w-10 place-items-center text-slate-500" aria-label={show ? "Ocultar palavra-passe" : "Mostrar palavra-passe"}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button></div></div>
        <div><label htmlFor="confirm-password" className="block text-sm font-medium text-slate-700">Confirmar nova palavra-passe</label><Input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} minLength={8} required className="mt-2 bg-white" /></div>
        {accountRole === "empresa" && <div className="border-t border-slate-100 pt-4">
          <p className="text-sm font-semibold text-slate-800">Dados da empresa (opcional)</p>
          <p className="mt-1 text-xs text-slate-500">Podes completar estes dados agora ou mais tarde no painel.</p>
          <label htmlFor="company-name" className="mt-3 block text-sm font-medium text-slate-700">Nome da empresa</label>
          <Input id="company-name" value={companyName} onChange={(event) => setCompanyName(event.target.value)} maxLength={120} className="mt-2 bg-white" />
          <label htmlFor="company-nif" className="mt-3 block text-sm font-medium text-slate-700">NIF</label>
          <Input id="company-nif" value={companyNif} onChange={(event) => setCompanyNif(event.target.value)} maxLength={20} className="mt-2 bg-white" />
        </div>}
        <Button type="submit" disabled={busy} className="h-11 w-full bg-emerald-700 hover:bg-emerald-800">{busy ? "A guardar…" : "Guardar palavra-passe e entrar"}</Button>
      </form>
      <div className="mt-6 flex items-center gap-2 text-xs text-slate-500"><ShieldCheck className="size-4 text-emerald-700" /> O link é pessoal e de utilização única.</div>
      <p className="mt-6 text-center text-sm text-slate-600"><Link to="/ativar-acesso" className="font-semibold text-sky-700 hover:underline">Voltar à activação</Link></p>
    </section>
  </main>;
}
