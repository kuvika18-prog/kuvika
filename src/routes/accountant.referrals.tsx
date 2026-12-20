import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Copy, Gift } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel, PanelHeader, TableSkeleton } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCurrentUser } from "@/hooks/use-session";
import { accountantService, queryKeys } from "@/services";
import { formatKz } from "@/utils/format";

export const Route = createFileRoute("/accountant/referrals")({
  head: () => ({ meta: [{ title: "Indicações & Ganhos — Kuvika" }] }),
  component: ReferralsPage,
});

function ReferralsPage() {
  const user = useCurrentUser();
  const query = useQuery({ queryKey: queryKeys.referrals, queryFn: () => accountantService.listReferrals() });
  const code = user?.referralCode ?? "";
  const copy = async () => {
    if (!code) return;
    try { await navigator.clipboard.writeText(code); toast.success("Código copiado."); }
    catch { toast.error("Não foi possível copiar o código."); }
  };
  return (
    <>
      <PageHeader title="Indicações & Ganhos" subtitle="Consulte o seu código e as indicações associadas à sua conta." />
      <Panel><PanelHeader title="Código de indicação" description="Partilhe este código com empresas que pretendam associar-se ao seu acompanhamento contabilístico." />
        <div className="flex flex-wrap items-center justify-between gap-4 p-5"><div><p className="text-xs text-muted-foreground">Código pessoal</p><p className="mt-1 text-2xl font-semibold tracking-wider">{code || "Código ainda indisponível"}</p></div><Button variant="outline" onClick={() => void copy()} disabled={!code}><Copy className="mr-2 size-4" />Copiar código</Button></div>
      </Panel>
      <Panel><PanelHeader title="Indicações registadas" />
        {query.isPending ? <TableSkeleton rows={4} /> : query.isError ? <p className="p-5 text-sm text-destructive">Não foi possível carregar as indicações.</p> : query.data?.length ? (
          <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Empresa</TableHead><TableHead>Data</TableHead><TableHead>Estado</TableHead><TableHead className="text-right">Comissão registada</TableHead></TableRow></TableHeader><TableBody>{query.data.map((r)=><TableRow key={r.id}><TableCell>{r.company}</TableCell><TableCell>{new Date(r.joinedAt).toLocaleDateString("pt-AO")}</TableCell><TableCell>{r.status}</TableCell><TableCell className="tnum text-right">{formatKz(r.commission)}</TableCell></TableRow>)}</TableBody></Table></div>
        ) : <div className="p-10 text-center"><Gift className="mx-auto size-8 text-muted-foreground" /><p className="mt-3 font-medium">Ainda sem indicações</p><p className="mt-1 text-sm text-muted-foreground">As indicações reais aparecerão aqui depois de serem registadas.</p></div>}
      </Panel>
    </>
  );
}
