import type { LucideIcon } from "lucide-react";
import {
  Building2,
  FileSpreadsheet,
  FileText,
  Gift,
  Landmark,
  LayoutDashboard,
  MessageCircle,
  Settings,
} from "lucide-react";

export const BUSINESS_NAV = [
  { to: "/app/dashboard", label: "Visão Geral", crumb: "Painel Principal", icon: LayoutDashboard },
  { to: "/app/receipts", label: "Comprovativos", crumb: "Comprovativos", icon: FileText },
  { to: "/app/reconciliation", label: "Conciliação Bancária", crumb: "Conciliação Bancária", icon: Landmark },
  { to: "/app/whatsapp", label: "Conexão WhatsApp", crumb: "Conexão WhatsApp", icon: MessageCircle },
  { to: "/app/settings", label: "Configurações", crumb: "Configurações", icon: Settings },
] as const satisfies readonly NavItem[];

export const ACCOUNTANT_NAV = [
  { to: "/accountant/companies", label: "Minhas Empresas", crumb: "Minhas Empresas", icon: Building2 },
  { to: "/accountant/monthly-close", label: "Fecho Mensal & Exportação", crumb: "Fecho Mensal", icon: FileSpreadsheet },
  { to: "/accountant/requests", label: "Pendências & Solicitações", crumb: "Pendências", icon: FileText },\n  { to: "/accountant/referrals", label: "Indicações & Ganhos", crumb: "Indicações & Ganhos", icon: Gift },
] as const satisfies readonly NavItem[];

interface NavItem {
  to: string;
  label: string;
  crumb: string;
  icon: LucideIcon;
}
