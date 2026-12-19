import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  Check,
  CircleDashed,
  Clock,
  Download,
  FileText,
  Landmark,
  ShieldAlert,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/shared/brand-logo";
import { ReceiptStatusBadge, riskInfo, ToneBadge, type Tone } from "@/components/shared/status-badge";
import { ConfirmDialog, DemoNotice } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { BANKS, METHOD_LABEL } from "@/data/mock/banks";
import { useSetReceiptStatus } from "@/hooks/use-receipts";
import { cn } from "@/lib/utils";
import { exportService } from "@/services";
import type { CheckState, Receipt, ReceiptStatus } from "@/types";
import { formatDateTime, formatKz, formatTime } from "@/utils/format";

const CHECK: Record<CheckState, { tone: Tone; icon: typeof Check }> = {
  ok: { tone: "success", icon: Check },
  atencao: { tone: "warning", icon: AlertTriangle },
  alerta: { tone: "danger", icon: ShieldAlert },
  pendente: { tone: "neutral", icon: Clock },
};

interface ReceiptDrawerProps {
  receipt: Receipt | null;
  onClose: () => void;
}

export function ReceiptDrawer({ receipt, onClose }: ReceiptDrawerProps) {
  return (
    <Sheet open={receipt !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-5xl">
        {receipt && <DrawerBody receipt={receipt} onClose={onClose} />}
      </SheetContent>
    </Sheet>
  );
}

function DrawerBody({ receipt, onClose }: { receipt: Receipt; onClose: () => void }) {
  const [zoom, setZoom] = useState(100);
  const [pending, setPending] = useState<ReceiptStatus | null>(null);
  const navigate = useNavigate();
  const mutation = useSetReceiptStatus();
  const a = receipt.analysis;
  const risk = riskInfo(a.riskScore);

  const apply = (status: ReceiptStatus) => {
    mutation.mutate({ id: receipt.id, status }, { onSuccess: onClose });
  };

  const details: [string, string][] = [
    ["Integridade do ficheiro", a.checks[0]?.value ?? "—"],
    ["Hash SHA-256", a.sha256],
    ["Metadados PDF", a.pdfMetadata],
    ["Software de criação", a.pdfProducer],
    ["Data de criação", formatDateTime(a.createdAt)],
    ["Data de modificação", formatDateTime(a.modifiedAt)],
    ["IBAN de destino", a.destinationIban],
    ["Banco de destino", a.destinationBank],
    ["Nome do ordenante", receipt.customerName],
    ["Valor transferido", formatKz(receipt.amount)],
    ["Referência da transação", receipt.reference],
    ["Verificação de duplicados", a.duplicateCheck],
    ["Correspondência com extrato", a.bankMatch],
  ];

  return (
    <>
      <SheetHeader className="space-y-1 border-b px-6 py-4 pr-12 text-left">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle className="text-lg">Comprovativo {receipt.reference}</SheetTitle>
          <ReceiptStatusBadge status={receipt.status} />
        </div>
        <SheetDescription>
          {receipt.customerName} · {receipt.channel} · {formatDateTime(receipt.receivedAt)}
        </SheetDescription>
      </SheetHeader>

      <div className="grid flex-1 gap-6 overflow-y-auto bg-background p-6 lg:grid-cols-2">
        {/* Coluna esquerda: documento */}
        <section aria-labelledby="doc-title" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 id="doc-title" className="text-sm font-semibold text-foreground">
              Comprovativo Original
            </h3>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" className="size-8" disabled={zoom <= 70} onClick={() => setZoom((z) => z - 15)} aria-label="Reduzir">
                <ZoomOut className="size-4" aria-hidden />
              </Button>
              <span className="tnum w-12 text-center text-xs text-muted-foreground">{zoom}%</span>
              <Button variant="outline" size="icon" className="size-8" disabled={zoom >= 160} onClick={() => setZoom((z) => z + 15)} aria-label="Ampliar">
                <ZoomIn className="size-4" aria-hidden />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="ml-1 h-8"
                onClick={() => {
                  const name = exportService.downloadReceiptPdf(receipt);
                  toast.success("PDF de demonstração descarregado", { description: name });
                }}
              >
                <Download className="size-4" aria-hidden />
                Descarregar
              </Button>
            </div>
          </div>

          <div className="h-[420px] overflow-auto rounded-xl border bg-muted p-4">
            <div
              className="relative mx-auto origin-top overflow-hidden rounded-md border bg-card p-6 shadow-card"
              style={{ width: `${zoom * 3.2}px`, fontSize: `${zoom / 100}rem` }}
            >
              <span className="pointer-events-none absolute inset-0 grid place-items-center">
                <span className="-rotate-[24deg] text-[2.2em] font-bold uppercase tracking-widest text-muted-foreground/15">
                  Demonstração
                </span>
              </span>
              <div className="flex items-center justify-between border-b pb-3">
                <p className="text-[0.8em] font-semibold text-foreground">{BANKS[receipt.bank].name}</p>
                <BrandLogo size="sm" showWordmark={false} />
              </div>
              <p className="mt-4 text-[0.62em] uppercase tracking-wider text-muted-foreground">
                Comprovativo de operação
              </p>
              <p className="tnum mt-1 text-[1.5em] font-semibold text-foreground">{formatKz(receipt.amount)}</p>
              <dl className="mt-4 space-y-2 text-[0.72em]">
                {[
                  ["Ordenante", receipt.customerName],
                  ["Beneficiário", "Restaurante Kamba, Lda."],
                  ["IBAN de destino", a.destinationIban],
                  ["N.º da operação", receipt.reference],
                  ["Tipo", METHOD_LABEL[receipt.method]],
                  ["Data / Hora", formatDateTime(receipt.receivedAt)],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3 border-b border-dashed pb-1.5">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="tnum text-right font-medium text-foreground">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4 text-sm">
            <div className="col-span-2 flex items-center gap-2">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate font-medium text-foreground">{receipt.fileName}</span>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Data de receção</dt>
              <dd className="tnum">{formatDateTime(receipt.receivedAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Tamanho</dt>
              <dd className="tnum">{receipt.fileSizeKb} KB · PDF · 1 página</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Enviado por</dt>
              <dd className="tnum">{receipt.customerPhone}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Canal</dt>
              <dd>WhatsApp</dd>
            </div>
          </dl>
        </section>

        {/* Coluna direita: auditoria */}
        <section aria-labelledby="xray-title" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 id="xray-title" className="text-sm font-semibold text-foreground">
              Raio-X de Fraude
            </h3>
            <ToneBadge tone="info">Análise simulada</ToneBadge>
          </div>

          <div className="rounded-xl border bg-card p-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-xs text-muted-foreground">Pontuação de risco (simulada)</p>
                <p className="tnum mt-1 text-3xl font-semibold text-foreground">
                  {a.riskScore}
                  <span className="text-base font-normal text-muted-foreground"> / 100</span>
                </p>
              </div>
              <ToneBadge tone={risk.tone}>Risco {risk.label}</ToneBadge>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`Risco ${a.riskScore} em 100`}>
              <div className={cn("h-full rounded-full", risk.bar)} style={{ width: `${a.riskScore}%` }} />
            </div>
          </div>

          <div className="rounded-xl border bg-card">
            <p className="border-b px-4 py-3 text-sm font-semibold">Estado da auditoria</p>
            <ul className="divide-y">
              {a.checks.map((c) => {
                const info = CHECK[c.state];
                return (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="text-muted-foreground">{c.label}</span>
                    <ToneBadge tone={info.tone} icon={info.icon} className="whitespace-normal text-right">
                      {c.value}
                    </ToneBadge>
                  </li>
                );
              })}
            </ul>
          </div>

          <dl className="divide-y rounded-xl border bg-card text-sm">
            {details.map(([label, value]) => (
              <div key={label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-4 py-2.5">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="tnum break-all text-right font-medium text-foreground">{value}</dd>
              </div>
            ))}
          </dl>

          <div className="rounded-xl border bg-card p-4">
            <p className="text-sm font-semibold">Etapas da verificação</p>
            <ol className="mt-3 space-y-3">
              {a.stages.map((s) => (
                <li key={s.label} className="flex items-start gap-3 text-sm">
                  <span
                    className={cn(
                      "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full",
                      s.state === "concluido" && "bg-success-soft text-success",
                      s.state === "em_curso" && "bg-info-soft text-info",
                      s.state === "pendente" && "bg-muted text-muted-foreground",
                    )}
                  >
                    {s.state === "concluido" ? (
                      <Check className="size-3" aria-hidden />
                    ) : (
                      <CircleDashed className="size-3" aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 text-foreground">{s.label}</span>
                  <span className="tnum text-xs text-muted-foreground">
                    {s.at ? formatTime(s.at) : s.state === "em_curso" ? "Em curso" : "Pendente"}
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <DemoNotice>
            Todos os resultados são simulados. Nenhum banco foi consultado e a análise de metadados de
            um PDF, por si só, nunca constitui prova definitiva de fraude.
          </DemoNotice>
        </section>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-card px-6 py-4">
        <Button
          variant="ghost"
          className="mr-auto"
          onClick={() => {
            onClose();
            void navigate({ to: "/app/reconciliation", search: { q: receipt.reference } });
          }}
        >
          <Landmark className="size-4" aria-hidden />
          Ver Extrato Correspondente
        </Button>
        <Button variant="outline" disabled={mutation.isPending} onClick={() => setPending("rejeitado")}>
          <X className="size-4" aria-hidden />
          Rejeitar Comprovativo
        </Button>
        <Button variant="outline" disabled={mutation.isPending} onClick={() => apply("suspeito")}>
          <AlertTriangle className="size-4" aria-hidden />
          Marcar como Suspeito
        </Button>
        <Button disabled={mutation.isPending} onClick={() => setPending("confirmado")}>
          <Check className="size-4" aria-hidden />
          Aprovar Comprovativo
        </Button>
      </div>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending === "rejeitado" ? "Rejeitar este comprovativo?" : "Aprovar este comprovativo?"}
        description={
          pending === "rejeitado"
            ? `O comprovativo ${receipt.reference} de ${formatKz(receipt.amount)} ficará marcado como rejeitado.`
            : `Confirme que verificou o pagamento de ${formatKz(receipt.amount)}. A aprovação nesta demonstração não confirma o pagamento junto do banco.`
        }
        confirmLabel={pending === "rejeitado" ? "Rejeitar" : "Aprovar"}
        destructive={pending === "rejeitado"}
        onConfirm={() => {
          if (pending) apply(pending);
          setPending(null);
        }}
      />
    </>
  );
}
