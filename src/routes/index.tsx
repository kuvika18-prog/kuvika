import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Hero, HeroBackdrop } from "@/components/landing/hero";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Kuvika — Fintech & Conciliação" },
      { name: "description", content: "Auditoria automática de PDFs bancários, proteção contra fraudes e conciliação direta com PGC e AGT em segundos." },
      { property: "og:title", content: "Kuvika — Fintech & Conciliação" },
      { property: "og:description", content: "A confiança que os seus pagamentos precisam." },
    ],
  }),
  component: Index,
});


const plans = {
  empresa: [
    { name: "Escala", description: "Para operações empresariais de grande dimensão.", price: "150.000", featured: false, features: ["Comprovativos ilimitados", "IBANs, dispositivos e utilizadores ilimitados", "WhatsApp avançado e mensagens personalizadas", "Acompanhamento prioritário"] },
    { name: "Pro", description: "Controlo completo para equipas em crescimento.", price: "55.000", featured: true, features: ["Até 1.000 comprovativos por mês", "Até 3 IBANs", "Até 3 dispositivos e 3 utilizadores", "Exportação PDF e Excel", "Automação WhatsApp"] },
    { name: "Arranque", description: "O essencial para começar a organizar pagamentos.", price: "15.000", featured: false, features: ["Até 200 comprovativos por mês", "1 IBAN", "1 dispositivo e 1 utilizador", "WhatsApp semiautomático"] },
  ],
  contabilista: [
    { name: "Enterprise", description: "Gestão de carteiras contabilísticas de grande escala.", price: "150.000", featured: false, features: ["Até 50 empresas geridas", "Exportação ERP, Excel e pacote fiscal ZIP", "Alertas WhatsApp", "Colaboradores ilimitados"] },
    { name: "Pro", description: "Produtividade para gabinetes em crescimento.", price: "55.000", featured: true, features: ["Até 15 empresas geridas", "Exportação Primavera/Sage em Excel", "Pacote fiscal e alertas WhatsApp", "Até 4 colaboradores"] },
    { name: "Solo", description: "Ferramentas essenciais para contabilista independente.", price: "15.000", featured: false, features: ["Até 3 empresas geridas", "Exportação CSV básica", "1 utilizador"] },
  ],
} as const;

function Index() {
  const [audience, setAudience] = useState<"empresa" | "contabilista">("empresa");

  return <div className="relative isolate min-h-screen bg-[#F8FAFC] text-slate-900">
    <HeroBackdrop />
    <header className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 md:px-8"><BrandLogo size="md"/><nav className="flex items-center gap-3"><Link to="/login" className="text-sm font-medium text-slate-700 hover:text-slate-950">Entrar</Link><Button asChild size="sm"><Link to="/register">Criar conta</Link></Button></nav></header>
    <main>
      <Hero />
      <section className="border-y border-slate-200 bg-white"><div className="mx-auto grid max-w-7xl gap-8 px-5 py-12 md:grid-cols-3 md:px-8"><div><p className="text-sm font-semibold">Para empresas</p><p className="mt-2 text-sm leading-6 text-slate-600">Centralize comprovativos e acompanhe a conciliação diária.</p></div><div><p className="text-sm font-semibold">Para contabilistas</p><p className="mt-2 text-sm leading-6 text-slate-600">Acompanhe várias empresas autorizadas num único portal.</p></div><div><p className="text-sm font-semibold">Para equipas financeiras</p><p className="mt-2 text-sm leading-6 text-slate-600">Consulte documentos, referências e pendências num fluxo consistente.</p></div></div></section>

      <section id="precos" className="border-t border-slate-200 bg-slate-50">
        <div className="mx-auto max-w-7xl px-5 py-16 md:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-semibold uppercase tracking-wider text-emerald-700">Planos Kuvika</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">O plano certo para a sua operação</h2>
            <p className="mt-3 text-sm leading-6 text-slate-600">Escolha o perfil para consultar os limites e as ferramentas incluídas. Os valores são apresentados em Kwanzas.</p>
            <div className="mt-6 inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
              <button type="button" onClick={() => setAudience("empresa")} className={`rounded-lg px-5 py-2 text-sm font-medium transition-colors ${audience === "empresa" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}>Empresa</button>
              <button type="button" onClick={() => setAudience("contabilista")} className={`rounded-lg px-5 py-2 text-sm font-medium transition-colors ${audience === "contabilista" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}>Contabilista</button>
            </div>
          </div>
          <div className="mt-10 grid gap-5 lg:grid-cols-3">
            {plans[audience].map((plan) => (
              <article key={plan.name} className={`flex flex-col rounded-2xl border bg-white p-6 shadow-sm ${plan.featured ? "border-emerald-500 ring-1 ring-emerald-500" : "border-slate-200"}`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-semibold text-slate-900">{plan.name}</h3>
                  {plan.featured && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Mais escolhido</span>}
                </div>
                <p className="mt-2 text-sm text-slate-600">{plan.description}</p>
                <p className="mt-6 text-3xl font-semibold tracking-tight text-slate-900">{plan.price}<span className="ml-1 text-sm font-medium text-slate-500">Kz/mês</span></p>
                <ul className="mt-6 flex-1 space-y-3 text-sm text-slate-700">
                  {plan.features.map((feature) => <li key={feature} className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600"/><span>{feature}</span></li>)}
                </ul>
                <Button asChild className="mt-7 w-full" variant={plan.featured ? "default" : "outline"}><Link to="/register">Criar conta</Link></Button>
              </article>
            ))}
          </div>
          <p className="mt-6 text-center text-xs text-slate-500">A oferta gratuita inicial e os limites aplicáveis são geridos pela Kuvika e apresentados na conta após o registo. O checkout externo será ativado após aprovação do parceiro de pagamentos.</p>
        </div>
      </section>
    </main>
    <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-8 text-xs text-slate-500 md:px-8"><BrandLogo size="sm"/><span>© {new Date().getFullYear()} Kuvika · Fintech & Conciliação</span></footer>
  </div>;
}
