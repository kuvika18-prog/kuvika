import type {
  CompanyService,
  DashboardService,
  ReceiptService,
  ReconciliationService,
  WhatsAppService,
} from "../api/contracts";
import type { AccountantLink, BankStatement } from "@/types";
import { buildActivity, DASHBOARD_SUMMARY, WEEKLY_RECEIPTS } from "@/data/mock/dashboard";
import { DEMO_ACCOUNTANT } from "@/data/mock/users";
import { appStore } from "@/state/app-store";
import { delay } from "@/utils/random";
import { matchTransactions, unmatched } from "@/utils/reconciliation";
import { receiptRepository, transactionRepository } from "./db";

export const mockDashboardService: DashboardService = {
  async getSummary() {
    await delay(450);
    return DASHBOARD_SUMMARY;
  },
  async getActivity() {
    await delay(500);
    return buildActivity(Date.now());
  },
  async getWeekly() {
    await delay(550);
    return WEEKLY_RECEIPTS;
  },
};

function currentReceipts() {
  const overrides = appStore.getState().receiptStatus;
  return receiptRepository().map((r) => {
    const status = overrides[r.id];
    return status ? { ...r, status } : r;
  });
}

export const mockReceiptService: ReceiptService = {
  async list() {
    await delay(500);
    return currentReceipts();
  },
  async setStatus(id, status) {
    await delay(350);
    appStore.setState((s) => ({ receiptStatus: { ...s.receiptStatus, [id]: status } }));
  },
  async getSignedUrl() {
    throw new Error("Os comprovativos de demonstração não têm ficheiro armazenado.");
  },
};

export const mockReconciliationService: ReconciliationService = {
  async list() {
    await delay(500);
    const { reconciliationRun, manualMatches } = appStore.getState();
    const transactions = transactionRepository();
    if (reconciliationRun) return matchTransactions(transactions, currentReceipts(), manualMatches);
    // Antes da conciliação automática só contam as associações manuais.
    const manual = matchTransactions(transactions, currentReceipts(), manualMatches);
    return unmatched(transactions).map((row, i) => {
      const m = manual[i];
      return m?.manual ? m : row;
    });
  },
  async runAutomatic() {
    await delay(1400);
    appStore.setState({ reconciliationRun: true });
  },
  async linkManually(transactionId, receiptId) {
    await delay(300);
    appStore.setState((s) => ({ manualMatches: { ...s.manualMatches, [transactionId]: receiptId } }));
  },
  async unlink(transactionId) {
    await delay(250);
    appStore.setState((s) => {
      const { [transactionId]: _removed, ...rest } = s.manualMatches;
      return { manualMatches: rest };
    });
  },
  async importStatement(file) {
    await delay(300);
    const statement: BankStatement = {
      id: `ext-${Date.now().toString(36)}`,
      fileName: file.name,
      sizeBytes: file.size,
      importedAt: new Date().toISOString(),
      movements: transactionRepository().length,
    };
    appStore.setState({ statement });
    return statement;
  },
  async reset() {
    await delay(200);
    appStore.setState({ reconciliationRun: false, manualMatches: {}, statement: null });
  },
};

export const mockWhatsAppService: WhatsAppService = {
  async simulateConnection() {
    appStore.setState((s) => ({ whatsapp: { ...s.whatsapp, status: "aguardando_qr" } }));
    await delay(2200);
    appStore.setState((s) => ({
      whatsapp: { ...s.whatsapp, status: "conectado", lastConnectedAt: new Date().toISOString() },
    }));
  },
  async disconnect() {
    await delay(400);
    appStore.setState((s) => ({ whatsapp: { ...s.whatsapp, status: "desconectado" } }));
  },
  async refresh() {
    await delay(700);
  },
  async saveTemplate(key, text) {
    await delay(300);
    appStore.setState((s) => ({ templates: { ...s.templates, [key]: text } }));
  },
};

export const mockCompanyService: CompanyService = {
  async update(userId, company) {
    await delay(500);
    appStore.setState((s) => ({ companies: { ...s.companies, [userId]: company } }));
  },
  async addBankAccount(account) {
    await delay(400);
    appStore.setState((s) => {
      const id = `cta-${Date.now().toString(36)}`;
      const others = account.primary
        ? s.bankAccounts.map((a) => ({ ...a, primary: false }))
        : s.bankAccounts;
      return { bankAccounts: [...others, { ...account, id }] };
    });
  },
  async removeBankAccount(id) {
    await delay(300);
    appStore.setState((s) => ({ bankAccounts: s.bankAccounts.filter((a) => a.id !== id) }));
  },
  async setPrimaryAccount(id) {
    await delay(250);
    appStore.setState((s) => ({
      bankAccounts: s.bankAccounts.map((a) => ({ ...a, primary: a.id === id })),
    }));
  },
  async linkAccountant(code) {
    await delay(700);
    const normalized = code.trim().toUpperCase();
    if (normalized !== DEMO_ACCOUNTANT.referralCode) {
      throw new Error("Código de convite não reconhecido nesta demonstração.");
    }
    const link: AccountantLink = {
      code: normalized,
      accountantName: DEMO_ACCOUNTANT.professionalName,
      office: DEMO_ACCOUNTANT.office,
      linkedAt: new Date().toISOString(),
    };
    appStore.setState({ accountantLink: link });
    return link;
  },
  async unlinkAccountant() {
    await delay(300);
    appStore.setState({ accountantLink: null });
  },
};
