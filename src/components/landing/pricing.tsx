import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { Reveal, SectionHeading } from "./sections";

type Audience = "empresa" | "contabilista";
type Plan = { name: string; description: string; price: string; featured: boolean; features: string[]; checkoutUrl?: string; free?: boolean };

const AUDIENCES: { id: Audience; label: string }[] = [
  { id: "empresa", label: "Empresa" },
  { id: "contabilista", label: "Contabilista" },
];

const PLANS: Record<Audience, Plan[]> = {
  empresa: [
    {
      name: "Gratuito", description: "Experimente a auditoria forense da Kuvika durante 30 dias.",
      price: "0", featured: false, free: true,
      features: ["20 validações únicas, sem renovação", "1 número de WhatsApp", "Auditoria forense completa de PDFs", "3 categorias padrão", "Totais recebidos no painel", "Vínculo gratuito com 1 contabilista"],
    },
    {
      name: "Básico", description: "Protecção documental e controlo diário para pequenas operações.",
      price: "9.000", featured: false,
      checkoutUrl: "https://pay.kursinha.com/c/6b27d37e3cefb185a3fa6d8c",
      features: ["Até 150 comprovativos por mês", "1 número de WhatsApp", "Auditoria forense de PDFs", "Aviso de compensação interbancária", "3 categorias padrão", "Vínculo gratuito com 1 contabilista"],
    },
    {
      name: "Pro", description: "Mais automação e ferramentas contabilísticas para empresas em crescimento.",
      price: "26.000", featured: true,
      checkoutUrl: "https://pay.kursinha.com/c/6b27e646d4192df6561f5b33",
      features: ["Até 500 comprovativos por mês", "Até 2 números de WhatsApp", "Categorias personalizadas ilimitadas", "Planilha viva estilo Excel", "Exportação CSV/PGC", "Apuramento da retenção provisória de 6,5%"],
    },
    {
      name: "Premium", description: "Capacidade alargada para operações com filiais e integração ERP.",
      price: "60.000", featured: false,
      checkoutUrl: "https://pay.kursinha.com/c/6b27e76f3cefb185a3fa6dc2",
      features: ["Comprovativos ilimitados", "Múltiplos números de WhatsApp e filiais", "Múltiplos IBANs mapeados ao PGC", "Exportação ERP Primavera/Sage", "Todos os recursos do plano Pro"],
    },
  ],
  contabilista: [
    {
      name: "Gabinete Pro",
      description: "Um único plano completo para gabinetes de contabilidade que precisam de produtividade e controlo multiempresa.",
      price: "20.000",
      featured: true,
      features: [
        "Até 20 empresas vinculadas",
        "Exportação ERP Primavera/Sage e Excel avançado",
        "Fecho fiscal, mapeamento PGC e alertas de pendências",
      ],
    },
  ],
};

export function PricingSection() {
  const [audience, setAudience] = useState<Audience>("empresa");
  return (
    <section id="precos" className="scroll-mt-8 border-y border-border bg-card">
      <div className="mx-auto max-w-6xl px-5 py-20 md:px-8 lg:py-28">
        <SectionHeading eyebrow="Planos Kuvika" title="Escolha o plano ideal para o volume da sua operação." subtitle="Comece hoje a proteger os recebimentos e a organizar a contabilidade da sua empresa." />
        <Reveal className="mt-8 flex justify-center">
          <div className="inline-flex rounded-full border border-border bg-secondary p-1">
            {AUDIENCES.map((item) => (
              <button key={item.id} type="button" aria-pressed={audience === item.id} onClick={() => setAudience(item.id)}
                className={cn("rounded-full px-6 py-2 text-xs font-semibold uppercase tracking-wider transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  audience === item.id ? "bg-brand text-primary-foreground shadow-card" : "text-muted-foreground hover:text-foreground")}>
                {item.label}
              </button>
            ))}
          </div>
        </Reveal>
        <Reveal className="mt-14">
          <div className={cn("grid items-stretch gap-6 rounded-[2rem] bg-background p-5 shadow-float sm:p-6 lg:gap-0 lg:p-0 lg:px-4", audience === "empresa" ? "lg:grid-cols-4" : "lg:grid-cols-1 lg:mx-auto lg:max-w-xl")}>
            {PLANS[audience].map((plan) => <PlanCard key={audience + "-" + plan.name} plan={plan} audience={audience} />)}
          </div>
        </Reveal>
        <p className="mx-auto mt-10 max-w-3xl text-center text-xs leading-5 text-muted-foreground">
          Valores em Kwanzas. Para activação automática, utilize o mesmo e-mail da sua conta Kuvika no checkout. Para o Gabinete Pro, crie primeiro a conta de contabilista, confirme o e-mail e conclua o pagamento a partir do portal.
        </p>
      </div>
    </section>
  );
}

function PlanCard({ plan, audience }: { plan: Plan; audience: Audience }) {
  const featured = plan.featured;
  return (
    <motion.article className={cn("relative flex h-full flex-col rounded-3xl p-7 sm:p-8",
      featured ? "bg-primary text-primary-foreground shadow-float lg:-my-8 lg:py-12" : "bg-card text-card-foreground lg:bg-transparent")}
      whileHover={{ y: -6 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
      {featured && <span className="absolute right-5 top-5 rounded-full bg-brand px-3 py-1 text-[0.625rem] font-semibold uppercase tracking-wider text-primary-foreground">Mais escolhido</span>}
      <p className="tnum text-3xl font-semibold tracking-tight">{plan.price}<span className={cn("ml-1.5 text-sm font-medium", featured ? "text-sidebar-foreground" : "text-muted-foreground")}>Kz{plan.free ? "" : "/mês"}</span></p>
      <h3 className="mt-5 text-2xl font-semibold tracking-tight">{plan.name}</h3>
      <p className={cn("mt-2 text-sm leading-6", featured ? "text-sidebar-foreground" : "text-muted-foreground")}>{plan.description}</p>
      <ul className="mt-6 flex-1 space-y-3 text-sm">
        {plan.features.map((feature) => <li key={feature} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
          <span className={cn("mt-0.5 grid size-5 place-items-center rounded-full", featured ? "bg-success/20 text-success" : "bg-success-soft text-brand")}><Check className="size-3" aria-hidden /></span>
          <span>{feature}</span>
        </li>)}
      </ul>
      {plan.checkoutUrl ? (
        <a href={plan.checkoutUrl} target="_blank" rel="noopener noreferrer"
          className={cn("mt-8 inline-flex h-12 items-center justify-center rounded-full px-6 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
            featured ? "bg-brand text-primary-foreground shadow-brand hover:bg-brand-hover" : "bg-success-soft text-brand-hover hover:bg-brand hover:text-primary-foreground")}>
          Assinar plano
        </a>
      ) : plan.free ? (
        <a href="/register" className="mt-8 inline-flex h-12 items-center justify-center rounded-full bg-success-soft px-6 text-sm font-semibold text-brand-hover hover:bg-brand hover:text-primary-foreground">Criar conta gratuita</a>
      ) : audience === "contabilista" ? (
        <Link to="/register" search={{ perfil: "contabilista" }} className="mt-8 inline-flex h-12 items-center justify-center rounded-full bg-brand px-6 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-hover">
          Criar conta de contabilista
        </Link>
      ) : (
        <span aria-disabled="true" className="mt-8 inline-flex h-12 items-center justify-center rounded-full border border-border px-6 text-sm font-semibold text-muted-foreground">Checkout em configuração</span>
      )}
    </motion.article>
  );
}
