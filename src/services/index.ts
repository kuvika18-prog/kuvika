import {
  supabaseAccountantService, supabaseAuthService, supabaseCompanyService,
  supabaseDashboardService, supabaseExportService, supabaseReceiptService,
  supabaseReconciliationService, supabaseWhatsAppService,
} from "./supabase";

export const authService = supabaseAuthService;
export const dashboardService = supabaseDashboardService;
export const receiptService = supabaseReceiptService;
export const reconciliationService = supabaseReconciliationService;
export const whatsappService = supabaseWhatsAppService;
export const companyService = supabaseCompanyService;
export const accountantService = supabaseAccountantService;
export const exportService = supabaseExportService;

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
