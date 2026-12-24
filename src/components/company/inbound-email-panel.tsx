import { useCallback, useEffect, useMemo, useState } from "react";
import { Clipboard, FileText, Mail, Pause, Play, RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/shared/ui-blocks";

type Integration = {
  inbound_email_address: string | null;
  integration_status: string;
};

type ForwardingVerification = {
  provider: string;
  sender_email: string;
  email_subject: string;
  confirmation_url: string;
  expires_at: string;
};

function isAllowedGoogleConfirmationUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ["mail.google.com", "mail-settings.google.com"].includes(url.hostname);
  } catch {
    return false;
  }
}

type EmailLog = {
  id: string;
  company_id: string;
  email_id: string;
  sender_email: string | null;
  email_subject: string | null;
  processing_status: string;
  total_attachments_pdf: number;
  valid_proofs_count: number;
  rejected_proofs_count: number;
  duplicate_proofs_count: number;
  ignored_non_financial_count: number;
  inconclusive_count: number;
  pdf_found_count: number;
  approved_count: number;
  rejected_count: number;
  duplicate_count: number;
  quota_exceeded_count: number;
  review_required_count: number;
  failed_count: number;
  received_at: string;
};

type Attachment = {
  id: string;
  company_id: string;
  email_id: string;
  file_name: string;
  processing_status: string;
  file_path: string | null;
  last_error: string | null;
  receipt_id: string | null;
  created_at: string;
};

const statusLabels: Record<string, string> = {
  active: "Activa",
  paused: "Pausada",
  queued: "Na fila",
  processing: "Em processamento",
  approved: "Aprovado",
  aprovado: "Aprovado",
  confirmado: "Confirmado",
  rejected: "Rejeitado",
  duplicate: "Duplicado",
  quota_exceeded: "Limite atingido",
  review_required: "Revisão necessária",
  failed: "Falhou",
  ingesting: "A guardar PDF",
  no_pdf: "Sem PDF",
  processed: "Processado",
  partially_processed: "Parcialmente processado",
  ignored_no_payment_proof: "Sem comprovativo financeiro",
  inconclusive: "Documento inconclusivo",
  ignored_non_financial: "Ignorado — não financeiro",
};

function statusClass(status: string) {
  if (["active", "approved", "aprovado", "confirmado", "processed"].includes(status)) return "text-emerald-700 bg-emerald-50";
  if (["rejected", "failed", "quota_exceeded"].includes(status)) return "text-red-700 bg-red-50";
  if (["duplicate", "review_required", "paused", "inconclusive", "partially_processed"].includes(status)) return "text-amber-700 bg-amber-50";
  return "text-slate-700 bg-slate-100";
}

export function InboundEmailPanel({ companyId }: { companyId: string }) {
  const [integration, setIntegration] = useState<Integration | null>(null);
  const [verification, setVerification] = useState<ForwardingVerification | null>(null);
  const [logs, setLogs] = useState<EmailLog[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    const [logResult, attachmentResult] = await Promise.all([
      supabase.from("inbound_email_logs")
        .select("id,company_id,email_id,sender_email,email_subject,processing_status,total_attachments_pdf,valid_proofs_count,rejected_proofs_count,duplicate_proofs_count,ignored_non_financial_count,inconclusive_count,pdf_found_count,approved_count,rejected_count,duplicate_count,quota_exceeded_count,review_required_count,failed_count,received_at")
        .eq("company_id", companyId).order("received_at", { ascending: false }).limit(30),
      supabase.from("inbound_email_attachments")
        .select("id,company_id,email_id,file_name,processing_status,file_path,last_error,receipt_id,created_at")
        .eq("company_id", companyId).order("created_at", { ascending: false }).limit(100),
    ]);
    if (logResult.error) throw logResult.error;
    if (attachmentResult.error) throw attachmentResult.error;
    setLogs((logResult.data ?? []) as EmailLog[]);
    setAttachments((attachmentResult.data ?? []) as Attachment[]);
  }, [companyId]);

  const loadVerification = useCallback(async () => {
    const { data, error } = await supabase.rpc("get_company_inbound_email_verification", {
      p_company_id: companyId,
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    setVerification((row as ForwardingVerification | undefined) ?? null);
  }, [companyId]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.from("company_email_integrations")
        .select("inbound_email_address,integration_status")
        .eq("company_id", companyId).maybeSingle();
      if (error) throw error;
      if (data) {
        setIntegration(data as Integration);
      } else {
        const { data: created, error: createError } = await supabase.rpc("set_company_inbound_email", {
          p_company_id: companyId,
          p_enabled: false,
        }).single();
        if (createError) throw createError;
        setIntegration({
          inbound_email_address: created.inbound_email_address,
          integration_status: created.integration_status,
        });
      }
      await loadHistory();
      await loadVerification();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar a recepção por e-mail.");
    } finally {
      setLoading(false);
    }
  }, [companyId, loadHistory, loadVerification]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const channel = supabase.channel(`inbound-email-${companyId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "inbound_email_logs", filter: `company_id=eq.${companyId}` }, () => {
        void loadHistory().catch(() => undefined);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "inbound_email_attachments", filter: `company_id=eq.${companyId}` }, () => {
        void loadHistory().catch(() => undefined);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [companyId, loadHistory]);

  const changeStatus = async (enabled: boolean) => {
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc("set_company_inbound_email", {
        p_company_id: companyId,
        p_enabled: enabled,
      }).single();
      if (error) throw error;
      setIntegration({
        inbound_email_address: data.inbound_email_address,
        integration_status: data.integration_status,
      });
      toast.success(enabled ? "Recepção por e-mail activada." : "Recepção por e-mail pausada.");
      await loadHistory();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível alterar a recepção por e-mail.");
    } finally {
      setSaving(false);
    }
  };

  const copyAddress = async () => {
    if (!integration?.inbound_email_address) return;
    try {
      await navigator.clipboard.writeText(integration.inbound_email_address);
      toast.success("Endereço copiado.");
    } catch {
      toast.error("Não foi possível copiar o endereço.");
    }
  };

  const openPdf = async (attachment: Attachment) => {
    if (!attachment.file_path) return;
    setOpeningId(attachment.id);
    try {
      const { data, error } = await supabase.storage.from("kuvika-receipts")
        .createSignedUrl(attachment.file_path, 60);
      if (error) throw error;
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Sem autorização para abrir este PDF.");
    } finally {
      setOpeningId(null);
    }
  };

  const attachmentsByEmail = useMemo(() => {
    const map = new Map<string, Attachment[]>();
    for (const attachment of attachments) {
      const key = attachment.company_id + ":" + attachment.email_id;
      const current = map.get(key) ?? [];
      current.push(attachment);
      map.set(key, current);
    }
    return map;
  }, [attachments]);

  return (
    <Panel>
      <PanelHeader
        title="Recepção de comprovativos por e-mail"
        description="Um endereço exclusivo desta empresa. Os e-mails, PDFs e respectivos estados ficam isolados dos dados das outras empresas."
      />
      <div className="space-y-5 p-5">
        <div className="rounded-xl border bg-muted/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Mail className="size-5 text-primary" aria-hidden />
              <div>
                <p className="text-sm font-medium">Endereço exclusivo da empresa</p>
                <p className="text-xs text-muted-foreground">Envie os comprovativos PDF para este endereço.</p>
              </div>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(integration?.integration_status ?? "paused")}`}>
              {statusLabels[integration?.integration_status ?? "paused"] ?? "Pausada"}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-md bg-background px-3 py-2 text-sm">
              {loading ? "A carregar endereço…" : integration?.inbound_email_address ?? "Endereço indisponível"}
            </code>
            <Button size="sm" variant="outline" onClick={() => void copyAddress()} disabled={!integration?.inbound_email_address}>
              <Clipboard className="mr-2 size-4" aria-hidden /> Copiar
            </Button>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {integration?.integration_status === "active" ? (
              <Button size="sm" variant="outline" onClick={() => void changeStatus(false)} disabled={saving || loading}>
                <Pause className="mr-2 size-4" aria-hidden /> Pausar recepção
              </Button>
            ) : (
              <Button size="sm" onClick={() => void changeStatus(true)} disabled={saving || loading || !integration?.inbound_email_address}>
                <Play className="mr-2 size-4" aria-hidden /> Reactivar recepção
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => void load()} disabled={loading || saving}>
              <RefreshCw className="mr-2 size-4" aria-hidden /> Actualizar
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            {integration?.integration_status === "active"
              ? "A recepção está activa. Podes pausá-la a qualquer momento; a reactivação fica disponível enquanto o plano da empresa for elegível."
              : "A recepção está pausada. Podes reactivá-la quando quiseres. A elegibilidade e os limites do plano são verificados pelo Supabase no momento da activação."}
          </p>
        </div>

        <div className="rounded-xl border p-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-primary" aria-hidden />
            <h3 className="text-sm font-semibold">Como preparar o encaminhamento</h3>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Configure o encaminhamento no serviço de e-mail da empresa, usando exclusivamente o endereço Kuvika acima. Não partilhe este endereço publicamente.
          </p>
          <ol className="mt-3 list-inside list-decimal space-y-2 text-sm">
            <li><strong>Gmail / Google Workspace:</strong> abra Definições, escolha Ver todas as definições, entre em Encaminhamento e POP/IMAP e adicione o endereço Kuvika. Quando o Google enviar a mensagem de confirmação, o Kuvika apresentará o link nesta página para abertura manual.</li>
            <li><strong>Outlook:</strong> abra Definições, Correio, Encaminhamento, introduza o endereço Kuvika e guarde. Em contas Microsoft 365 empresariais, o administrador pode ter de autorizar o encaminhamento externo.</li>
            <li>Depois de concluir a configuração no fornecedor, confirme que a recepção está activa no Kuvika e envie uma mensagem de teste com um PDF. Se a empresa estiver pausada, use primeiro o botão Reactivar recepção.</li>
          </ol>
          {verification && isAllowedGoogleConfirmationUrl(verification.confirmation_url) && (
            <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3">
              <p className="text-sm font-semibold text-amber-900">Confirmação manual do Google disponível</p>
              <p className="mt-1 text-xs text-amber-800">
                Mensagem recebida de {verification.sender_email}. O link expira em {new Date(verification.expires_at).toLocaleString("pt-PT")}.
              </p>
              <a
                href={verification.confirmation_url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex text-sm font-semibold text-blue-700 underline"
              >
                Abrir confirmação do Google
              </a>
              <p className="mt-2 text-xs text-amber-800">
                Depois de abrir, volte às definições do Gmail e conclua a gravação do encaminhamento. O Kuvika não executa esta confirmação por si.
              </p>
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            O Kuvika não abre automaticamente links de confirmação recebidos por e-mail. Esta protecção evita que mensagens falsas executem acções em contas externas.
          </p>
        </div>

        <div>
          <h3 className="text-sm font-semibold">Histórico de e-mails recebidos</h3>
          {loading ? <p className="py-4 text-sm text-muted-foreground">A carregar histórico…</p> : logs.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">Ainda não existem e-mails registados para esta empresa.</p>
          ) : (
            <div className="mt-3 space-y-3">
              {logs.map((log) => (
                <div key={log.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{log.email_subject || "(Sem assunto)"}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{log.sender_email || "Remetente desconhecido"} · {new Date(log.received_at).toLocaleString("pt-PT")}</p>
                    </div>
                    <span className={`rounded-full px-2 py-1 text-xs font-medium ${statusClass(log.processing_status)}`}>
                      {statusLabels[log.processing_status] ?? log.processing_status}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>{log.total_attachments_pdf} PDF(s)</span>
                    <span>{log.valid_proofs_count} comprovativo(s) aprovado(s)</span>
                    <span>{log.rejected_proofs_count} rejeitado(s)</span>
                    <span>{log.duplicate_proofs_count} duplicado(s)</span>
                    <span>{log.ignored_non_financial_count} não financeiro(s)</span>
                    <span>{log.inconclusive_count} inconclusivo(s)</span>
                    <span>{log.quota_exceeded_count} acima do limite</span>
                    <span>{log.failed_count} falha(s)</span>
                  </div>
                  {(attachmentsByEmail.get(log.company_id + ":" + log.email_id) ?? []).map((attachment) => (
                    <div key={attachment.id} className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <div className="min-w-0">
                          <p className="truncate text-sm">{attachment.file_name}</p>
                          {attachment.last_error && <p className={`text-xs ${attachment.processing_status === "failed" || attachment.processing_status === "rejected" ? "text-red-600" : "text-amber-700"}`}>{attachment.last_error}</p>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`rounded-full px-2 py-1 text-xs font-medium ${statusClass(attachment.processing_status)}`}>
                          {statusLabels[attachment.processing_status] ?? attachment.processing_status}
                        </span>
                        {attachment.file_path && (
                          <Button size="sm" variant="outline" onClick={() => void openPdf(attachment)} disabled={openingId === attachment.id}>
                            {openingId === attachment.id ? "A abrir…" : "Abrir PDF"}
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}
