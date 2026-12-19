import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { BellRing, Send } from "lucide-react";
import { PageHeader, Panel, PanelHeader, TableSkeleton } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentUser } from "@/hooks/use-session";
import { accountantService, queryKeys } from "@/services";
import { supabase } from "@/lib/supabase";
import { formatKz, formatDateTime } from "@/utils/format";

export const Route = createFileRoute("/accountant/requests")({
  head: () => ({ meta: [{ title: "Pendências & Solicitações — Kuvika" }] }),
  component: RequestsPage,
});

function RequestsPage() {
  const user = useCurrentUser();
  const companies = useQuery({ queryKey: queryKeys.accountantCompanies, queryFn: () => accountantService.listCompanies(), enabled: Boolean(user) });
  const [companyId, setCompanyId] = useState("");
  const [message, setMessage] = useState("Solicitamos o comprovativo ou justificativo deste movimento para concluir a conciliação contabilística.");
  const selectedId = companyId || companies.data?.[0]?.id || "";
  const pending = useQuery({
    queryKey: ["accountant", "unmatched", selectedId],
    enabled: Boolean(selectedId),
    queryFn: async () => {
      const [{ data: tx, error: txError }, { data: matches, error: matchError }] = await Promise.all([
        supabase.from("bank_transactions").select("id,transaction_at,sender_name,description,reference,amount,bank_code").eq("company_id", selectedId).order("transaction_at", { ascending: false }),
        supabase.from("reconciliations").select("bank_transaction_id,status").eq("company_id", selectedId),
      ]);
      if (txError) throw txError;
      if (matchError) throw matchError;
      const matched = new Set((matches ?? []).filter((m) => m.status === "conciliado" && m.bank_transaction_id).map((m) => m.bank_transaction_id));
      return (tx ?? []).filter((row) => !matched.has(row.id));
    },
  });
  async function requestJustification(transactionId: string) {
    if (!user || !selectedId) return;
    const { error } = await supabase.from("solicitacoes_contabilista").insert({
      company_id: selectedId, contabilista_id: user.id, bank_transaction_id: transactionId, mensagem: message,
    });
    if (error) toast.error(error.message);
    else toast.success("Solicitação registada e disponível para a empresa.");
  }
  return <>
    <PageHeader title="Pendências & Solicitações" subtitle="Movimentos sem comprovativo conciliado e pedidos de justificativo enviados à empresa."/>
    <Panel><PanelHeader title="Empresa cliente"/><div className="p-5"><Select value={selectedId} onValueChange={setCompanyId}><SelectTrigger className="max-w-md"><SelectValue placeholder="Selecionar empresa"/></SelectTrigger><SelectContent>{(companies.data??[]).map(c=><SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></div></Panel>
    <Panel><PanelHeader title="Movimentos sem comprovativo" description="A lista é calculada a partir dos movimentos e conciliações reais."/>
      {pending.isPending?<TableSkeleton rows={4}/>:pending.isError?<p className="p-5 text-sm text-destructive">Não foi possível consultar os movimentos.</p>:pending.data?.length?<div className="divide-y">{pending.data.map(row=><div key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div><p className="font-medium">{row.sender_name||row.description||"Ordenante não identificado"}</p><p className="text-xs text-muted-foreground">{formatDateTime(row.transaction_at)} · {row.bank_code} · {row.reference||"Sem referência"}</p><p className="mt-1 text-sm font-semibold tabular-nums">{formatKz(Number(row.amount))}</p></div><Button size="sm" onClick={()=>void requestJustification(row.id)}><Send className="mr-2 size-4"/>Solicitar justificativo</Button></div>)}</div>:<div className="p-10 text-center"><BellRing className="mx-auto size-8 text-muted-foreground"/><p className="mt-3 font-medium">Sem pendências</p><p className="mt-1 text-sm text-muted-foreground">Não existem movimentos por conciliar nesta empresa.</p></div>}
    </Panel>
    <Panel><PanelHeader title="Mensagem do pedido"/><div className="p-5"><Textarea value={message} onChange={(e)=>setMessage(e.target.value)} rows={3}/></div></Panel>
  </>;
}
