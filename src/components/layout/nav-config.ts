import type { LucideIcon } from "lucide-react";
import {
  Building2,
  Calculator,
  FileText,
  FileSpreadsheet,
  Landmark,
  Handshake,
  LayoutDashboard,
  MessageCircle,
  Settings,
  UserCircle,
} from "lucide-react";

export const BUSINESS_NAV = [
  { to: "/app/dashboard", label: "Visão Geral", crumb: "Painel Principal", icon: LayoutDashboard },
  { to: "/app/receipts", label: "Comprovativos", crumb: "Comprovativos", icon: FileText },
  { to: "/app/history", label: "Histórico", crumb: "Histórico", icon: FileText },
  { to: "/app/reconciliation", label: "Conciliação Bancária", crumb: "Conciliação Bancária", icon: Landmark },
  { to: "/app/whatsapp", label: "Conexão WhatsApp", crumb: "Conexão WhatsApp", icon: MessageCircle },
  { to: "/app/settings", label: "Configurações", crumb: "Configurações", icon: Settings },
] as const satisfies readonly NavItem[];

export const ACCOUNTANT_NAV = [
  { to: "/accountant", section: "fiscal", label: "Painel Fiscal & AGT", crumb: "Painel Fiscal & AGT", icon: Calculator },
  { to: "/accountant", section: "companies", label: "Empresas & PGC", crumb: "Empresas & PGC", icon: Building2 },
  { to: "/accountant", section: "reconciliation", label: "Conciliação & Retenção", crumb: "Conciliação & Retenção", icon: Landmark },
  { to: "/accountant", section: "requests", label: "Pendências & Cobrança", crumb: "Pendências & Cobrança", icon: MessageCircle },
  { to: "/accountant", section: "spreadsheet", label: "Planilha de Comprovativos", crumb: "Planilha de Comprovativos", icon: FileSpreadsheet },
  { to: "/accountant", section: "reports", label: "Fecho & Relatórios", crumb: "Fecho & Relatórios", icon: FileText },
  { to: "/accountant", section: "partner", label: "Parceria & Comissões", crumb: "Parceria & Comissões", icon: Handshake },
  { to: "/accountant", section: "settings", label: "Configurações", crumb: "Configurações", icon: UserCircle },
] as const satisfies readonly NavItem[];

interface NavItem {
  to: string;
  label: string;
  crumb: string;
  icon: LucideIcon;
  section?: string;
}
