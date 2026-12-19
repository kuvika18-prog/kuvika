import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/accountant/")({
  beforeLoad: () => {
    throw redirect({ to: "/accountant/companies" });
  },
});
