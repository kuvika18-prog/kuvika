/**
 * Contratos dos serviços. A interface de utilizador só depende destes contratos:
 * para ligar o backend real (Node.js + Express + Baileys) e o Supabase externo,
 * basta criar implementações HTTP e trocá-las em src/services/index.ts.
 */
import type {
  Accountant,
  AccountantCompany,
  AccountantLink,
  ActivityItem,
  BankAccount,
  BankStatement,
  Company,
  MonthlyClose,
  Receipt,
  ReceiptStatus,\n  AuditFeedback,
  Reconciliation,
  Referral,
  TemplateKey,
  User,
  UserRole,
} from "@/types";

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  role: UserRole;
  company?: { tradeName: string; nif: string; province: string; sector: string };
  accountant?: { professionalName: string; phone: string; office: string };
}

export interface AuthService {
  restoreSession(): Promise<void>;
  resetPasswordForEmail(email: string): Promise<void>;
  login(input: LoginInput): Promise<User>;
  register(input: RegisterInput): Promise<User>;
  logout(): Promise<void>;
  switchRole(role: UserRole): void;
  findUser(userId: string): User | undefined;
}

export interface DashboardSummary {
  confirmedToday: number;
  confirmedTrend: string;
  validated24h: number;
  fraudsBlocked: number;
  pendingStatement: number;
}

export interface DashboardService {
  getSummary(): Promise<DashboardSummary>;
  getActivity(): Promise<ActivityItem[]>;
  getWeekly(): Promise<{ dia: string; confirmado: number; pendente: number }[]>;
}

export interface ReceiptService {
  list(): Promise<Receipt[]>;
  getSignedUrl(path: string): Promise<string>;
  setStatus(id: string, status: ReceiptStatus): Promise<void>;\n  setAuditFeedback(id: string, feedback: AuditFeedback): Promise<void>;
}

export interface ReconciliationService {
  list(): Promise<Reconciliation[]>;
  runAutomatic(): Promise<void>;
  linkManually(transactionId: string, receiptId: string): Promise<void>;
  unlink(transactionId: string): Promise<void>;
  importStatement(file: File): Promise<BankStatement>;
  reset(): Promise<void>;
}

export interface WhatsAppService {
  simulateConnection(): Promise<void>;
  disconnect(): Promise<void>;
  refresh(): Promise<void>;
  saveTemplate(key: TemplateKey, text: string): Promise<void>;
}

export interface CompanyService {
  update(userId: string, company: Company): Promise<void>;
  addBankAccount(account: Omit<BankAccount, "id">): Promise<void>;
  removeBankAccount(id: string): Promise<void>;
  setPrimaryAccount(id: string): Promise<void>;
  linkAccountant(code: string): Promise<AccountantLink>;
  unlinkAccountant(): Promise<void>;
}

export interface AccountantService {
  getProfile(user: User): Accountant;
  listCompanies(): Promise<AccountantCompany[]>;
  getMonthlyClose(companyId: string, year: number, month: number): Promise<MonthlyClose>;
  listReferrals(): Promise<Referral[]>;
}

export interface ExportOptions {
  xlsx: boolean;
  csv: boolean;
  receiptsZip: boolean;
  summary: boolean;
}

export interface ExportService {
  /** Devolve o nome do ficheiro descarregado. */
  downloadAccountingPackage(
    close: MonthlyClose,
    company: AccountantCompany,
    options: ExportOptions,
  ): string;
  downloadReceiptPdf(receipt: Receipt): string;
}
