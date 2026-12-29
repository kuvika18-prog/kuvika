import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Building2 } from "lucide-react";
import { PageHeader, Panel, PanelHeader, TableSkeleton } from "@/components/shared/ui-blocks";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { accountantService, queryKeys } from "@/services";

export const Route = createFileRoute("/accountant/companies")({
  head: () => ({ meta: [{ title: "Minhas Empresas — Kuvika" }] }),
  component: CompaniesPage,
});

function CompaniesPage() {
  const query = useQuery({ queryKey: queryKeys.accountantCompanies, queryFn: () => accountantService.listCompanies() });
  return (
    <>
      <PageHeader title="Minhas Empresas" subtitle="Empresas com vínculo operacional actual ou arquivo fiscal histórico disponível para consulta." />
      <Panel><PanelHeader title="Empresas vinculadas" description="Apenas relações de acesso existentes no Supabase são apresentadas." />
        {query.isPending ? <TableSkeleton rows={5} /> : query.isError ? <p className="p-5 text-sm text-destructive">Não foi possível carregar as empresas autorizadas.</p> : query.data?.length ? (
          <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Empresa</TableHead><TableHead>NIF</TableHead><TableHead>Sector</TableHead><TableHead>Província</TableHead><TableHead>Acesso</TableHead></TableRow></TableHeader><TableBody>
            {query.data.map((company) => <TableRow key={company.id}><TableCell className="font-medium">{company.name}</TableCell><TableCell>{company.nif}</TableCell><TableCell>{company.sector}</TableCell><TableCell>{company.province}</TableCell><TableCell>{company.isCurrentAccountant ? "Operacional" : "Histórico · leitura"}</TableCell></TableRow>)}
          </TableBody></Table></div>
        ) : <div className="p-10 text-center"><Building2 className="mx-auto size-8 text-muted-foreground" /><p className="mt-3 font-medium">Nenhuma empresa disponível</p><p className="mt-1 text-sm text-muted-foreground">Quando uma empresa o vincular ou existir um fecho fiscal seu preservado, ela aparecerá aqui.</p></div>}
      </Panel>
    </>
  );
}
