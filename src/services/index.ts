/**
 * Ponto único de acesso aos serviços.
 * Nesta fase todos usam dados simulados; trocar aqui pelas implementações reais.
 */
import type {
  AccountantService,
  AuthService,
  CompanyService,
  DashboardService,
  ExportService,
  ReceiptService,
  ReconciliationService,
  WhatsAppService,
} from "./api/contracts";
import { mockAuthService } from "./mock/auth";
import {
  mockCompanyService,
  mockDashboardService,
  mockReceiptService,
  mockReconciliationService,
  mockWhatsAppService,
} from "./mock/business";
import { mockAccountantService, mockExportService } from "./mock/accountant";

export const authService: AuthService = mockAuthService;
export const dashboardService: DashboardService = mockDashboardService;
export const receiptService: ReceiptService = mockReceiptService;
export const reconciliationService: ReconciliationService = mockReconciliationService;
export const whatsappService: WhatsAppService = mockWhatsAppService;
export const companyService: CompanyService = mockCompanyService;
export const accountantService: AccountantService = mockAccountantService;
export const exportService: ExportService = mockExportService;

export const queryKeys = {
  dashboardSummary: ["dashboard", "summary"] as const,
  dashboardActivity: ["dashboard", "activity"] as const,
  dashboardWeekly: ["dashboard", "weekly"] as const,
  receipts: ["receipts"] as const,
  reconciliation: ["reconciliation"] as const,
  accountantCompanies: ["accountant", "companies"] as const,
  monthlyClose: (companyId: string, year: number, month: number) =>
    ["accountant", "monthly-close", companyId, year, month] as const,
  referrals: ["accountant", "referrals"] as const,
};
