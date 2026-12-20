import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { ArrowRightLeft, History, Link2, ShieldCheck, Unlink } from "lucide-react";
import { PageHeader, Panel, PanelHeader } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCurrentCompany } from "@/hooks/use-session";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/app/accountant")({
  head: () => ({ meta: [{ title: "Contabilista — Kuvika" }] }),
  component: CompanyAccountantPage,
});

type LinkRow = {
  id: string; accountant_user_id: string; status: "active" | "pending" | "revoked";
  started_at: string; ended_at: string | null; revoked_reason: string | null;
  linked_by: string | null; accountant_name?: string;
};

function CompanyAccountantPage() {
  const company = useCurrentCompany();
  const [code, setCode] = useState("");
  const [reason, setReason] = useState("");
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!company?.id) return;
    const { data, error } = await supabase.from("accountant_clients")
      .select("id,accountant_user_id,status,started_at,ended_at,revoked_reason,linked_by")
      .eq("company_id", company.id).order("started_at", { ascending: false });
    if (error) throw error;
    const rows = (data ?? []) as LinkRow[];
    const ids = [...new Set(rows.map((row) => row.accountant_user_id))];
    const { data: profiles, error: profileError } = ids.length
      ? await supabase.from("profiles").select("id,full_name,professional_name,office").in("id", ids)
      : { data: [], error: null };
    if (profileError) throw profileError;
    const names = new Map((profiles ?? []).map((profile: any) => [profile.id, profile.professional_name || profile.full_name]));
    setLinks(rows.map((row) => ({ ...row, accountant_name: names.get(row.accountant_user_id) ?? "Contabilista" })));
  }, [company?.id]);

  useEffect(() => { void load().catch((e) => toast.error(e instanceof Error ? e.message : "Falha ao carregar histórico.")); }, [load]);

  async function linkAccountant() {
    if (!company?.id || !code.trim()) return toast.error("Introduza o código único do contabilista.");
    setBusy(true);
    try {
      const { error } = await supabase.rpc("link_accountant_by_code", {
        p_company_id: company.id, p_accountant_code: code.trim(), p_reason: reason.trim() || null,
      });
      if (error) throw error;
      toast.success("Contabilista vinculado. O acesso operacional foi actualizado.");
      setCode(""); setReason("");
      await load();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível vincular o contabilista."); }
    finally { setBusy(false); }
  }

  async function revoke() {
    if (!company?.id) return;
    if (!window.confirm("Revogar o acesso operacional do contabilista actual? Os fechos fiscais anteriores permanecem disponíveis apenas para leitura.")) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("revoke_accountant_link", {
        p_company_id: company.id, p_reason: reason.trim() || "Acesso revogado pela empresa",
      });
      if (error) throw error;
      toast.success("Acesso revogado. O histórico fiscal foi preservado.");
      setReason("");
      await load();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível revogar o acesso."); }
    finally { setBusy(false); }
  }

  if (!company) return <><PageHeader title="Contabilista" subtitle="Gestão de acesso contabilístico." /><p className="text-sm text-muted-foreground">Esta conta ainda não está associada a uma empresa.</p></>;

  const active = links.find((item) => item.status === "active");
  return (
    <>
      <PageHeader title="Gestão do Contabilista" subtitle="Vincule, substitua ou revogue o acesso sem eliminar o histórico contabilístico." />
      <Panel>
        <PanelHeader title="Vincular contabilista" description="O código é validado no Supabase. Ao substituir um contabilista, o vínculo anterior fica encerrado e preservado no histórico." />
        <div className="grid gap-4 p-5 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <div className="space-y-2"><Label htmlFor="accountant-code">Código único do contabilista</Label><Input id="accountant-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Ex.: KUV-ABC123" autoComplete="off" /></div>
          <div className="space-y-2"><Label htmlFor="transfer-reason">Motivo da transferência (opcional)</Label><Input id="transfer-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: Alteração de prestador" /></div>
          <Button onClick={() => void linkAccountant()} disabled={busy || !code.trim()} className="bg-emerald-600 text-white hover:bg-emerald-700"><Link2 className="mr-2 size-4" />{busy ? "A processar…" : "Vincular"}</Button>
        </div>
      </Panel>
      {active && <Panel><PanelHeader title="Acesso actual" description="Este contabilista pode consultar os movimentos correntes e executar o fecho mensal." />
        <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3"><div className="grid size-10 place-items-center rounded-full bg-emerald-50 text-emerald-700"><ShieldCheck className="size-5" /></div><div><p className="font-medium">Contabilista vinculado</p><p className="text-xs text-muted-foreground">Desde {new Date(active.started_at).toLocaleString("pt-AO")}</p></div></div>
          <Button variant="destructive" onClick={() => void revoke()} disabled={busy}><Unlink className="mr-2 size-4" />Revogar acesso</Button>
        </div>
      </Panel>}
      <Panel>
        <PanelHeader title="Histórico de contabilistas" description="Os vínculos encerrados permanecem registados. Os documentos fechados durante cada vínculo continuam disponíveis para leitura ao respectivo contabilista." />
        <div className="divide-y">
          {links.length ? links.map((item) => <div key={item.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3"><History className="size-4 text-slate-500" /><div><p className="text-sm font-medium">{item.accountant_name}</p><p className="text-xs text-muted-foreground">Início: {new Date(item.started_at).toLocaleString("pt-AO")} · Fim: {item.ended_at ? new Date(item.ended_at).toLocaleString("pt-AO") : "Vínculo activo"}</p>{item.revoked_reason && <p className="mt-1 text-xs text-muted-foreground">Motivo: {item.revoked_reason}</p>}</div></div>
            <span className={item.status === "active" ? "rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700" : "rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600"}>{item.status === "active" ? "Activo" : item.status === "revoked" ? "Revogado" : "Pendente"}</span>
          </div>) : <p className="p-6 text-sm text-muted-foreground">Ainda não existe histórico de contabilistas para esta empresa.</p>}
        </div>
      </Panel>
      <div className="flex items-start gap-2 rounded-xl border border-sky-100 bg-sky-50 p-4 text-sm text-sky-900"><ArrowRightLeft className="mt-0.5 size-4 shrink-0" /><p>A transferência não apaga comprovativos nem fechos anteriores. O novo contabilista recebe acesso operacional; o anterior mantém apenas a leitura dos fechos que realizou.</p></div>
    </>
  );
}
