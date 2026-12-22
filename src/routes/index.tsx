import { createFileRoute, Link } from "@tanstack/react-router";
import { MotionConfig } from "framer-motion";
import { Hero, HeroBackdrop } from "@/components/landing/hero";
import { PricingSection } from "@/components/landing/pricing";
import {
  AuthoritySection,
  DualValueSection,
  FaqSection,
  FinalBanner,
  HowItWorksSection,
  PainSection,
} from "@/components/landing/sections";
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


const NAV = [
  { hash: "como-funciona", label: "Como funciona" },
  { hash: "funcionalidades", label: "Funcionalidades" },
  { hash: "precos", label: "Planos" },
  { hash: "faq", label: "FAQ" },
];

function Index() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="relative isolate min-h-screen bg-background text-foreground">
        <HeroBackdrop />
        <header className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-5 md:px-8">
          <BrandLogo size="md" />
          <nav aria-label="Secções" className="hidden items-center gap-8 lg:flex">
            {NAV.map((item) => (
              <Link
                key={item.hash}
                to="/"
                hash={item.hash}
                className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-3">
            <Link to="/login" className="text-sm font-medium text-foreground hover:text-brand">
              Entrar
            </Link>
            <Button asChild size="sm">
              <Link to="/register">Criar conta</Link>
            </Button>
          </div>
        </header>
        <main>
          <Hero />
          <PainSection />
          <HowItWorksSection />
          <DualValueSection />
          <AuthoritySection />
          <PricingSection />
          <FaqSection />
          <FinalBanner />
        </main>
        <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-10 text-xs text-muted-foreground md:px-8">
          <BrandLogo size="sm" />
          <span>© {new Date().getFullYear()} Kuvika · Fintech &amp; Conciliação</span>
        </footer>
      </div>
    </MotionConfig>
  );
}
