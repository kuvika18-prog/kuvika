import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Clock, Landmark } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel, PanelHeader, TableSkeleton } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { StatementUpload } from "@/components/reconciliation/statement-upload";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { queryKeys, reconciliationService } from "@/services";
import { useAppStore } from "@/state/app-store";
import { formatDateTime, formatKz } from "@/utils/format";

export const Route = createFileRoute("/app/reconciliation")({
  validateSearch: (search: Record<string, unknown>) => ({ q: typeof search.q === "string" ? search.q : undefined }),
  head: () => ({ meta: [{ title: "Conciliação Bancária — Kuvika" }] }),
  component: ReconciliationPage,
});

function ReconciliationPage() {
  const search = Route.useSearch();
  const companyId = useAppStore((state) => {
    const userId = state.session?.userId;
    return userId ? state.companies[userId]?.id : undefined;
  });
  const rows = useQuery({ queryKey: [...queryKeys.reconciliation, companyId ?? "no-company"], queryFn: () => reconciliationService.list(), enabled: Boolean(companyId) });
  const matches = (rows.data ?? []).filter((r) => !search.q || r.transaction.reference.includes(search.q));
  const reconciled = matches.filter((r) => r.status === "conciliado").length;
  const pending = matches.filter((r) => r.status !== "conciliado").length;

  const run = async () => {
    try {
      await reconciliationService.runAutomatic();
      toast.success("Conciliação concluída.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Conciliação indisponível.");
    }
  };

  return (
    <>
      <PageHeader title="Conciliação Bancária" subtitle="Compare os movimentos importados com os comprovativos recebidos." />
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Movimentos importados</p><p className="mt-2 text-2xl font-semibold tnum">{matches.length}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Conciliados</p><p className="mt-2 text-2xl font-semibold tnum">{reconciled}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Por analisar</p><p className="mt-2 text-2xl font-semibold tnum">{pending}</p></div>
      </div>
      <Panel>
        <PanelHeader title="Importar extrato bancário" description="O ficheiro original é guardado no bucket privado do Supabase. A leitura automática será feita pelo backend." />
        <div className="p-5"><StatementUpload /></div>
      </Panel>
      <Panel>
        <PanelHeader title="Movimentos bancários" description="A tabela só apresenta movimentos efetivamente importados." actions={<Button onClick={() => void run()} disabled>Executar conciliação automática</Button>} />
        {rows.isPending ? <TableSkeleton rows={5} /> : rows.isError ? (
          <div className="p-5 text-sm text-destructive">Não foi possível carregar os movimentos bancários.</div>
        ) : matches.length === 0 ? (
          <div className="p-10 text-center"><Landmark className="mx-auto size-8 text-muted-foreground" /><p className="mt-3 font-medium">Ainda não existem movimentos bancários</p><p className="mt-1 text-sm text-muted-foreground">Importe um extrato para começar a conciliação.</p></div>
        ) : (
          <div className="overflow-x-auto">
            <Table className="min-w-[850px]"><TableHeader><TableRow>
              <TableHead>Data</TableHead><TableHead>Ordenante</TableHead><TableHead>Banco</TableHead><TableHead>Referência</TableHead><TableHead className="text-right">Valor</TableHead><TableHead>Estado</TableHead>
            </TableRow></TableHeader><TableBody>
              {matches.map((r) => <TableRow key={r.id}>
                <TableCell className="tnum">{formatDateTime(r.transaction.date)}</TableCell><TableCell>{r.transaction.senderName || "Não identificado"}</TableCell>
                <TableCell>{r.transaction.bank}</TableCell><TableCell className="tnum">{r.transaction.reference || "—"}</TableCell>
                <TableCell className="tnum text-right">{formatKz(r.transaction.amount)}</TableCell>
                <TableCell>{r.status === "conciliado" ? <span className="inline-flex items-center gap-1 text-success"><CheckCircle2 className="size-4" /> Conciliado</span> : <span className="inline-flex items-center gap-1 text-muted-foreground"><Clock className="size-4" /> Por analisar</span>}</TableCell>
              </TableRow>)}
            </TableBody></Table>
          </div>
        )}
      </Panel>
      <div className="flex items-start gap-2 rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground"><AlertCircle className="mt-0.5 size-4 shrink-0" />Nenhum movimento é considerado conciliado sem correspondência registada entre a transação bancária e o comprovativo.</div>
    </>
  );
}
