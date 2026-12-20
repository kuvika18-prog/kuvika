import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "@/components/shared/coming-soon";

export const Route = createFileRoute("/accountant/referrals")({
  head: () => ({ meta: [{ title: "Indicações & Ganhos — Kuvika" }] }),
  component: () => <ComingSoon title="Indicações & Ganhos" subtitle="Acompanhe as empresas que indicou." />,
});
