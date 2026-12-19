import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, Panel, PanelHeader, TableSkeleton } from "@/components/shared/ui-blocks";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { accountantService, queryKeys } from "@/services";
import { formatKz } from "@/utils/format";

export const Route = createFileRoute("/accountant/monthly-close")({
  head: () => ({ meta: [{ title: "Fecho Mensal — Kuvika" }] }),
  component: MonthlyClosePage,
});

function MonthlyClosePage() {
  const companies = useQuery({ queryKey: queryKeys.accountantCompanies, queryFn: () => accountantService.listCompanies() });
  const [companyId, setCompanyId] = useState("");
  const now = new Date();
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [year, setYear] = useState(String(now.getFullYear()));
  const selectedCompany = companyId || companies.data?.[0]?.id || "";
  const close = useQuery({
    queryKey: queryKeys.monthlyClose(selectedCompany, Number(year), Number(month)),
    queryFn: () => accountantService.getMonthlyClose(selectedCompany, Number(year), Number(month)),
    enabled: Boolean(selectedCompany),
  });
  return (
    <>
      <PageHeader title="Fecho Mensal" subtitle="Consulte os comprovativos e movimentos disponíveis para cada empresa autorizada." />
      <Panel>
        <PanelHeader title="Período contabilístico" />
        <div className="grid gap-3 p-5 sm:grid-cols-3">
          <Select value={selectedCompany} onValueChange={setCompanyId}><SelectTrigger><SelectValue placeholder="Empresa" /></SelectTrigger><SelectContent>{(companies.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select>
          <Select value={month} onValueChange={setMonth}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Array.from({length:12},(_,i)=><SelectItem key={i+1} value={String(i+1)}>{new Intl.DateTimeFormat("pt-AO",{month:"long"}).format(new Date(2026,i,1))}</SelectItem>)}</SelectContent></Select>
          <Select value={year} onValueChange={setYear}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{[now.getFullYear()-1,now.getFullYear(),now.getFullYear()+1].map((y)=><SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent></Select>
        </div>
      </Panel>
      <Panel><PanelHeader title="Movimentos do período" description="A exportação só será ativada quando os movimentos bancários estiverem conciliados." />
        {close.isPending ? <TableSkeleton rows={5} /> : close.isError ? <p className="p-5 text-sm text-destructive">Não foi possível consultar este período.</p> : close.data ? (
          <>
            <div className="grid gap-3 p-5 sm:grid-cols-3"><div className="rounded-lg bg-muted/40 p-3"><p className="text-xs text-muted-foreground">Total recebido</p><p className="mt-1 font-semibold tnum">{formatKz(close.data.totalReceived)}</p></div><div className="rounded-lg bg-muted/40 p-3"><p className="text-xs text-muted-foreground">Total conciliado</p><p className="mt-1 font-semibold tnum">{formatKz(close.data.totalReconciled)}</p></div><div className="rounded-lg bg-muted/40 p-3"><p className="text-xs text-muted-foreground">Pendentes</p><p className="mt-1 font-semibold tnum">{close.data.pendingCount}</p></div></div>
            <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Cliente</TableHead><TableHead>Banco</TableHead><TableHead>Referência</TableHead><TableHead className="text-right">Valor</TableHead><TableHead>Estado</TableHead></TableRow></TableHeader><TableBody>{close.data.transactions.map((t)=> <TableRow key={t.id}><TableCell>{new Date(t.date).toLocaleDateString("pt-AO")}</TableCell><TableCell>{t.customer}</TableCell><TableCell>{t.bank}</TableCell><TableCell>{t.reference || "—"}</TableCell><TableCell className="tnum text-right">{formatKz(t.amount)}</TableCell><TableCell>{t.status}</TableCell></TableRow>)}</TableBody></Table></div>
          </>
        ) : <p className="p-5 text-sm text-muted-foreground">Selecione uma empresa autorizada.</p>}
      </Panel>
    </>
  );
}
