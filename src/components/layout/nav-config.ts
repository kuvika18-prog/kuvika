import type { LucideIcon } from "lucide-react";
import {
  Building2,
  Calculator,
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
  { to: "/accountant", label: "Portal do Contabilista", crumb: "Portal do Contabilista", icon: Calculator },
] as const satisfies readonly NavItem[];

interface NavItem {
  to: string;
  label: string;
  crumb: string;
  icon: LucideIcon;
}
