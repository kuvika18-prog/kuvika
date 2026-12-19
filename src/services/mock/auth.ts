import type { AuthService } from "../api/contracts";
import type { User } from "@/types";
import { DEFAULT_COMPANY, DEMO_USERS } from "@/data/mock/users";
import { appStore } from "@/state/app-store";
import { delay } from "@/utils/random";

function allUsers(): User[] {
  return [...DEMO_USERS, ...appStore.getState().registeredUsers];
}

/**
 * Autenticação de demonstração: não existe verificação real de palavra-passe
 * e nenhuma palavra-passe é guardada no navegador.
 */
export const mockAuthService: AuthService = {
  async login({ email, password }) {
    await delay(600);
    const user = allUsers().find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    if (!user) throw new Error("Não existe nenhuma conta com este email.");
    if (password.length < 6) throw new Error("Palavra-passe incorreta.");
    const role = user.roles[0];
    if (!role) throw new Error("Conta sem perfil atribuído.");
    appStore.setState({ session: { userId: user.id, activeRole: role } });
    return user;
  },

  async register(input) {
    await delay(700);
    const email = input.email.trim().toLowerCase();
    if (allUsers().some((u) => u.email.toLowerCase() === email)) {
      throw new Error("Já existe uma conta com este email.");
    }
    const id = `usr-${Date.now().toString(36)}`;
    const user: User = {
      id,
      fullName: input.fullName,
      email,
      phone: input.phone,
      roles: [input.role],
      ...(input.accountant
        ? { professionalName: input.accountant.professionalName, office: input.accountant.office }
        : {}),
    };
    appStore.setState((s) => ({
      registeredUsers: [...s.registeredUsers, user],
      session: { userId: id, activeRole: input.role },
      companies: input.company
        ? {
            ...s.companies,
            [id]: {
              ...DEFAULT_COMPANY,
              id: `emp-${id}`,
              tradeName: input.company.tradeName,
              nif: input.company.nif,
              province: input.company.province,
              sector: input.company.sector,
              email,
              phone: input.phone,
              municipality: "",
              address: "",
            },
          }
        : s.companies,
    }));
    return user;
  },

  async logout() {
    await delay(150);
    appStore.setState({ session: null, balcaoMode: false, balcaoEvents: [] });
  },

  switchRole(role) {
    const session = appStore.getState().session;
    if (!session) return;
    const user = allUsers().find((u) => u.id === session.userId);
    if (!user?.roles.includes(role)) return;
    appStore.setState({ session: { ...session, activeRole: role } });
  },

  async restoreSession() {
    // A sessão de demonstração já vive no appStore; nada a restaurar.
  },

  async resetPasswordForEmail() {
    throw new Error("Recuperação de palavra-passe indisponível no modo de demonstração.");
  },

  findUser(userId) {
    return allUsers().find((u) => u.id === userId);
  },
};
