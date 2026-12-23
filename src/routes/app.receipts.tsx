import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { ReceiptDrawer } from "@/components/receipts/receipt-drawer";
import { ReceiptStatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { Check } from "lucide-react";
import { ErrorState, PageHeader, Panel, PanelHeader, TableSkeleton } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useReceipts } from "@/hooks/use-receipts";
import { formatDateTime, formatKz } from "@/utils/format";
import { supabase } from "@/lib/supabase";
import { useCurrentCompany } from "@/hooks/use-session";
import { toast } from "sonner";

export const Route = createFileRoute("/app/receipts")({
  validateSearch: (search: Record<string, unknown>) => ({
    receipt: typeof search.receipt === "string" ? search.receipt : undefined,
  }),
  head: () => ({ meta: [{ title: "Comprovativos — Kuvika" }] }),
  component: ReceiptsPage,
});

function ReceiptsPage() {
  const receipts = useReceipts();
  const { receipt: receiptFromNotification } = Route.useSearch();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("todos");
  const [openId, setOpenId] = useState<string | null>(null);
  const filtered = useMemo(() => (receipts.data ?? []).filter((r) => {
    const matchesStatus = status === "todos" || r.status === status;
    const term = search.trim().toLowerCase();
    const matchesSearch = !term || [r.customerName, r.customerPhone, r.reference, r.bank].some((v) => String(v).toLowerCase().includes(term));
    return matchesStatus && matchesSearch;
  }), [receipts.data, search, status]);
  const selected = receipts.data?.find((r) => r.id === openId) ?? null;

  useEffect(() => {
    if (receiptFromNotification) setOpenId(receiptFromNotification);
  }, [receiptFromNotification]);

  return (
    <>
      <PageHeader title="Comprovativos" subtitle="Consulte os documentos recebidos e os resultados de auditoria registados." />
      <Panel>
        <PanelHeader title="Registo de comprovativos" description="Os resultados apresentados são lidos diretamente do Supabase." />
        <div className="flex flex-col gap-3 border-b p-4 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Pesquisar cliente, telefone ou referência" className="pl-9" />
          </div>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-full sm:w-52"><SelectValue placeholder="Estado" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os estados</SelectItem>
              <SelectItem value="confirmado">Confirmados</SelectItem>
              <SelectItem value="fraude">Fraude detetada</SelectItem>
              <SelectItem value="suspeito">Suspeitos</SelectItem>
              <SelectItem value="pendente">Pendentes</SelectItem>
              <SelectItem value="rejeitado">Rejeitados</SelectItem>
              <SelectItem value="duplicate">Duplicados</SelectItem>
              <SelectItem value="quota_exceeded">A aguardar quota</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {receipts.isPending ? <TableSkeleton rows={6} /> : receipts.isError ? <ErrorState onRetry={() => void receipts.refetch()} /> : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <p className="font-medium">Nenhum comprovativo encontrado</p>
            <p className="mt-1 text-sm text-muted-foreground">Quando o backend receber comprovativos, eles aparecerão aqui.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table className="min-w-[1050px]">
              <TableHeader><TableRow>
                <TableHead>Data / Hora</TableHead><TableHead>Cliente</TableHead><TableHead>Banco</TableHead>
                <TableHead>Referência</TableHead><TableHead className="text-right">Valor</TableHead>
                <TableHead>Estado</TableHead><TableHead>Categoria / PGC</TableHead><TableHead className="text-right">Ações</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {filtered.map((r) => <TableRow key={r.id}>
                  <TableCell className="tnum">{formatDateTime(r.receivedAt)}</TableCell>
                  <TableCell className="font-medium">{r.customerName}</TableCell>
                  <TableCell>{r.bank}</TableCell><TableCell className="tnum">{r.reference}</TableCell>
                  <TableCell className="tnum text-right">{r.amount > 0 ? formatKz(r.amount) : "Por extrair"}</TableCell>
                  <TableCell>{r.compensationStatus === "pending_compensation" ? <span className="inline-flex rounded-full bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-800">Válido · Aguardando compensação</span> : r.auditStatus === "aprovado" ? <ToneBadge tone="success" icon={Check}>Aprovado Automático</ToneBadge> : <ReceiptStatusBadge status={r.status} />}</TableCell>
                  <TableCell className="text-right"><Button variant="outline" size="sm" onClick={() => setOpenId(r.id)}>Abrir análise</Button></TableCell>
                </TableRow>)}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>
      <ReceiptDrawer receipt={selected} onClose={() => setOpenId(null)} />
    </>
  );
}
