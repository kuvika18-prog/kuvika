import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "@/components/shared/coming-soon";

export const Route = createFileRoute("/app/whatsapp")({
  head: () => ({ meta: [{ title: "Conexão WhatsApp — Kuvika" }] }),
  component: () => <ComingSoon title="Conexão WhatsApp" subtitle="Conecte o WhatsApp da sua empresa ao Kuvika." />,
});
