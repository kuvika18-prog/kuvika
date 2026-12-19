import { FileCheck, Landmark, LineChart } from "lucide-react";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/shared/brand-logo";

const VALUES = [
  { icon: FileCheck, text: "Validação inteligente de comprovativos." },
  { icon: Landmark, text: "Conciliação bancária automatizada." },
  { icon: LineChart, text: "Controlo financeiro em tempo real." },
];

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="hidden flex-col justify-between bg-sidebar p-12 text-sidebar-foreground lg:flex">
        <BrandLogo variant="light" size="md" />
        <div className="max-w-md">
          <p className="text-xs font-medium uppercase tracking-widest text-sidebar-primary">
            Fintech &amp; Conciliação
          </p>
          <h2 className="mt-4 text-3xl font-semibold leading-tight tracking-tight text-sidebar-accent-foreground">
            A confiança que os seus pagamentos precisam.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-sidebar-foreground/80">
            O Kuvika analisa os comprovativos que os seus clientes enviam pelo WhatsApp e cruza-os
            com o extrato bancário da sua empresa.
          </p>
          <ul className="mt-10 space-y-4">
            {VALUES.map((v) => (
              <li key={v.text} className="flex items-center gap-3 text-sm text-sidebar-accent-foreground">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sidebar-accent text-sidebar-primary">
                  <v.icon className="size-4" aria-hidden />
                </span>
                {v.text}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-sidebar-foreground/60">
          Kuvika · Luanda, Angola · Ambiente de demonstração
        </p>
      </aside>
      <main className="flex flex-col items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <BrandLogo className="mb-8 lg:hidden" />
          {children}
        </div>
      </main>
    </div>
  );
}
