import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy, Link2, Loader2, ShieldCheck, Unlink, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Panel, PanelHeader } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCurrentCompany } from "@/hooks/use-session";
import { supabase } from "@/lib/supabase";

type AccountantPreview = {
  accountant_user_id: string;
  full_name: string | null;
  email: string | null;
  ocpca_number: string | null;
};
type AccountantLink = {
  link_id: string;
  accountant_user_id: string;
  accountant_name: string;
  status: "active" | "revoked" | "pending";
  started_at: string;
  ended_at: string | null;
};

export function AccountantAccessPanel() {
  const company = useCurrentCompany();
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<AccountantPreview | null>(null);
  const [links, setLinks] = useState<AccountantLink[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!company?.id) return;
    const { data, error } = await supabase.rpc("get_company_accountant_history", { p_company_id: company.id });
    if (error) throw error;
    setLinks((data ?? []) as AccountantLink[]);
  }, [company?.id]);

  useEffect(() => {
    void load().catch((error) => toast.error(error instanceof Error ? error.message : "Não foi possível carregar o acesso contabilístico."));
  }, [load]);

  useEffect(() => {
    if (!company?.id) return;
    const channel = supabase.channel("company-accountant-link-" + company.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "accountant_clients", filter: "company_id=eq." + company.id }, () => {
        void load().catch(() => undefined);
      }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [company?.id, load]);

  async function validateCode() {
    if (!code.trim()) return toast.error("Introduza o código do contabilista.");
    setBusy(true);
    setPreview(null);
    try {
      const { data, error } = await supabase.rpc("verify_accountant_code", { code_input: code.trim().toUpperCase() });
      if (error) throw error;
      const match = (data ?? [])[0] as AccountantPreview | undefined;
      if (!match) throw new Error("Código inválido ou conta de contabilista indisponível.");
      setPreview(match);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível validar o código.");
    } finally { setBusy(false); }
  }

  async function authorize() {
    if (!company?.id || !preview) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("link_company_to_accountant", {
        org_id: company.id, code_input: code.trim().toUpperCase(),
      });
      if (error) throw error;
      toast.success("Acesso do contabilista autorizado e sincronizado.");
      setPreview(null);
      setCode("");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível autorizar o contabilista.");
    } finally { setBusy(false); }
  }

  async function revoke(link: AccountantLink) {
    if (!company?.id) return;
    if (!window.confirm("Revogar o acesso operacional? Os meses já fechados e o respectivo arquivo fiscal permanecem disponíveis em leitura durante o prazo de retenção.")) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("revoke_accountant_access", {
        org_id: company.id, accountant_user_id: link.accountant_user_id,
      });
      if (error) throw error;
      toast.success("Acesso revogado. O histórico fiscal fechado foi preservado.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível revogar o acesso.");
    } finally { setBusy(false); }
  }

  const active = links.find((item) => item.status === "active");
  const history = links.filter((item) => item.status !== "active");

  if (!company) return null;
  return (
    <Panel>
      <PanelHeader title="Acesso do Contabilista" description="Autorize directamente um contabilista por código. A empresa mantém o controlo do acesso e do histórico fiscal." />
      <div className="space-y-5 p-5">
        {active ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="grid size-10 place-items-center rounded-full bg-white text-emerald-700"><ShieldCheck className="size-5" /></div>
                <div>
                  <p className="font-semibold text-emerald-950">{active.accountant_name || "Contabilista autorizado"}</p>
                  <p className="mt-1 text-xs font-medium text-emerald-800">Acesso Activo (Sincronizado)</p>
                  <p className="mt-1 text-xs text-emerald-800">Início: {new Date(active.started_at).toLocaleString("pt-AO")}</p>
                </div>
              </div>
              <Button variant="destructive" onClick={() => void revoke(active)} disabled={busy}>
                {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Unlink className="mr-2 size-4" />} Revogar Acesso
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="company-accountant-code">Código do Contabilista</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input id="company-accountant-code" value={code} onChange={(event) => { setCode(event.target.value.toUpperCase()); setPreview(null); }} placeholder="Ex.: KUV-8492" autoComplete="off" />
                <Button onClick={() => void validateCode()} disabled={busy || !code.trim()} variant="outline">
                  {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : <UserRound className="mr-2 size-4" />} Validar Código
                </Button>
              </div>
            </div>
            {preview && (
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4">
                <div className="flex items-start gap-3">
                  <div className="grid size-10 place-items-center rounded-full bg-white text-sky-700"><CheckCircle2 className="size-5" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-950">{preview.full_name || "Contabilista Kuvika"}</p>
                    <p className="mt-1 break-all text-sm text-slate-700">{preview.email || "Email não disponibilizado"}</p>
                    {preview.ocpca_number && <p className="mt-1 text-xs text-slate-600">N.º OCPCA: {preview.ocpca_number}</p>}
                    <p className="mt-2 text-xs text-slate-600">Confirme a identidade antes de conceder acesso aos dados fiscais e bancários da empresa.</p>
                    <Button className="mt-3 bg-emerald-700 text-white hover:bg-emerald-800" onClick={() => void authorize()} disabled={busy}>
                      {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Link2 className="mr-2 size-4" />} Autorizar Acesso
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
        {history.length > 0 && (
          <div className="border-t pt-4">
            <p className="mb-2 text-sm font-semibold text-slate-800">Histórico de acessos</p>
            <div className="space-y-2">
              {history.map((item) => <div key={item.link_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                <div><p className="font-medium">{item.accountant_name || "Contabilista"}</p><p className="text-xs text-muted-foreground">Desde {new Date(item.started_at).toLocaleDateString("pt-AO")} · {item.ended_at ? "Terminado " + new Date(item.ended_at).toLocaleDateString("pt-AO") : "Sem data de fim"}</p></div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">Revogado</span>
              </div>)}
            </div>
          </div>
        )}
        <p className="text-xs text-muted-foreground">A revogação bloqueia novos dados e operações. Os fechos mensais já concluídos continuam preservados em modo de leitura, conforme a política de retenção fiscal.</p>
      </div>
    </Panel>
  );
}
