import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAppStore } from "@/state/app-store";

/** Redireciona sessões comuns, mas mantém o Super Admin na tela de login para autenticação explícita. */
export function useRedirectSignedIn(): void {
  const hydrated = useAppStore((s) => s.hydrated);
  const role = useAppStore((s) => s.session?.activeRole);
  const navigate = useNavigate();
  useEffect(() => {
    if (!hydrated || !role || role === "super_admin") return;
    void navigate({ to: role === "empresa" ? "/app/dashboard" : role === "contabilista" ? "/accountant" : "/admin", replace: true });
  }, [hydrated, role, navigate]);
}
