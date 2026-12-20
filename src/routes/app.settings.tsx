import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "@/components/shared/coming-soon";

export const Route = createFileRoute("/app/settings")({
  head: () => ({ meta: [{ title: "Configurações — Kuvika" }] }),
  component: () => <ComingSoon title="Configurações" subtitle="Dados da empresa, contas bancárias e segurança." />,
});
