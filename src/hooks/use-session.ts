import { DEFAULT_COMPANY } from "@/data/mock/users";
import { authService } from "@/services";
import { useAppStore } from "@/state/app-store";
import type { Company, User } from "@/types";

export function useCurrentUser(): User | undefined {
  const session = useAppStore((s) => s.session);
  // Depende da lista de registos para reagir a novas contas.
  useAppStore((s) => s.registeredUsers);
  return session ? authService.findUser(session.userId) : undefined;
}

export function useCurrentCompany(): Company {
  const session = useAppStore((s) => s.session);
  const companies = useAppStore((s) => s.companies);
  return (session ? companies[session.userId] : undefined) ?? DEFAULT_COMPANY;
}
