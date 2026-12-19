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
import { DEFAULT_TEMPLATES } from "@/data/mock/templates";

/**
 * Estado central da aplicação de demonstração.
 * Guarda apenas preferências e dados simulados no navegador — nunca credenciais
 * nem dados bancários reais. Quando a API real existir, os serviços em
 * src/services passam a ler do servidor e este estado fica só com a sessão e as preferências.
 */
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

const STORAGE_KEY = "kuvika.demo.v1";

const defaults: PersistedState = {
  session: null,
  registeredUsers: [],
  companies: {},
  bankAccounts: [
    {
      id: "cta-1",
      bank: "BAI",
      holder: "Restaurante Kamba, Lda.",
      iban: "AO06 0040 0000 0000 0000 1017 0",
      primary: true,
      status: "ativa",
    },
    {
      id: "cta-2",
      bank: "BFA",
      holder: "Restaurante Kamba, Lda.",
      iban: "AO06 0006 0000 0000 0000 2024 0",
      primary: false,
      status: "ativa",
    },
  ],
  accountantLink: null,
  balcaoMode: false,
  balcaoSound: false,
  notifications: { newReceipt: true, fraudAlert: true, dailySummary: false, statementReminder: true },
  twoFactor: false,
  whatsapp: {
    status: "conectado",
    phoneNumber: "+244 923 000 100",
    lastConnectedAt: "2026-12-18T07:42:00Z",
    messagesReceived: 1284,
    receiptsProcessed: 947,
  },
  templates: DEFAULT_TEMPLATES,
  receiptStatus: {},
  manualMatches: {},
  reconciliationRun: false,
  statement: null,
  accountantCompanyId: "emp-kamba",
};

const initialState: AppState = { ...defaults, hydrated: false, balcaoEvents: [] };

let state: AppState = initialState;
const listeners = new Set<() => void>();

function persist(): void {
  if (typeof window === "undefined" || !state.hydrated) return;
  const { hydrated: _h, balcaoEvents: _e, ...rest } = state;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
  } catch {
    // Armazenamento indisponível: a demonstração continua só em memória.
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
    state = { ...state, ...defaults, ...saved, hydrated: true };
    for (const l of listeners) l();
  },
  /** Repõe os dados de demonstração, mantendo a sessão. */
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
