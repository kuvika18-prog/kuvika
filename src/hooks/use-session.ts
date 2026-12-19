import { authService } from "@/services";
import { useAppStore } from "@/state/app-store";
import type { Company, User } from "@/types";

export function useCurrentUser(): User | undefined {
  const session = useAppStore((s) => s.session);
  useAppStore((s) => s.registeredUsers);
  return session ? authService.findUser(session.userId) : undefined;
}

export function useCurrentCompany(): Company | undefined {
  const session = useAppStore((s) => s.session);
  const companies = useAppStore((s) => s.companies);
  return session ? companies[session.userId] : undefined;
}
