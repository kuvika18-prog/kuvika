import type { LucideIcon } from "lucide-react";
import { AlertTriangle, Check, Clock, HelpCircle, Link2, ShieldAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import type { ReceiptStatus, ReconciliationStatus } from "@/types";
import { cn } from "@/lib/utils";
import { riskLevel } from "@/utils/reconciliation";

export type Tone = "success" | "danger" | "warning" | "info" | "neutral";

export const TONE_CLASS: Record<Tone, string> = {
  success: "bg-success-soft text-success-strong",
  danger: "bg-danger-soft text-danger-strong",
  warning: "bg-warning-soft text-warning-strong",
  info: "bg-info-soft text-info-strong",
  neutral: "bg-muted text-muted-foreground",
};

export const TONE_ICON_CLASS: Record<Tone, string> = {
  success: "bg-success-soft text-success",
  danger: "bg-danger-soft text-danger",
  warning: "bg-warning-soft text-warning-strong",
  info: "bg-info-soft text-info",
  neutral: "bg-muted text-muted-foreground",
};

interface ToneBadgeProps {
  tone: Tone;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
}

export function ToneBadge({ tone, icon: Icon, children, className }: ToneBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
        TONE_CLASS[tone],
        className,
      )}
    >
      {Icon && <Icon className="size-3" aria-hidden />}
      {children}
    </span>
  );
}

export const RECEIPT_STATUS: Record<ReceiptStatus | "aprovado", { label: string; tone: Tone; icon: LucideIcon }> = {
  aprovado: { label: "Aprovado Automaticamente", tone: "success", icon: Check },
  confirmado: { label: "Confirmado", tone: "success", icon: Check },
  suspeito: { label: "Suspeito", tone: "warning", icon: AlertTriangle },
  fraude: { label: "Fraude Detetada", tone: "danger", icon: ShieldAlert },
  pendente: { label: "Pendente", tone: "neutral", icon: Clock },
  rejeitado: { label: "Rejeitado", tone: "danger", icon: X },
  duplicate: { label: "Duplicado", tone: "neutral", icon: HelpCircle },
};

const UNKNOWN_RECEIPT_STATUS = { label: "Estado não reconhecido", tone: "neutral" as Tone, icon: HelpCircle };
const UNKNOWN_RECONCILIATION_STATUS = { label: "Estado não reconhecido", tone: "neutral" as Tone, icon: HelpCircle };

export function ReceiptStatusBadge({ status }: { status: ReceiptStatus }) {
  const s = RECEIPT_STATUS[status] ?? UNKNOWN_RECEIPT_STATUS;
  return (
    <ToneBadge tone={s.tone} icon={s.icon}>
      {s.label}
    </ToneBadge>
  );
}

export const RECONCILIATION_STATUS: Record<
  ReconciliationStatus,
  { label: string; tone: Tone; icon: LucideIcon }
> = {
  por_conciliar: { label: "Por conciliar", tone: "neutral", icon: Clock },
  awaiting_statement: { label: "A aguardar extrato", tone: "neutral", icon: Clock },
  conciliado: { label: "Conciliado", tone: "success", icon: Check },
  parcial: { label: "Correspondência Parcial", tone: "info", icon: Link2 },
  nao_encontrado: { label: "Não Encontrado", tone: "warning", icon: HelpCircle },
  divergencia: { label: "Divergência", tone: "danger", icon: AlertTriangle },
};

export function ReconciliationStatusBadge({ status }: { status: ReconciliationStatus }) {
  const s = RECONCILIATION_STATUS[status] ?? UNKNOWN_RECONCILIATION_STATUS;
  return (
    <ToneBadge tone={s.tone} icon={s.icon}>
      {s.label}
    </ToneBadge>
  );
}

const RISK: Record<ReturnType<typeof riskLevel>, { label: string; tone: Tone; bar: string }> = {
  baixo: { label: "Baixo", tone: "success", bar: "bg-success" },
  medio: { label: "Médio", tone: "warning", bar: "bg-warning" },
  alto: { label: "Alto", tone: "danger", bar: "bg-danger" },
};

export function riskInfo(score: number) {
  return RISK[riskLevel(score)];
}

export function RiskBadge({ score }: { score: number }) {
  const r = riskInfo(score);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span className={cn("block h-full rounded-full", r.bar)} style={{ width: `${score}%` }} />
      </span>
      <span className="tnum text-xs text-muted-foreground">
        {score} · {r.label}
      </span>
    </span>
  );
}
