import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle, Check, CircleDashed, Clock, Download, FileText,
  Landmark, ShieldAlert, X, ZoomIn, ZoomOut,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ReceiptStatusBadge, ToneBadge, type Tone } from "@/components/shared/status-badge";
import { ConfirmDialog } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useSetReceiptAuditFeedback, useSetReceiptStatus } from "@/hooks/use-receipts";
import { cn } from "@/lib/utils";
import { receiptService } from "@/services";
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
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const navigate = useNavigate();
  const mutation = useSetReceiptStatus();
  const feedbackMutation = useSetReceiptAuditFeedback();
  const a = receipt.analysis;
  const automaticDecision = receipt.auditStatus === "aprovado" || receipt.auditStatus === "fraude" || receipt.auditStatus === "rejeitado";
  const vetoReason = receipt.auditSignals?.find((signal) => signal.veto === true)?.evidencia
    ?? (receipt.auditStatus === "fraude" ? "O score de risco ultrapassou o limite automático de segurança." : null);
  // The backend audit certificate stores an authenticity score (100 minus penalties).
  const authenticity = a.riskScore === null ? null : Math.max(0, Math.min(100, a.riskScore));
  const authenticityTone: Tone = authenticity === null ? "neutral"
    : receipt.auditStatus === "aprovado" ? "success"
      : authenticity >= 85 ? "success" : authenticity >= 70 ? "warning" : "danger";
  const authenticityBar = authenticityTone === "success" ? "bg-success"
    : authenticityTone === "warning" ? "bg-warning" : "bg-danger";

  useEffect(() => {
    let cancelled = false;
    setSignedUrl(null);
    if (!receipt.filePath) { setFileLoading(false); return; }
    setFileLoading(true);
    void receiptService.getSignedUrl(receipt.filePath)
      .then((url) => { if (!cancelled) setSignedUrl(url); })
      .catch((error) => {
        if (!cancelled) toast.error(error instanceof Error ? error.message : "Não foi possível abrir o ficheiro.");
      })
      .finally(() => { if (!cancelled) setFileLoading(false); });
    return () => { cancelled = true; };
  }, [receipt.id, receipt.filePath]);

  const apply = (status: ReceiptStatus) => {
    mutation.mutate({ id: receipt.id, status }, { onSuccess: onClose });
  };

  const details: [string, string][] = [
    ["Integridade do ficheiro", a.checks[0]?.value ?? "Ainda não analisado"],
    ["Hash SHA-256", a.sha256],
    ["Metadados PDF", a.pdfMetadata],
    ["Software de criação", a.pdfProducer],
    ["Data de criação", a.createdAt],
    ["Data de modificação", a.modifiedAt],
    ["IBAN de destino", a.destinationIban],
    ["Banco de destino", a.destinationBank],
    ["Destinatário (PDF)", receipt.beneficiaryName ?? "Não identificado no PDF"],
    ["Ordenante (PDF)", receipt.receiptPayerName ?? (receipt.bank === "MCX" ? "Não informado pelo banco (MCX)" : "Não identificado no PDF")],
    ["Enviado via WhatsApp por", receipt.whatsappSenderName ?? "Nome de perfil não disponível"],
    ["Valor transferido", receipt.amount > 0 ? formatKz(receipt.amount) : "Por extrair"],
    ["Referência da transação", receipt.reference],
    ["Natureza do pagamento", receipt.paymentNature === "produto" ? "Produto · PGC 71" : receipt.paymentNature === "servico" ? "Serviço · PGC 72" : receipt.paymentNature === "outro" ? "Outro" : receipt.awaitingClassification ? "A aguardar classificação" : "Não classificado"],
    ["Ordenante é organização", receipt.isOrganization ? "Sim" : "Não identificado como organização"],
    ["Verificação de duplicados", a.duplicateCheck],
    ["Correspondência com extrato", a.bankMatch],
  ];

  return (
    <>
      <SheetHeader className="space-y-1 border-b px-6 py-4 pr-12 text-left">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle className="text-lg">Comprovativo {receipt.reference}</SheetTitle>
          {receipt.auditStatus === "aprovado" ? (
            <ToneBadge tone="success" icon={Check}>Aprovado Automaticamente</ToneBadge>
          ) : receipt.auditStatus === "fraude" ? (
            <ToneBadge tone="danger" icon={ShieldAlert}>Rejeitado Automaticamente (Fraude)</ToneBadge>
          ) : receipt.auditStatus === "rejeitado" ? (
            <ToneBadge tone="danger" icon={X}>Rejeitado Automaticamente</ToneBadge>
          ) : receipt.auditStatus === "talao_antigo" ? (
            <ToneBadge tone="warning" icon={Clock}>Atenção: Talão Antigo</ToneBadge>
          ) : receipt.auditStatus === "revisao_manual" ? (
            <ToneBadge tone="warning" icon={AlertTriangle}>Revisão Manual</ToneBadge>
          ) : <ReceiptStatusBadge status={receipt.status} />}
        </div>
        <SheetDescription>
          {receipt.customerName} · {receipt.channel} · {formatDateTime(receipt.receivedAt)}
        </SheetDescription>
        {receipt.auditStatus === "fraude" && (
          <p className="px-6 text-xs font-medium text-danger" role="alert">
            Motivo exacto do veto: {vetoReason}
          </p>
        )}
      </SheetHeader>

      <div className="grid flex-1 gap-6 overflow-y-auto bg-background p-6 lg:grid-cols-2">
        <section aria-labelledby="doc-title" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 id="doc-title" className="text-sm font-semibold text-foreground">Comprovativo Original</h3>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" className="size-8" disabled={zoom <= 70} onClick={() => setZoom((z) => z - 15)} aria-label="Reduzir">
                <ZoomOut className="size-4" aria-hidden />
              </Button>
              <span className="tnum w-12 text-center text-xs text-muted-foreground">{zoom}%</span>
              <Button variant="outline" size="icon" className="size-8" disabled={zoom >= 160} onClick={() => setZoom((z) => z + 15)} aria-label="Ampliar">
                <ZoomIn className="size-4" aria-hidden />
              </Button>
              <Button variant="outline" size="sm" className="ml-1 h-8" disabled={!signedUrl} onClick={() => {
                if (signedUrl) window.open(signedUrl, "_blank", "noopener,noreferrer");
              }}>
                <Download className="size-4" aria-hidden /> Abrir original
              </Button>
            </div>
          </div>

          <div className="flex min-h-[420px] items-center justify-center overflow-auto rounded-xl border bg-muted p-4">
            {fileLoading ? (
              <p className="text-sm text-muted-foreground">A obter acesso seguro ao documento…</p>
            ) : signedUrl && receipt.mimeType?.startsWith("image/") ? (
              <img src={signedUrl} alt={receipt.fileName} className="max-h-[520px] max-w-full origin-center object-contain" style={{ transform: `scale(${zoom / 100})` }} />
            ) : signedUrl && receipt.mimeType === "application/pdf" ? (
              <iframe src={signedUrl} title={receipt.fileName} className="h-[520px] w-full rounded-md bg-card" />
            ) : (
              <div className="max-w-sm text-center">
                <FileText className="mx-auto size-10 text-muted-foreground" aria-hidden />
                <p className="mt-3 text-sm font-medium text-foreground">Documento original indisponível</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  O ficheiro será apresentado aqui quando o backend o guardar no bucket privado.
                </p>
              </div>
            )}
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
              <dt className="text-xs text-muted-foreground">Tipo de ficheiro</dt>
              <dd>{receipt.mimeType ?? "Não identificado"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Enviado por</dt>
              <dd className="tnum">{receipt.customerPhone || "Não identificado"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Canal</dt>
              <dd>{receipt.channel}</dd>
            </div>
          </dl>
        </section>

        <section aria-labelledby="xray-title" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 id="xray-title" className="text-sm font-semibold text-foreground">Raio-X de Fraude</h3>
            <ToneBadge tone={authenticity === null ? "neutral" : authenticityTone}>{authenticity === null ? "Aguardando auditoria" : "Análise registada"}</ToneBadge>
          </div>

          <div className="rounded-xl border bg-card p-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-xs text-muted-foreground">Score de Autenticidade</p>
                <p className="tnum mt-1 text-3xl font-semibold text-foreground">
                  {authenticity === null ? "—" : authenticity}
                  <span className="text-base font-normal text-muted-foreground">{authenticity === null ? "" : " / 100"}</span>
                </p>
              </div>
              <ToneBadge tone={authenticityTone}>{receipt.auditStatus === "aprovado" ? "Aprovado Automaticamente" : authenticity === null ? "Não calculado" : authenticity >= 85 ? "Autenticidade elevada" : authenticity >= 70 ? "Revisão necessária" : "Baixa autenticidade"}</ToneBadge>
            </div>
            {receipt.auditStatus === "aprovado" && (
              <p className="mt-3 rounded-md border border-success/30 bg-success/5 p-3 text-xs text-foreground">
                Aprovado automaticamente após filtro documental, extracção e auditoria forense. A conciliação contabilística é uma etapa posterior e não bloqueia a aprovação documental.
              </p>
            )}
            {authenticity !== null && (
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`Autenticidade ${authenticity} em 100`}>
                <div className={cn("h-full rounded-full", authenticityBar)} style={{ width: `${authenticity}%` }} />
              </div>
            )}
          </div>

          <div className="rounded-xl border bg-card">
            <p className="border-b px-4 py-3 text-sm font-semibold">Estado da auditoria</p>
            {a.checks.length ? (
              <ul className="divide-y">
                {a.checks.map((c) => {
                  const info = CHECK[c.state];
                  return (
                    <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span className="text-muted-foreground">{c.label}</span>
                      <ToneBadge tone={info.tone} icon={info.icon} className="whitespace-normal text-right">{c.value}</ToneBadge>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-4 py-4 text-sm text-muted-foreground">O motor de auditoria ainda não registou verificações para este ficheiro.</p>
            )}
          </div>


          <div className="rounded-xl border bg-card">
            <p className="border-b px-4 py-3 text-sm font-semibold">Pareceres do motor forense</p>
            {receipt.auditSignals?.length ? (
              <ul className="divide-y">
                {receipt.auditSignals.map((signal) => (
                  <li key={signal.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">{signal.id.replaceAll("_", " ")}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{signal.evidencia}</p>
                    </div>
                    <ToneBadge tone={signal.passou ? "success" : signal.veto ? "danger" : signal.peso === 0 ? "neutral" : "warning"}>
                      {signal.peso === 0 ? "Não executado" : signal.passou ? "Passou" : signal.veto ? "Veto" : "Atenção"}
                    </ToneBadge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-4 text-sm text-muted-foreground">Ainda não existem sinais forenses detalhados para este documento.</p>
            )}
            {receipt.auditFeedback && (
              <p className="border-t px-4 py-3 text-xs text-muted-foreground">
                Feedback humano registado: {receipt.auditFeedback === "confirmado_real" ? "Confirmado Autêntico" : "Confirmado Fraude"}
              </p>
            )}
          </div>

          <dl className="divide-y rounded-xl border bg-card text-sm">
            {details.map(([label, value]) => (
              <div key={label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-4 py-2.5">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="tnum break-all text-right font-medium text-foreground">{value || "Não disponível"}</dd>
              </div>
            ))}
          </dl>

          <div className="rounded-xl border bg-card p-4">
            <p className="text-sm font-semibold">Etapas da verificação</p>
            {a.stages.length ? (
              <ol className="mt-3 space-y-3">
                {a.stages.map((stage) => (
                  <li key={stage.label} className="flex items-start gap-3 text-sm">
                    <span className={cn(
                      "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full",
                      stage.state === "concluido" && "bg-success-soft text-success",
                      stage.state === "em_curso" && "bg-info-soft text-info",
                      stage.state === "pendente" && "bg-muted text-muted-foreground",
                    )}>
                      {stage.state === "concluido" ? <Check className="size-3" aria-hidden /> : <CircleDashed className="size-3" aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1 text-foreground">{stage.label}</span>
                    <span className="tnum text-xs text-muted-foreground">
                      {stage.at ? formatTime(stage.at) : stage.state === "em_curso" ? "Em curso" : "Pendente"}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">Sem etapas registadas até ao momento.</p>
            )}
          </div>

          <p className="text-xs text-muted-foreground">
            A análise técnica de um PDF não confirma, por si só, a entrada do dinheiro. A confirmação financeira depende da correspondência com um movimento bancário fiável.
          </p>
        </section>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-card px-6 py-4">
        <Button variant="ghost" className="mr-auto" onClick={() => {
          onClose();
          void navigate({ to: "/app/reconciliation", search: { q: receipt.reference } });
        }}>
          <Landmark className="size-4" aria-hidden /> Ver Extrato Correspondente
        </Button>
        <Button variant="outline" disabled={feedbackMutation.isPending || mutation.isPending}
          onClick={() => feedbackMutation.mutate({ id: receipt.id, feedback: "confirmado_real" })}>
          <Check className="size-4" aria-hidden /> Confirmar Autêntico
        </Button>
        <Button variant="outline" disabled={feedbackMutation.isPending || mutation.isPending}
          onClick={() => feedbackMutation.mutate({ id: receipt.id, feedback: "confirmado_fraude" })}>
          <ShieldAlert className="size-4" aria-hidden /> Confirmar Fraude
        </Button>
        {!automaticDecision && (
          <>
            <Button variant="outline" disabled={mutation.isPending} onClick={() => setPending("rejeitado")}>
              <X className="size-4" aria-hidden /> Rejeitar Comprovativo
            </Button>
            <Button variant="outline" disabled={mutation.isPending} onClick={() => apply("suspeito")}>
              <AlertTriangle className="size-4" aria-hidden /> Marcar como Suspeito
            </Button>
            <Button disabled={mutation.isPending} onClick={() => setPending("confirmado")}>
              <Check className="size-4" aria-hidden /> Aprovar Comprovativo
            </Button>
          </>
        )}
      </div>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending === "rejeitado" ? "Rejeitar este comprovativo?" : "Aprovar este comprovativo?"}
        description={pending === "rejeitado"
          ? `O comprovativo ${receipt.reference} de ${formatKz(receipt.amount)} ficará marcado como rejeitado.`
          : receipt.amount > 0
            ? `Confirme que verificou o pagamento de ${formatKz(receipt.amount)}. Esta decisão regista uma validação interna e não substitui a confirmação no extrato bancário.`
            : "O montante ainda não foi extraído. Confirme o valor no documento e no extrato bancário antes de aprovar."}
        confirmLabel={pending === "rejeitado" ? "Rejeitar" : "Aprovar"}
        destructive={pending === "rejeitado"}
        onConfirm={() => { if (pending) apply(pending); setPending(null); }}
      />
    </>
  );
}
