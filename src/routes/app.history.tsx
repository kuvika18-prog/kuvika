import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { FileText, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel, PanelHeader, TableSkeleton } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { useCurrentCompany } from "@/hooks/use-session";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/app/history")({
  head: () => ({ meta: [{ title: "Histórico de e-mails — Kuvika" }] }),
  component: EmailHistoryPage,
});

type EmailLog = {
  id: string; company_id: string; email_id: string; sender_email: string | null;
  email_subject: string | null; processing_status: string; total_attachments_pdf: number;
  valid_proofs_count: number; rejected_proofs_count: number; duplicate_proofs_count: number;
  ignored_non_financial_count: number; inconclusive_count: number; quota_exceeded_count: number;
  failed_count: number; received_at: string;
};
type Attachment = {
  id: string; company_id: string; email_id: string; file_name: string;
  processing_status: string; file_path: string | null; last_error: string | null;
  receipt_id: string | null; triage_classification: string | null;
  triage_reason: string | null; triage_anchors: string[] | null; created_at: string;
};

const labels: Record<string, string> = {
  received: "Recebido", processing: "A processar", processed: "Processado",
  partially_processed: "Parcialmente processado", ignored_no_payment_proof: "Sem comprovativo financeiro",
  inconclusive: "Inconclusivo", failed: "Falhou", no_pdf: "Sem PDF",
  approved: "Aprovado", rejected: "Rejeitado", duplicate: "Duplicado",
  quota_exceeded: "Limite atingido", review_required: "Revisão manual",
  failed: "Falhou", ingesting: "A guardar PDF", queued: "Na fila",
  ignored_non_financial: "Não financeiro",
};
const badge = (status: string) =>
  status === "approved" || status === "processed" ? "bg-emerald-50 text-emerald-700"
    : status === "rejected" || status === "failed" ? "bg-red-50 text-red-700"
    : "bg-amber-50 text-amber-800";

function EmailHistoryPage() {
  const company = useCurrentCompany();
  const [logs, setLogs] = useState<EmailLog[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try {
      const [logResult, attachmentResult] = await Promise.all([
        supabase.from("inbound_email_logs").select("id,company_id,email_id,sender_email,email_subject,processing_status,total_attachments_pdf,valid_proofs_count,rejected_proofs_count,duplicate_proofs_count,ignored_non_financial_count,inconclusive_count,quota_exceeded_count,failed_count,received_at")
          .eq("company_id", company.id).order("received_at", { ascending: false }).limit(100),
        supabase.from("inbound_email_attachments").select("id,company_id,email_id,file_name,processing_status,file_path,last_error,receipt_id,triage_classification,triage_reason,triage_anchors,created_at")
          .eq("company_id", company.id).order("created_at", { ascending: false }).limit(250),
      ]);
      if (logResult.error) throw logResult.error;
      if (attachmentResult.error) throw attachmentResult.error;
      setLogs((logResult.data ?? []) as EmailLog[]);
      setAttachments((attachmentResult.data ?? []) as Attachment[]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar o histórico.");
    } finally { setLoading(false); }
  }, [company?.id]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!company?.id) return;
    const channel = supabase.channel(`email-history-${company.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "inbound_email_logs", filter: `company_id=eq.${company.id}` }, () => { void load(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "inbound_email_attachments", filter: `company_id=eq.${company.id}` }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [company?.id, load]);

  const openPdf = async (attachment: Attachment) => {
    if (!attachment.file_path) return;
    setOpeningId(attachment.id);
    try {
      const { data, error } = await supabase.storage.from("kuvika-receipts").createSignedUrl(attachment.file_path, 60);
      if (error) throw error;
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível abrir o PDF.");
    } finally { setOpeningId(null); }
  };

  if (!company) return <><PageHeader title="Histórico" subtitle="Histórico de recepção por e-mail." /><p className="text-sm text-muted-foreground">Esta conta ainda não está associada a uma empresa.</p></>;

  return <>
    <PageHeader title="Histórico" subtitle="Registo técnico e operacional dos e-mails e PDFs recebidos pela empresa." />
    <Panel>
      <PanelHeader title="E-mails recebidos" description="Inclui documentos inconclusivos e não financeiros para auditoria e revisão." actions={<Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className="mr-2 size-4" />Actualizar</Button>} />
      {loading ? <TableSkeleton rows={5} /> : logs.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">Ainda não existem e-mails registados.</p> : (
        <div className="space-y-3 p-4">
          {logs.map(log => {
            const files = attachments.filter(a => a.company_id === log.company_id && a.email_id === log.email_id);
            return <section key={log.id} className="rounded-lg border p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{log.email_subject || "(Sem assunto)"}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{log.sender_email || "Remetente desconhecido"} · {new Date(log.received_at).toLocaleString("pt-PT")}</p>
                </div>
                <span className={`rounded-full px-2 py-1 text-xs font-medium ${badge(log.processing_status)}`}>{labels[log.processing_status] ?? log.processing_status}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span>{log.total_attachments_pdf} PDF(s)</span><span>{log.valid_proofs_count} aprovados</span>
                <span>{log.rejected_proofs_count} rejeitados</span><span>{log.inconclusive_count} inconclusivos</span>
                <span>{log.ignored_non_financial_count} não financeiros</span><span>{log.failed_count} falhas</span>
              </div>
              {files.map(file => <div key={file.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                <div className="flex min-w-0 items-start gap-2">
                  <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="truncate text-sm">{file.file_name}</p>
                    <p className="text-xs text-muted-foreground">{labels[file.processing_status] ?? file.processing_status}{file.triage_classification ? ` · ${file.triage_classification}` : ""}</p>
                    {file.triage_anchors?.length ? <p className="text-xs text-muted-foreground">Âncoras: {file.triage_anchors.join(", ")}</p> : null}
                    {(file.triage_reason || file.last_error) && <p className="mt-1 text-xs text-amber-700">{file.triage_reason || file.last_error}</p>}
                  </div>
                </div>
                {file.file_path && <Button size="sm" variant="outline" onClick={() => void openPdf(file)} disabled={openingId === file.id}>{openingId === file.id ? "A abrir…" : "Abrir PDF"}</Button>}
              </div>)}
            </section>;
          })}
        </div>
      )}
    </Panel>
  </>;
}
