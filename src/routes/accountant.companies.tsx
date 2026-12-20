import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "@/components/shared/coming-soon";

export const Route = createFileRoute("/accountant/companies")({
  head: () => ({ meta: [{ title: "Minhas Empresas — Kuvika" }] }),
  component: () => <ComingSoon title="Minhas Empresas" subtitle="Gira todas as empresas dos seus clientes num único lugar." />,
});
