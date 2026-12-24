import { Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { Reveal, SectionHeading } from "./sections";

type Audience = "empresa" | "contabilista";
type Plan = { name: string; description: string; price: string; featured: boolean; features: string[] };

const AUDIENCES: { id: Audience; label: string }[] = [
  { id: "empresa", label: "Empresa" },
  { id: "contabilista", label: "Contabilista" },
];

const PLANS: Record<Audience, Plan[]> = {
  empresa: [
    { name: "Arranque", description: "O essencial para começar a organizar pagamentos.", price: "15.000", featured: false, features: ["Até 200 comprovativos por mês", "1 IBAN", "1 dispositivo e 1 utilizador", "WhatsApp semiautomático"] },
    { name: "Pro", description: "Controlo completo para equipas em crescimento.", price: "55.000", featured: true, features: ["Até 1.000 comprovativos por mês", "Até 3 IBANs", "Até 3 dispositivos e 3 utilizadores", "Exportação PDF e Excel", "Automação WhatsApp"] },
    { name: "Escala", description: "Para operações empresariais de grande dimensão.", price: "150.000", featured: false, features: ["Comprovativos ilimitados", "IBANs, dispositivos e utilizadores ilimitados", "WhatsApp avançado e mensagens personalizadas", "Acompanhamento prioritário"] },
  ],
  contabilista: [
    { name: "Solo", description: "Ferramentas essenciais para contabilista independente.", price: "15.000", featured: false, features: ["Até 3 empresas geridas", "Exportação CSV básica", "1 utilizador"] },
    { name: "Pro", description: "Produtividade para gabinetes em crescimento.", price: "55.000", featured: true, features: ["Até 15 empresas geridas", "Exportação Primavera/Sage em Excel", "Pacote fiscal e alertas WhatsApp", "Até 4 colaboradores"] },
    { name: "Enterprise", description: "Gestão de carteiras contabilísticas de grande escala.", price: "150.000", featured: false, features: ["Até 50 empresas geridas", "Exportação ERP, Excel e pacote fiscal ZIP", "Alertas WhatsApp", "Colaboradores ilimitados"] },
  ],
};

export function PricingSection() {
  const [audience, setAudience] = useState<Audience>("empresa");

  return (
    <section id="precos" className="scroll-mt-8 border-y border-border bg-card">
      <div className="mx-auto max-w-6xl px-5 py-20 md:px-8 lg:py-28">
        <SectionHeading
          eyebrow="Planos Kuvika"
          title="Escolha o plano ideal para o volume da sua operação."
          subtitle="Comece hoje a blindar os seus recebimentos e automatizar a sua contabilidade."
        />
        <Reveal className="mt-8 flex justify-center">
          <div className="inline-flex rounded-full border border-border bg-secondary p-1">
            {AUDIENCES.map((a) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={audience === a.id}
                onClick={() => setAudience(a.id)}
                className={cn(
                  "rounded-full px-6 py-2 text-xs font-semibold uppercase tracking-wider transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  audience === a.id ? "bg-brand text-primary-foreground shadow-card" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {a.label}
              </button>
            ))}
          </div>
        </Reveal>

        <Reveal className="mt-14">
          <div className="grid items-center gap-6 rounded-[2rem] bg-background p-5 shadow-float sm:p-6 lg:grid-cols-3 lg:gap-0 lg:p-0 lg:px-4">
            {PLANS[audience].map((plan) => (
              <PlanCard key={`${audience}-${plan.name}`} plan={plan} />
            ))}
          </div>
        </Reveal>
        <p className="mx-auto mt-10 max-w-3xl text-center text-xs leading-5 text-muted-foreground">
          Valores em Kwanzas. A oferta gratuita inicial e os limites aplicáveis são geridos pela Kuvika e apresentados na
          conta após o registo. O checkout externo será ativado após aprovação do parceiro de pagamentos.
        </p>
      </div>
    </section>
  );
}

function PlanCard({ plan }: { plan: Plan }) {
  const f = plan.featured;
  return (
    <motion.article
      className={cn(
        "relative flex h-full flex-col rounded-3xl p-7 sm:p-8",
        f
          ? "bg-primary text-primary-foreground shadow-float lg:-my-8 lg:py-12"
          : "bg-card text-card-foreground lg:bg-transparent",
      )}
      whileHover={{ y: -6 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      {f && (
        <span className="absolute right-5 top-5 rounded-full bg-brand px-3 py-1 text-[0.625rem] font-semibold uppercase tracking-wider text-primary-foreground">
          Mais escolhido
        </span>
      )}
      <p className="tnum text-3xl font-semibold tracking-tight">
        {plan.price}
        <span className={cn("ml-1.5 text-sm font-medium", f ? "text-sidebar-foreground" : "text-muted-foreground")}>
          Kz/mês
        </span>
      </p>
      <h3 className="mt-5 text-2xl font-semibold tracking-tight">{plan.name}</h3>
      <p className={cn("mt-2 text-sm leading-6", f ? "text-sidebar-foreground" : "text-muted-foreground")}>
        {plan.description}
      </p>
      <ul className="mt-6 flex-1 space-y-3 text-sm">
        {plan.features.map((feature) => (
          <li key={feature} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
            <span
              className={cn(
                "mt-0.5 grid size-5 place-items-center rounded-full",
                f ? "bg-success/20 text-success" : "bg-success-soft text-brand",
              )}
            >
              <Check className="size-3" aria-hidden />
            </span>
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      <Link
        to="/register"
        className={cn(
          "mt-8 inline-flex h-12 shrink-0 items-center justify-center rounded-full px-6 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
          f
            ? "bg-brand text-primary-foreground shadow-brand hover:bg-brand-hover"
            : "bg-success-soft text-brand-hover hover:bg-brand hover:text-primary-foreground",
        )}
      >
        Começar agora
      </Link>
    </motion.article>
  );
}
