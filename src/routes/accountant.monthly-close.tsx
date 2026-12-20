import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Download, FileArchive, FileSpreadsheet, LockKeyhole, ShieldCheck } from "lucide-react";
import { zipSync } from "fflate";
import { toast } from "sonner";
import { PageHeader, Panel, PanelHeader, TableSkeleton } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { accountantService, queryKeys } from "@/services";
import { supabase } from "@/lib/supabase";
import { formatKz } from "@/utils/format";

export const Route = createFileRoute("/accountant/monthly-close")({
  head: () => ({ meta: [{ title: "Fecho Mensal e Arquivo Fiscal — Kuvika" }] }),
  component: MonthlyClosePage,
});

type ReceiptRow = {
  id: string; company_id: string; status: string; amount: number | string | null;
  transaction_at: string | null; received_at: string; verified_at: string | null;
  is_archived: boolean; is_extemporaneous: boolean; fiscal_nif: string | null;
  fiscal_invoice_number: string | null; customer_name: string | null; bank_code: string | null;
  reference: string | null; file_path: string | null; file_name: string | null;
  mime_type: string | null; reconciliation_status: string;
  metadata_analysis: Record<string, unknown> | null; certificado_auditoria: Record<string, any> | null;
};
type ClosingRow = {
  id: string; company_id: string; accountant_user_id: string; period_start: string; period_end: string;
  total_documents: number; total_amount: number | string; total_reconciled: number | string;
  pending_fiscal_count: number; manifest: Record<string, any>[]; created_at: string; retention_until: string;
};

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = name; anchor.click();
  URL.revokeObjectURL(url);
}
function safePart(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "Sem_Dados";
}
function amountPart(value: number | string) {
  return Number(value || 0).toFixed(2).replace(".", "-") + "Kz";
}
function monthInLuanda(value: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Luanda", year: "numeric", month: "2-digit" }).formatToParts(new Date(value));
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  return `${year}-${month}-01`;
}
function periodLabel(value: string) {
  return new Intl.DateTimeFormat("pt-AO", { month: "long", year: "numeric", timeZone: "Africa/Luanda" }).format(new Date(value + "T12:00:00"));
}
function excelXml(rows: Record<string, string | number>[]) {
  const headers = ["Data Movimento","Descrição","Cliente/Ordenante","NIF","Banco/Conta PGC","Valor Kz","Referência","Status"];
  const cell = (value: string | number) => typeof value === "number"
    ? `<Cell><Data ss:Type="Number">${value}</Data></Cell>`
    : `<Cell><Data ss:Type="String">${String(value).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}</Data></Cell>`;
  const header = `<Row>${headers.map(cell).join("")}</Row>`;
  const body = rows.map((row) => `<Row>${[row.date,row.description,row.customer,row.nif,row.bank,row.amount,row.reference,row.status].map(cell).join("")}</Row>`).join("");
  return `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Fecho"><Table>${header}${body}</Table></Worksheet></Workbook>`;
}
function buildExportRows(closing: ClosingRow) {
  return (closing.manifest ?? []).map((item) => ({
    date: item.transaction_at ? new Date(item.transaction_at).toLocaleDateString("pt-AO", { timeZone: "Africa/Luanda" }) : "",
    description: item.invoice_number ? "Factura " + item.invoice_number : "Comprovativo validado",
    customer: item.customer_name ?? "Não identificado",
    nif: item.fiscal_nif ?? "",
    bank: item.bank_code ?? "OUTRO",
    amount: Number(item.amount ?? 0),
    reference: item.reference ?? "",
    status: item.reconciliation_status ?? "por_conciliar",
  }));
}

function MonthlyClosePage() {
  const queryClient = useQueryClient();
  const companies = useQuery({ queryKey: queryKeys.accountantCompanies, queryFn: () => accountantService.listCompanies() });
  const [companyId, setCompanyId] = useState("");
  const now = new Date();
  const [month, setMonth] = useState(String(now.getMonth() + 1).padStart(2,"0"));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [closingBusy, setClosingBusy] = useState(false);
  const selectedCompany = companyId || companies.data?.[0]?.id || "";
  const selectedCompanyData = companies.data?.find((company) => company.id === selectedCompany);
  const canOperate = Boolean(selectedCompanyData?.isCurrentAccountant);
  const periodStart = `${year}-${month}-01`;

  const receipts = useQuery({
    queryKey: ["accountant","close-receipts",selectedCompany,periodStart],
    enabled: Boolean(selectedCompany),
    queryFn: async () => {
      const { data, error } = await supabase.from("receipts").select("*")
        .eq("company_id",selectedCompany).eq("status","confirmado").not("verified_at","is",null)
        .eq("is_archived",false).order("transaction_at",{ascending:true});
      if(error) throw error;
      return (data ?? []) as ReceiptRow[];
    },
  });
  const closings = useQuery({
    queryKey: ["accountant","monthly-closings",selectedCompany],
    enabled: Boolean(selectedCompany),
    queryFn: async () => {
      const { data,error } = await supabase.from("monthly_closings").select("*")
        .eq("company_id",selectedCompany).order("period_start",{ascending:false});
      if(error) throw error;
      return (data ?? []) as ClosingRow[];
    },
  });

  const closingForPeriod = closings.data?.find((item) => item.period_start === periodStart);
  const eligible = useMemo(() => (receipts.data ?? []).filter((row) => {
    const businessDate = row.transaction_at ?? row.received_at;
    const dateMonth = monthInLuanda(businessDate);
    if (row.is_extemporaneous) {
      return monthInLuanda(row.verified_at ?? row.received_at) === periodStart;
    }
    return dateMonth === periodStart;
  }),[receipts.data,periodStart]);
  const total = eligible.reduce((sum,row)=>sum+Number(row.amount ?? 0),0);
  const reconciled = eligible.filter((row)=>row.reconciliation_status==="conciliado").reduce((sum,row)=>sum+Number(row.amount ?? 0),0);
  const pendingFiscal = eligible.filter((row) => {
    const nif = row.fiscal_nif ?? (row.metadata_analysis as any)?.nif ?? row.certificado_auditoria?.extracted?.nif;
    const invoice = row.fiscal_invoice_number ?? (row.metadata_analysis as any)?.invoice_number ?? row.certificado_auditoria?.extracted?.invoice_number;
    return !nif || !invoice;
  }).length;

  async function closeMonth() {
    if (!selectedCompany || !canOperate) return toast.error("Este acesso é apenas de leitura. Só o contabilista actualmente vinculado pode fechar novos meses.");
    setClosingBusy(true);
    try {
      const { error } = await supabase.rpc("close_accounting_month", {
        p_company_id: selectedCompany, p_period_start: periodStart,
      });
      if (error) throw error;
      toast.success("Mês fechado. Os comprovativos foram arquivados e bloqueados para alteração.");
      setConfirmOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["accountant","close-receipts",selectedCompany,periodStart] }),
        queryClient.invalidateQueries({ queryKey: ["accountant","monthly-closings",selectedCompany] }),
      ]);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível fechar o mês."); }
    finally { setClosingBusy(false); }
  }

  async function downloadExcel(closing: ClosingRow) {
    const rows = buildExportRows(closing);
    const xml = excelXml(rows);
    downloadBlob(new Blob(["\\uFEFF",xml],{type:"application/vnd.ms-excel;charset=utf-8"}),`Kuvika_Fecho_${closing.period_start.slice(0,7)}.xls`);
  }

  async function downloadFiscalZip(closing: ClosingRow) {
    try {
      const files: Record<string, Uint8Array> = {};
      for (const item of closing.manifest ?? []) {
        if (!item.file_path) continue;
        const { data,error } = await supabase.storage.from("kuvika-receipts").download(item.file_path);
        if(error || !data) throw error ?? new Error("Ficheiro fiscal indisponível.");
        const bytes = new Uint8Array(await data.arrayBuffer());
        const date = item.transaction_at ? new Date(item.transaction_at).toISOString().slice(0,10) : closing.period_start;
        const client = safePart(item.customer_name ?? "Cliente");
        const ref = safePart(item.reference ?? item.receipt_id);
        const extRaw = item.file_name?.split(".").pop()?.toLowerCase() || (item.mime_type === "image/png" ? "png" : "pdf");
        const ext = /^[a-z0-9]{2,5}$/.test(extRaw) ? extRaw : "pdf";
        files[`${date}_${amountPart(item.amount)}_${client}_${ref}_${String(item.receipt_id).slice(0,8)}.${ext}`] = bytes;
      }
      if (!Object.keys(files).length) throw new Error("Este fecho não contém ficheiros disponíveis no Storage.");
      downloadBlob(new Blob([zipSync(files)],{type:"application/zip"}),`Kuvika_Arquivo_Fiscal_${closing.period_start.slice(0,7)}.zip`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Falha ao gerar o pacote fiscal ZIP."); }
  }

  return (
    <>
      <PageHeader title="Fecho Mensal e Arquivo Fiscal" subtitle="Conferência, fecho imutável e preservação do histórico contabilístico por empresa." />
      <Panel>
        <PanelHeader title="Período contabilístico" description="O fecho inclui comprovativos confirmados no mês e lançamentos extemporâneos confirmados durante o período." />
        <div className="grid gap-3 p-5 sm:grid-cols-3">
          <Select value={selectedCompany} onValueChange={setCompanyId}><SelectTrigger><SelectValue placeholder="Empresa" /></SelectTrigger><SelectContent>{(companies.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select>
          <Select value={month} onValueChange={setMonth}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Array.from({length:12},(_,i)=><SelectItem key={i+1} value={String(i+1).padStart(2,"0")}>{new Intl.DateTimeFormat("pt-AO",{month:"long"}).format(new Date(2026,i,1))}</SelectItem>)}</SelectContent></Select>
          <Select value={year} onValueChange={setYear}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Array.from({length:7},(_,i)=>now.getFullYear()-3+i).map((y)=><SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent></Select>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Conferência pré-fecho" description={periodLabel(periodStart)} />
        {receipts.isPending ? <TableSkeleton rows={3} /> : receipts.isError ? <p className="p-5 text-sm text-destructive">Não foi possível consultar os comprovativos elegíveis.</p> : (
          <>
            <div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-4"><p className="text-xs text-emerald-800">Comprovativos elegíveis</p><p className="mt-1 text-2xl font-semibold text-emerald-950">{eligible.length}</p></div>
              <div className="rounded-xl border border-sky-100 bg-sky-50 p-4"><p className="text-xs text-sky-800">Valor total (Kz)</p><p className="mt-1 text-xl font-semibold text-sky-950">{formatKz(total)}</p></div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4"><p className="text-xs text-slate-600">Valor conciliado</p><p className="mt-1 text-xl font-semibold">{formatKz(reconciled)}</p></div>
              <div className="rounded-xl border border-amber-100 bg-amber-50 p-4"><p className="text-xs text-amber-800">Pendentes de NIF/factura</p><p className="mt-1 text-2xl font-semibold text-amber-950">{pendingFiscal}</p></div>
            </div>
            {closingForPeriod ? <div className="mx-5 mb-5 flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-center gap-2 text-emerald-900"><LockKeyhole className="size-5" /><div><p className="font-semibold">Período fechado e imutável</p><p className="text-xs">Fechado em {new Date(closingForPeriod.created_at).toLocaleString("pt-AO")}</p></div></div><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>void downloadExcel(closingForPeriod)}><FileSpreadsheet className="mr-2 size-4"/>Excel Primavera/Sage</Button><Button onClick={()=>void downloadFiscalZip(closingForPeriod)}><FileArchive className="mr-2 size-4"/>Pacote Fiscal ZIP</Button></div></div> : canOperate ? <div className="flex flex-col gap-3 px-5 pb-5 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-muted-foreground">Após o fecho, os documentos incluídos ficam bloqueados para edição e eliminação.</p><Button onClick={()=>setConfirmOpen(true)} disabled={!eligible.length || !selectedCompany}><ShieldCheck className="mr-2 size-4"/>Fechar Mês e Arquivar</Button></div> : <div className="mx-5 mb-5 rounded-xl border border-sky-100 bg-sky-50 p-4 text-sm text-sky-900"><LockKeyhole className="mr-2 inline size-4"/>Acesso histórico em modo de leitura. Pode consultar e descarregar os fechos que realizou durante o vínculo anterior; não pode fechar novos períodos.</div>}
          </>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="Histórico de fechos" description="Os fechos anteriores são permanentes e continuam disponíveis após a transferência de contabilista." />
        {closings.isPending ? <TableSkeleton rows={4}/> : closings.isError ? <p className="p-5 text-sm text-destructive">Não foi possível carregar o arquivo.</p> : (closings.data ?? []).length ? <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Período</TableHead><TableHead>Documentos</TableHead><TableHead>Total Kz</TableHead><TableHead>Fechado em</TableHead><TableHead>Arquivo</TableHead></TableRow></TableHeader><TableBody>{closings.data!.map((closing)=><TableRow key={closing.id}><TableCell className="font-medium"><LockKeyhole className="mr-2 inline size-3.5 text-emerald-700"/>{periodLabel(closing.period_start)}</TableCell><TableCell>{closing.total_documents}</TableCell><TableCell className="tnum">{formatKz(Number(closing.total_amount))}</TableCell><TableCell>{new Date(closing.created_at).toLocaleDateString("pt-AO")}</TableCell><TableCell><div className="flex gap-2"><Button size="sm" variant="outline" onClick={()=>void downloadExcel(closing)}><FileSpreadsheet className="mr-1 size-3.5"/>Excel</Button><Button size="sm" variant="outline" onClick={()=>void downloadFiscalZip(closing)}><Download className="mr-1 size-3.5"/>ZIP</Button></div></TableCell></TableRow>)}</TableBody></Table></div> : <p className="p-5 text-sm text-muted-foreground">Ainda não existem meses fechados para esta empresa.</p>}
      </Panel>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent><DialogHeader><DialogTitle>Confirmar fecho fiscal</DialogTitle><DialogDescription>Vai fechar {periodLabel(periodStart)} com {eligible.length} comprovativos e um total de {formatKz(total)}. Esta operação arquiva os documentos e bloqueia alterações e eliminações. Não é possível reabrir este período.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={()=>setConfirmOpen(false)} disabled={closingBusy}>Cancelar</Button><Button onClick={()=>void closeMonth()} disabled={closingBusy}>{closingBusy ? "A fechar…" : "Confirmar fecho e arquivar"}</Button></DialogFooter></DialogContent>
      </Dialog>
    </>
  );
}
