import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/app-shell";

export const Route = createFileRoute("/accountant")({
  head: () => ({ meta: [{ name: "robots", content: "noindex" }] }),
  component: () => <AppShell portal="contabilista" />,
});
