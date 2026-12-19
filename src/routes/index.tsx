import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { BrandLogo } from "@/components/shared/brand-logo";
import { useAppStore } from "@/state/app-store";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Kuvika — Verificação de comprovativos e conciliação bancária" },
      {
        name: "description",
        content:
          "Valide comprovativos de pagamento recebidos pelo WhatsApp e concilie-os com o extrato bancário da sua empresa.",
      },
      { property: "og:title", content: "Kuvika — Fintech & Conciliação" },
      { property: "og:description", content: "A confiança que os seus pagamentos precisam." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const hydrated = useAppStore((s) => s.hydrated);
  const role = useAppStore((s) => s.session?.activeRole);
  const navigate = useNavigate();

  useEffect(() => {
    if (!hydrated) return;
    if (role === "empresa") void navigate({ to: "/app/dashboard", replace: true });
    else if (role === "contabilista") void navigate({ to: "/accountant/companies", replace: true });\n    else if (role === "super_admin") void navigate({ to: "/admin", replace: true });
    else void navigate({ to: "/login", replace: true });
  }, [hydrated, role, navigate]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background">
      <BrandLogo size="lg" />
      <p className="text-sm text-muted-foreground">A confiança que os seus pagamentos precisam.</p>
    </div>
  );
}
