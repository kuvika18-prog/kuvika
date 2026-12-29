export type UserRole = "empresa" | "contabilista" | "super_admin";

export interface User {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  roles: UserRole[];
  /** Nome profissional e escritório, apenas para contabilistas. */
  professionalName?: string;
  office?: string;
  referralCode?: string;
}

export interface Session {
  userId: string;
  activeRole: UserRole;
}

export interface Company {
  id: string;
  tradeName: string;
  nif: string;
  email: string;
  phone: string;
  province: string;
  municipality: string;
  address: string;
  sector: string;
}

export interface CompanyMember {
  id: string;
  companyId: string;
  userId: string;
  role: "proprietario" | "gestor" | "operador";
}

export type BankCode = "BAI" | "BFA" | "ATL" | "BIC" | "MCX" | "OUTRO";
export type PaymentMethod = "transferencia" | "multicaixa_express" | "deposito" | "outro";
export type ReceiptStatus = "confirmado" | "suspeito" | "fraude" | "pendente" | "rejeitado" | "duplicate";
export type CheckState = "ok" | "atencao" | "alerta" | "pendente";

export interface AuditCheck {
  id: string;
  label: string;
  value: string;
  state: CheckState;
}

export interface VerificationStage {
  label: string;
  at: string | null;
  state: "concluido" | "em_curso" | "pendente";
}

/** Resultado SIMULADO da análise de um comprovativo. Não é uma verificação bancária real. */
export interface AuditSignal {
  id: string;
  passou: boolean;
  peso: number;
  scoreRisco: number;
  evidencia: string;
  veto?: boolean;
  categoria?: string;
}

export type AuditFeedback = "confirmado_real" | "confirmado_fraude";

export interface FraudAnalysis {
  riskScore: number | null;
  signals?: AuditSignal[];
  feedbackHumano?: AuditFeedback | null;
  sha256: string;
  pdfProducer: string;
  pdfMetadata: string;
  createdAt: string;
  modifiedAt: string;
  destinationIban: string;
  destinationBank: string;
  duplicateCheck: string;
  bankMatch: string;
  checks: AuditCheck[];
  stages: VerificationStage[];
}

export interface Receipt {
  id: string;
  receivedAt: string;
  customerName: string;
  customerPhone: string;
  beneficiaryName: string | null;
  receiptPayerName: string | null;
  whatsappSenderName: string | null;
  bank: BankCode;
  channel: string;
  method: PaymentMethod;
  reference: string;
  amount: number;
  status: ReceiptStatus;
  fileName: string;
  fileSizeKb: number;
  filePath: string | null;
  mimeType: string | null;
  analysis: FraudAnalysis;
  auditStatus?: "aprovado" | "fraude" | "rejeitado" | "revisao_manual" | "talao_antigo" | null;
  auditSignals?: AuditSignal[];
  auditFeedback?: AuditFeedback | null;
  reconciliationStatus?: ReconciliationStatus;
  categoryId?: string | null;
  paymentNature?: "produto" | "servico" | "outro" | null;
  isOrganization?: boolean;
  awaitingClassification?: boolean;
  sourceBankCode?: string | null;
  destinationBankCode?: string | null;
  compensationStatus?: "unknown" | "not_applicable" | "pending_compensation" | "settled";
  estimatedSettlementFrom?: string | null;
  estimatedSettlementUntil?: string | null;
}

export interface BankTransaction {
  id: string;
  date: string;
  bank: BankCode;
  description: string;
  senderName: string;
  reference: string;
  amount: number;
}

export interface BankStatement {
  id: string;
  fileName: string;
  sizeBytes: number;
  importedAt: string;
  movements: number;
}

export type ReconciliationStatus =
  | "por_conciliar"
  | "awaiting_statement"
  | "conciliado"
  | "parcial"
  | "nao_encontrado"
  | "divergencia";
export type MatchCriterion = "referencia" | "valor" | "data" | "ordenante";

export interface Reconciliation {
  id: string;
  transaction: BankTransaction;
  receipt: Receipt | null;
  status: ReconciliationStatus;
  difference: number;
  matchedBy: MatchCriterion[];
  manual: boolean;
}

export type WhatsAppStatus = "desconectado" | "aguardando_qr" | "conectado" | "erro";

export interface WhatsAppConnection {
  status: WhatsAppStatus;
  phoneNumber?: string;
  lastConnectedAt: string | null;
  messagesReceived: number;
  receiptsProcessed: number;
}

export type TemplateKey = "rececao" | "confirmacao" | "pendente" | "suspeito";

export interface BankAccount {
  id: string;
  bank: string;
  holder: string;
  /** IBAN bancário; vazio para contas Multicaixa Express. */
  iban: string;
  /** Tipo da conta de recebimento no Supabase. */
  accountType?: "iban" | "multicaixa_phone";
  /** Número nacional angolano de 9 dígitos, quando accountType=multicaixa_phone. */
  phoneNumber?: string;
  status: "ativa" | "inativa";
}

export interface AccountantLink {
  code: string;
  accountantName: string;
  office: string;
  linkedAt: string;
}

export interface Accountant {
  id: string;
  professionalName: string;
  phone: string;
  office: string;
  referralCode: string;
}

export interface AccountantCompany {
  id: string;
  name: string;
  nif: string;
  sector: string;
  province: string;
  movements: number;
  progress: number;
  status: "em_dia" | "em_curso" | "pendente";
  /** O contabilista só vê empresas que o autorizaram. */
  authorized: boolean;
  /** True only while the company has an active operational link to this accountant. */
  isCurrentAccountant?: boolean;
}

export interface MonthlyTransaction {
  id: string;
  date: string;
  company: string;
  customer: string;
  bank: BankCode;
  reference: string;
  amount: number;
  status: "conciliado" | "pendente" | "divergencia";
}

export interface MonthlyClose {
  companyId: string;
  year: number;
  month: number;
  transactions: MonthlyTransaction[];
  totalReceived: number;
  totalReconciled: number;
  pendingCount: number;
  differencesCount: number;
  daily: { day: string; recebido: number; conciliado: number }[];
}

export interface Referral {
  id: string;
  company: string;
  joinedAt: string;
  status: "ativa" | "em_avaliacao" | "inativa";
  commission: number;
  paidAt: string | null;
}

export type BalcaoTone = "sucesso" | "aviso" | "fraude";
export interface BalcaoEvent {
  id: string;
  at: string;
  tone: BalcaoTone;
  title: string;
  detail: string;
  amount: number;
}

export interface ActivityItem {
  id: string;
  kind: "whatsapp" | "pdf" | "fraude" | "validado" | "conciliado";
  title: string;
  detail: string;
  at: string;
}
