import { useSyncExternalStore } from "react";
import type {
  AccountantLink,
  BalcaoEvent,
  BankAccount,
  BankStatement,
  Company,
  ReceiptStatus,
  Session,
  TemplateKey,
  User,
  WhatsAppConnection,
} from "@/types";

/** Estado de interface. Sessões e dados financeiros são carregados do Supabase. */
export interface NotificationPrefs {
  newReceipt: boolean;
  fraudAlert: boolean;
  dailySummary: boolean;
  statementReminder: boolean;
}

export interface PersistedState {
  session: Session | null;
  registeredUsers: User[];
  companies: Record<string, Company>;
  bankAccounts: BankAccount[];
  accountantLink: AccountantLink | null;
  balcaoMode: boolean;
  balcaoSound: boolean;
  notifications: NotificationPrefs;
  twoFactor: boolean;
  whatsapp: WhatsAppConnection;
  templates: Record<TemplateKey, string>;
  receiptStatus: Record<string, ReceiptStatus>;
  manualMatches: Record<string, string>;
  reconciliationRun: boolean;
  statement: BankStatement | null;
  accountantCompanyId: string;
}

export interface AppState extends PersistedState {
  hydrated: boolean;
  balcaoEvents: BalcaoEvent[];
}

const STORAGE_KEY = "kuvika.preferences.v1";

const defaults: PersistedState = {
  session: null,
  registeredUsers: [],
  companies: {},
  bankAccounts: [],
  accountantLink: null,
  balcaoMode: false,
  balcaoSound: false,
  notifications: { newReceipt: true, fraudAlert: true, dailySummary: false, statementReminder: true },
  twoFactor: false,
  whatsapp: {
    status: "desconectado",
    phoneNumber: "",
    lastConnectedAt: null,
    messagesReceived: 0,
    receiptsProcessed: 0,
  },
  templates: {
    rececao: "Olá! Recebemos o seu comprovativo e vamos analisar os dados.",
    confirmacao: "O seu pagamento foi confirmado.",
    pendente: "Recebemos o comprovativo. A confirmação está pendente.",
    suspeito: "Precisamos de validar alguns dados do comprovativo. Contacte a empresa.",
  },
  receiptStatus: {},
  manualMatches: {},
  reconciliationRun: false,
  statement: null,
  accountantCompanyId: "",
};

const initialState: AppState = { ...defaults, hydrated: false, balcaoEvents: [] };

let state: AppState = initialState;
const listeners = new Set<() => void>();

function persist(): void {
  if (typeof window === "undefined" || !state.hydrated) return;
  const preferences = {
    balcaoMode: state.balcaoMode,
    balcaoSound: state.balcaoSound,
    notifications: state.notifications,
    twoFactor: state.twoFactor,
    templates: state.templates,
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Preferências locais são opcionais.
  }
}

export const appStore = {
  getState: (): AppState => state,
  setState(update: Partial<AppState> | ((s: AppState) => Partial<AppState>)): void {
    const patch = typeof update === "function" ? update(state) : update;
    state = { ...state, ...patch };
    persist();
    for (const l of listeners) l();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Lê o estado guardado no navegador. Chamado uma vez, depois da hidratação. */
  hydrate(): void {
    if (state.hydrated || typeof window === "undefined") return;
    let saved: Partial<PersistedState> = {};
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) saved = JSON.parse(raw) as Partial<PersistedState>;
    } catch {
      saved = {};
    }
    state = {
      ...state,
      ...defaults,
      balcaoMode: saved.balcaoMode ?? defaults.balcaoMode,
      balcaoSound: saved.balcaoSound ?? defaults.balcaoSound,
      notifications: saved.notifications ?? defaults.notifications,
      twoFactor: saved.twoFactor ?? defaults.twoFactor,
      templates: saved.templates ?? defaults.templates,
      session: null,
      registeredUsers: [],
      companies: {},
      bankAccounts: [],
      accountantLink: null,
      whatsapp: defaults.whatsapp,
      receiptStatus: {},
      manualMatches: {},
      reconciliationRun: false,
      statement: null,
      accountantCompanyId: "",
      // A aplicação só fica pronta depois de restoreSession() confirmar o estado real do Supabase.
      hydrated: false,
    };
    // Remove qualquer sessão ou registo fictício deixado por versões de demonstração.
    try { window.localStorage.removeItem("kuvika.demo.v1"); } catch { /* storage opcional */ }
    persist();
    for (const l of listeners) l();
  },
  /** Repõe apenas preferências locais da interface. */
  resetDemo(): void {
    state = {
      ...state,
      ...defaults,
      session: state.session,
      registeredUsers: state.registeredUsers,
      companies: state.companies,
    };
    persist();
    for (const l of listeners) l();
  },
};

export function useAppStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    appStore.subscribe,
    () => selector(state),
    () => selector(initialState),
  );
}
