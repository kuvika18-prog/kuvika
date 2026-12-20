import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Loader2, Play } from "lucide-react";
import { toast } from "sonner";
import { StatementUpload } from "@/components/reconciliation/statement-upload";
import { ReconciliationStatusBadge } from "@/components/shared/status-badge";
import { DemoNotice, ErrorState, PageHeader, Panel, PanelHeader, TableSkeleton } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { queryKeys, reconciliationService } from "@/services";
import { formatDate, formatKz } from "@/utils/format";
import { readString } from "@/utils/search";

interface ReconciliationSearch {
  q?: string;
}

export const Route = createFileRoute("/app/reconciliation")({
  validateSearch: (search: Record<string, unknown>): ReconciliationSearch => {
    const q = readString(search, "q");
    return q ? { q } : {};
  },
  head: () => ({ meta: [{ title: "Conciliação Bancária — Kuvika" }] }),
  component: ReconciliationPage,
});

function ReconciliationPage() {
  const { q } = Route.useSearch();
  const client = useQueryClient();
  const list = useQuery({ queryKey: queryKeys.reconciliation, queryFn: () => reconciliationService.list() });
  const run = useMutation({
    mutationFn: () => reconciliationService.runAutomatic(),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: queryKeys.reconciliation });
      toast.success("Conciliação automática concluída (simulada)");
    },
  });
  const rows = list.data ?? [];

  return (
    <>
      <PageHeader
        title="Conciliação Bancária"
        subtitle="Cruze automaticamente os pagamentos recebidos com os comprovativos enviados pelo WhatsApp."
        actions={
          <Button disabled={run.isPending} onClick={() => run.mutate()}>
            {run.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Play className="size-4" aria-hidden />}
            Executar Conciliação Automática
          </Button>
        }
      />
      <DemoNotice>Movimentos e correspondências simulados. Nenhum banco foi consultado.</DemoNotice>
      <Panel>
        <PanelHeader title="Importar Extrato Bancário" description="CSV, XLS ou XLSX. O ficheiro não é lido nem enviado." />
        <div className="p-5">
          <StatementUpload />
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Movimentos e comprovativos" />
        {list.isPending ? (
          <TableSkeleton />
        ) : list.isError ? (
          <ErrorState onRetry={() => void list.refetch()} />
        ) : (
          <div className="overflow-x-auto">
            <Table className="min-w-[920px]">
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead className="pl-5">Data</TableHead>
                  <TableHead>Cliente / Ordenante</TableHead>
                  <TableHead>Movimento Bancário</TableHead>
                  <TableHead>Comprovativo WhatsApp</TableHead>
                  <TableHead className="text-right">Valor Extrato</TableHead>
                  <TableHead className="text-right">Valor Comprovativo</TableHead>
                  <TableHead className="text-right">Diferença</TableHead>
                  <TableHead className="pr-5">Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id} className={q && r.transaction.reference === q ? "bg-info-soft" : undefined}>
                    <TableCell className="tnum pl-5 text-muted-foreground">{formatDate(r.transaction.date)}</TableCell>
                    <TableCell className="font-medium">{r.transaction.senderName}</TableCell>
                    <TableCell className="tnum text-muted-foreground">{r.transaction.description}</TableCell>
                    <TableCell className="tnum text-muted-foreground">{r.receipt?.reference ?? "—"}</TableCell>
                    <TableCell className="tnum text-right">{formatKz(r.transaction.amount)}</TableCell>
                    <TableCell className="tnum text-right">{r.receipt ? formatKz(r.receipt.amount) : "—"}</TableCell>
                    <TableCell className="tnum text-right">{r.receipt ? formatKz(r.difference) : "—"}</TableCell>
                    <TableCell className="pr-5">
                      <ReconciliationStatusBadge status={r.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>
    </>
  );
}
