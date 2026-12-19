import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAppStore } from "@/state/app-store";

/** Envia quem já tem sessão para o seu painel. */
export function useRedirectSignedIn(): void {
  const hydrated = useAppStore((s) => s.hydrated);
  const role = useAppStore((s) => s.session?.activeRole);
  const navigate = useNavigate();
  useEffect(() => {
    if (!hydrated || !role) return;
    void navigate({ to: role === "empresa" ? "/app/dashboard" : role === "contabilista" ? "/accountant/companies" : "/admin", replace: true });
  }, [hydrated, role, navigate]);
}
