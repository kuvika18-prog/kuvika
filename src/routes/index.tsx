import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { ArrowRight, CheckCircle2, FileCheck2, Landmark, MessageCircle, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/state/app-store";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Kuvika — Fintech & Conciliação" },
      { name: "description", content: "Validação de comprovativos, prevenção de fraude e conciliação bancária para empresas em Angola." },
      { property: "og:title", content: "Kuvika — Fintech & Conciliação" },
      { property: "og:description", content: "A confiança que os seus pagamentos precisam." },
    ],
  }),
  component: Index,
});

function Index() {
  const hydrated = useAppStore((s) => s.hydrated);
  const role = useAppStore((s) => s.session?.activeRole);
  const navigate = useNavigate();
  useEffect(() => {
    if (!hydrated || !role) return;
    if (role === "empresa") void navigate({ to: "/app/dashboard", replace: true });
    else if (role === "contabilista") void navigate({ to: "/accountant/companies", replace: true });
    else void navigate({ to: "/admin", replace: true });
  }, [hydrated, role, navigate]);

  if (role) return <div className="grid min-h-screen place-items-center bg-[#F8FAFC]"><BrandLogo size="lg"/><p className="text-sm text-slate-500">A abrir o seu painel seguro…</p></div>;
  return <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
    <header className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 md:px-8"><BrandLogo size="md"/><nav className="flex items-center gap-3"><Link to="/login" className="text-sm font-medium text-slate-700 hover:text-slate-950">Entrar</Link><Button asChild size="sm"><Link to="/register">Criar conta</Link></Button></nav></header>
    <main>
      <section className="mx-auto grid max-w-7xl items-center gap-12 px-5 pb-20 pt-12 md:grid-cols-[1.1fr_.9fr] md:px-8 md:pb-28 md:pt-20">
        <div><div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800"><span className="size-2 rounded-full bg-emerald-500"/>Fintech angolana para empresas</div><h1 className="mt-6 max-w-2xl text-4xl font-semibold tracking-tight text-[#0F172A] sm:text-5xl lg:text-6xl">Pagamentos confirmados. <span className="text-emerald-600">Contas conciliadas.</span></h1><p className="mt-6 max-w-xl text-lg leading-8 text-slate-600">O Kuvika organiza comprovativos recebidos pelo WhatsApp, ajuda a identificar inconsistências e simplifica a conciliação com os extratos bancários.</p><div className="mt-8 flex flex-wrap gap-3"><Button asChild size="lg"><Link to="/register">Começar agora <ArrowRight className="ml-2 size-4"/></Link></Button><Button asChild variant="outline" size="lg"><Link to="/login">Aceder à plataforma</Link></Button></div><p className="mt-4 text-xs text-slate-500">Desenvolvido para fluxos de pagamento em Angola · Valores em Kwanzas (Kz)</p></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-7"><div className="flex items-center justify-between border-b border-slate-100 pb-4"><div><p className="text-sm font-semibold">Controlo de pagamentos</p><p className="text-xs text-slate-500">Uma visão organizada das operações</p></div><ShieldCheck className="size-7 text-emerald-600"/></div><div className="mt-5 grid gap-3 sm:grid-cols-2">{[{icon:FileCheck2,title:"Comprovativos",text:"Registo e auditoria documental."},{icon:ShieldCheck,title:"Antifraude",text:"Sinalização de referências duplicadas."},{icon:Landmark,title:"Conciliação",text:"Correspondência com movimentos bancários."},{icon:MessageCircle,title:"WhatsApp",text:"Receção centralizada de documentos."}].map((item)=><div key={item.title} className="rounded-xl border border-slate-200 bg-slate-50 p-4"><item.icon className="size-5 text-emerald-600"/><p className="mt-3 text-sm font-semibold">{item.title}</p><p className="mt-1 text-xs leading-5 text-slate-500">{item.text}</p></div>)}</div><div className="mt-5 rounded-xl bg-[#0F172A] p-4 text-white"><div className="flex items-center gap-2 text-sm font-medium"><CheckCircle2 className="size-4 text-emerald-400"/>Visibilidade operacional</div><p className="mt-1 text-xs text-slate-300">Acompanhe o que foi recebido, analisado e conciliado com dados reais da sua empresa.</p></div></div>
      </section>
      <section className="border-y border-slate-200 bg-white"><div className="mx-auto grid max-w-7xl gap-8 px-5 py-12 md:grid-cols-3 md:px-8"><div><p className="text-sm font-semibold">Para empresas</p><p className="mt-2 text-sm leading-6 text-slate-600">Centralize comprovativos e acompanhe a conciliação diária.</p></div><div><p className="text-sm font-semibold">Para contabilistas</p><p className="mt-2 text-sm leading-6 text-slate-600">Acompanhe várias empresas autorizadas num único portal.</p></div><div><p className="text-sm font-semibold">Para equipas financeiras</p><p className="mt-2 text-sm leading-6 text-slate-600">Consulte documentos, referências e pendências num fluxo consistente.</p></div></div></section>
    </main>
    <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-8 text-xs text-slate-500 md:px-8"><BrandLogo size="sm"/><span>© {new Date().getFullYear()} Kuvika · Fintech & Conciliação</span></footer>
  </div>;
}
