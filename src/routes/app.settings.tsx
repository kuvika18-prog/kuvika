import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { PageHeader, Panel, PanelHeader } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCurrentCompany } from "@/hooks/use-session";
import { companyService } from "@/services";
import type { Company } from "@/types";
import type { Company } from "@/types";
import { useAppStore } from "@/state/app-store";

export const Route = createFileRoute("/app/settings")({
  head: () => ({ meta: [{ title: "Configurações — Kuvika" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const company = useCurrentCompany();
  const bankAccounts = useAppStore((s) => s.bankAccounts);
  const [form, setForm] = useState(company);
  const [bank, setBank] = useState("BAI");
  const [holder, setHolder] = useState("");
  const [iban, setIban] = useState("");
  const [saving, setSaving] = useState(false);

  if (!company) return <><PageHeader title="Configurações" subtitle="Dados da empresa" /><p className="text-sm text-muted-foreground">Esta conta ainda não está associada a uma empresa.</p></>;

  const update = (key: keyof Company, value: string) => setForm((old) => old ? ({ ...old, [key]: value }) : old);
  const saveCompany = async () => {
    if (!form) return;
    setSaving(true);
    try { await companyService.update("", form); toast.success("Dados da empresa atualizados."); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível guardar."); }
    finally { setSaving(false); }
  };
  const addAccount = async () => {
    if (!holder.trim() || !iban.trim()) { toast.error("Preencha o titular e o IBAN."); return; }
    try {
      await companyService.addBankAccount({ bank, holder, iban, primary: bankAccounts.length === 0, status: "ativa" });
      toast.success("Conta bancária adicionada.");
      setHolder(""); setIban("");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível adicionar a conta."); }
  };

  return (
    <>
      <PageHeader title="Configurações" subtitle="Gerir os dados e as contas bancárias da empresa." />
      <Panel>
        <PanelHeader title="Dados da empresa" />
        <div className="grid gap-4 p-5 md:grid-cols-2">
          {([["tradeName","Nome comercial"],["nif","NIF"],["email","Email"],["phone","Telefone"],["province","Província"],["municipality","Município"],["address","Endereço"],["sector","Sector"]] as const).map(([key,label]) => (
            <div key={key} className="space-y-2"><Label htmlFor={key}>{label}</Label><Input id={key} value={form?.[key] ?? ""} onChange={(e) => update(key,e.target.value)} /></div>
          ))}
          <div className="md:col-span-2"><Button onClick={() => void saveCompany()} disabled={saving}>{saving ? "A guardar…" : "Guardar dados"}</Button></div>
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Contas bancárias" description="Os IBANs são visíveis apenas a proprietários e gestores autorizados." />
        <div className="space-y-3 p-5">
          {bankAccounts.map((account) => <div key={account.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
            <div><p className="font-medium">{account.bank} · {account.holder}</p><p className="text-sm text-muted-foreground">{account.iban}</p></div>
            <div className="flex gap-2"><Button size="sm" variant="outline" onClick={async () => { try { await companyService.setPrimaryAccount(account.id); toast.success("Conta principal atualizada."); } catch (e) { toast.error(e instanceof Error ? e.message : "Erro."); } }}>Definir principal</Button><Button size="sm" variant="ghost" onClick={async () => { try { await companyService.removeBankAccount(account.id); toast.success("Conta removida."); } catch (e) { toast.error(e instanceof Error ? e.message : "Erro."); } }}>Remover</Button></div>
          </div>)}
          <div className="grid gap-3 border-t pt-4 md:grid-cols-3">
            <div className="space-y-2"><Label>Banco</Label><Select value={bank} onValueChange={setBank}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="BAI">BAI</SelectItem><SelectItem value="BFA">BFA</SelectItem><SelectItem value="ATL">Atlântico</SelectItem><SelectItem value="BIC">BIC</SelectItem><SelectItem value="OUTRO">Outro</SelectItem></SelectContent></Select></div>
            <div className="space-y-2"><Label>Titular</Label><Input value={holder} onChange={(e) => setHolder(e.target.value)} /></div>
            <div className="space-y-2"><Label>IBAN</Label><Input value={iban} onChange={(e) => setIban(e.target.value)} /></div>
            <div className="md:col-span-3"><Button onClick={() => void addAccount()}>Adicionar conta</Button></div>
          </div>
        </div>
      </Panel>
    </>
  );
}
