import { createFileRoute } from "@tanstack/react-router";
import { FileSearch, Search } from "lucide-react";
import { useState } from "react";
import { ReceiptDrawer } from "@/components/receipts/receipt-drawer";
import { ReceiptStatusBadge, RiskBadge } from "@/components/shared/status-badge";
import { EmptyState, ErrorState, PageHeader, Panel, TablePagination, TableSkeleton } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BANKS } from "@/data/mock/banks";
import { useReceipts } from "@/hooks/use-receipts";
import { formatDateTime, formatKz } from "@/utils/format";
import { patchSearch, readNumber, readString } from "@/utils/search";

interface ReceiptSearch {
  q?: string;
  status?: string;
  page?: number;
}

export const Route = createFileRoute("/app/receipts")({
  validateSearch: (search: Record<string, unknown>): ReceiptSearch => {
    const out: ReceiptSearch = {};
    const q = readString(search, "q");
    const status = readString(search, "status");
    const page = readNumber(search, "page");
    if (q) out.q = q;
    if (status) out.status = status;
    if (page) out.page = page;
    return out;
  },
  head: () => ({ meta: [{ title: "Comprovativos — Kuvika" }] }),
  component: ReceiptsPage,
});

const FILTERS = [
  { value: "", label: "Todos" },
  { value: "confirmado", label: "Confirmados" },
  { value: "fraude", label: "Fraude Detetada" },
  { value: "pendente", label: "Pendentes" },
];
const PAGE_SIZE = 10;

function ReceiptsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const receipts = useReceipts();
  const [openId, setOpenId] = useState<string | null>(null);
  const update = (patch: Partial<ReceiptSearch>) =>
    void navigate({ to: ".", search: (prev) => patchSearch(prev, patch), replace: true });

  const term = (search.q ?? "").toLowerCase();
  const rows = (receipts.data ?? []).filter(
    (r) =>
      (!search.status || r.status === search.status) &&
      (!term ||
        [r.customerName, r.reference, r.customerPhone, formatKz(r.amount), String(r.amount)].some((v) =>
          v.toLowerCase().includes(term),
        )),
  );
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, search.page ?? 1), pages);
  const visible = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const open = receipts.data?.find((r) => r.id === openId) ?? null;

  return (
    <>
      <PageHeader title="Comprovativos" subtitle="Monitorize, analise e valide os comprovativos recebidos." />
      <Panel>
        <div className="flex flex-wrap items-center gap-3 border-b px-5 py-4">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              aria-label="Pesquisar comprovativos"
              placeholder="Pesquisar por cliente, referência, telefone ou valor"
              className="pl-9"
              value={search.q ?? ""}
              onChange={(e) => update({ q: e.target.value, page: undefined })}
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <Button
                key={f.label}
                size="sm"
                variant={(search.status ?? "") === f.value ? "default" : "outline"}
                onClick={() => update({ status: f.value, page: undefined })}
              >
                {f.label}
              </Button>
            ))}
          </div>
        </div>
        {receipts.isPending ? (
          <TableSkeleton />
        ) : receipts.isError ? (
          <ErrorState onRetry={() => void receipts.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={FileSearch} title="Nenhum comprovativo encontrado" description="Ajuste a pesquisa ou os filtros." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table className="min-w-[860px]">
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead className="pl-5">Data / Hora</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Banco</TableHead>
                    <TableHead>Referência</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead>Risco</TableHead>
                    <TableHead className="pr-5 text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((r) => (
                    <TableRow key={r.id} className="cursor-pointer" onClick={() => setOpenId(r.id)}>
                      <TableCell className="tnum pl-5 text-muted-foreground">{formatDateTime(r.receivedAt)}</TableCell>
                      <TableCell className="font-medium">{r.customerName}</TableCell>
                      <TableCell className="text-muted-foreground">{BANKS[r.bank].short}</TableCell>
                      <TableCell className="tnum text-muted-foreground">{r.reference}</TableCell>
                      <TableCell className="tnum text-right font-medium">{formatKz(r.amount)}</TableCell>
                      <TableCell>
                        <ReceiptStatusBadge status={r.status} />
                      </TableCell>
                      <TableCell>
                        <RiskBadge score={r.analysis.riskScore} />
                      </TableCell>
                      <TableCell className="pr-5 text-right">
                        <Button variant="outline" size="sm" className="h-8">
                          Ver Talão
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <TablePagination page={page} pageSize={PAGE_SIZE} total={rows.length} onPageChange={(p) => update({ page: p })} />
          </>
        )}
      </Panel>
      <ReceiptDrawer receipt={open} onClose={() => setOpenId(null)} />
    </>
  );
}
