import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "@/components/shared/coming-soon";

export const Route = createFileRoute("/accountant/monthly-close")({
  head: () => ({ meta: [{ title: "Fecho Mensal — Kuvika" }] }),
  component: () => <ComingSoon title="Fecho Mensal" subtitle="Prepare os documentos financeiros dos seus clientes." />,
});
