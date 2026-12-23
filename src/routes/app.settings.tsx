import { useCallback, useEffect, useState } from "react";
import { Download, ShieldCheck } from "lucide-react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { PageHeader, Panel, PanelHeader } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCurrentCompany } from "@/hooks/use-session";
import { companyService } from "@/services";
import { supabase } from "@/lib/supabase";
import type { BankAccount, Company } from "@/types";
import { AccountantAccessPanel } from "@/components/dashboard/accountant-access-panel";
import { ReceiptCategoriesPanel } from "@/components/company/receipt-categories-panel";
import { InboundEmailPanel } from "@/components/company/inbound-email-panel";

export const Route = createFileRoute("/app/settings")({
  head: () => ({ meta: [{ title: "Configurações — Kuvika" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const company = useCurrentCompany();
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [form, setForm] = useState(company);
  const [accountType, setAccountType] = useState<"iban" | "multicaixa_phone">("iban");
  const [bank, setBank] = useState("BAI");
  const [holder, setHolder] = useState("");
  const [iban, setIban] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => { setForm(company); }, [company]);

  const loadBankAccounts = useCallback(async () => {
    if (!company?.id) return;
    const { data, error } = await supabase.from("bank_accounts").select("*")
      .eq("company_id", company.id).order("created_at");
    if (error) throw error;
    setBankAccounts((data ?? []).map((row: any) => ({
      id: row.id, bank: row.bank_code, holder: row.holder_name,
      accountType: row.account_type ?? "iban", iban: row.iban ?? "",
      phoneNumber: row.phone_number ?? "",
      status: row.is_active ? "ativa" : "inativa",
    })));
  }, [company?.id]);

  useEffect(() => {
    void loadBankAccounts().catch((error) => {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar as contas.");
    });
  }, [loadBankAccounts]);

  if (!company) return <><PageHeader title="Configurações" subtitle="Dados da empresa" /><p className="text-sm text-muted-foreground">Esta conta ainda não está associada a uma empresa.</p></>;

  const update = (key: keyof Company, value: string) => setForm((old) => old ? ({ ...old, [key]: value }) : old);
  const saveCompany = async () => {
    if (!form) return;
    setSaving(true);
    try { await companyService.update("", form); toast.success("Dados da empresa actualizados."); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível guardar."); }
    finally { setSaving(false); }
  };

  const addAccount = async () => {
    if (!holder.trim()) { toast.error("Preencha o titular da conta."); return; }
    try {
      if (accountType === "multicaixa_phone") {
        let normalized = phoneNumber.replace(/\D/g, "");
        if (normalized.startsWith("244") && normalized.length === 12) normalized = normalized.slice(3);
        if (!/^9\d{8}$/.test(normalized)) {
          toast.error("Introduza um número Multicaixa Express angolano válido com 9 dígitos.");
          return;
        }
        const { error } = await supabase.from("bank_accounts").insert({
          company_id: company.id, bank_code: "MCX", holder_name: holder.trim(),
          account_type: "multicaixa_phone", iban: null, phone_number: normalized,
          is_active: true,
        });
        if (error) throw error;
        toast.success("Número Multicaixa Express adicionado.");
        setPhoneNumber("");
      } else {
        if (!iban.trim()) { toast.error("Preencha o IBAN."); return; }
        await companyService.addBankAccount({
          bank, holder: holder.trim(), iban: iban.trim(), status: "ativa",
        });
        toast.success("Conta bancária adicionada.");
        setIban("");
      }
      setHolder("");
      await loadBankAccounts();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível adicionar a conta.");
    }
  };

  return (
    <>
      <PageHeader title="Configurações" subtitle="Gerir os dados da empresa e as contas de recebimento." />
      <Panel>
        <PanelHeader title="Dados da empresa" />
        <div className="grid gap-4 p-5 md:grid-cols-2">
          {([["tradeName","Nome comercial"],["nif","NIF"],["email","Email"],["phone","Telefone"],["province","Província"],["municipality","Município"],["address","Endereço"],["sector","Sector"]] as const).map(([key,label]) => (
            <div key={key} className="space-y-2"><Label htmlFor={key}>{label}</Label><Input id={key} value={form?.[key] ?? ""} onChange={(e) => update(key,e.target.value)} /></div>
          ))}
          <div className="md:col-span-2"><Button onClick={() => void saveCompany()} disabled={saving}>{saving ? "A guardar…" : "Guardar dados"}</Button></div>
        </div>
      </Panel>

      <ReceiptCategoriesPanel companyId={company.id} />
      <InboundEmailPanel companyId={company.id} />
      <AccountantAccessPanel />
      <Panel>
        <PanelHeader
          title="Kuvika Alerta para Android"
          description="Receba alertas de notificações Multicaixa Express no painel da sua empresa."
        />
        <div className="space-y-4 p-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden />
            <p className="text-sm text-muted-foreground">
              A aplicação usa a sessão da sua conta Kuvika e só processa notificações de aplicações bancárias explicitamente autorizadas. Não lê contactos, câmara, microfone ou localização.
            </p>
          </div>
          <Button asChild>
            <a href="https://github.com/kuvika18-prog/kuvika-alerta/releases/latest/download/kuvika-alerta.apk" target="_blank" rel="noreferrer">
              <Download className="mr-2 size-4" aria-hidden />
              Baixar App Kuvika Alerta (Android)
            </a>
          </Button>
          <ol className="list-inside list-decimal space-y-1.5 text-sm text-muted-foreground">
            <li>Descarregue e instale o APK no telemóvel Android da loja.</li>
            <li>Entre com o mesmo e-mail e palavra-passe da plataforma Kuvika.</li>
            <li>Toque em “Ativar Escuta do Multicaixa Express” e autorize o acesso às notificações.</li>
          </ol>
          <p className="text-xs text-muted-foreground">
            O alerta recebido não substitui a conciliação do extrato bancário. Instale apenas versões publicadas nas Releases oficiais do Kuvika.
          </p>
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Contas de recebimento" description="Cadastre os IBANs e os números Multicaixa Express oficiais da empresa. Os dados são isolados por empresa." />
        <div className="space-y-3 p-5">
          {bankAccounts.map((account) => (
            <div key={account.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
              <div>
                <p className="font-medium">{account.accountType === "multicaixa_phone" ? "Multicaixa Express" : account.bank} · {account.holder}</p>
                <p className="text-sm text-muted-foreground">{account.accountType === "multicaixa_phone" ? account.phoneNumber : account.iban}</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={async () => {
                  try {
                    await companyService.removeBankAccount(account.id);
                    await loadBankAccounts();
                    toast.success("Conta removida.");
                  } catch (error) { toast.error(error instanceof Error ? error.message : "Erro ao remover conta."); }
                }}>Remover</Button>
              </div>
            </div>
          ))}
          <div className="grid gap-3 border-t pt-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Tipo de conta</Label>
              <Select value={accountType} onValueChange={(value) => setAccountType(value as "iban" | "multicaixa_phone")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="iban">IBAN bancário</SelectItem>
                  <SelectItem value="multicaixa_phone">Multicaixa Express (telefone)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2"><Label>Titular / Nome do beneficiário</Label><Input value={holder} onChange={(e) => setHolder(e.target.value)} placeholder="Nome oficial da empresa" /></div>
            {accountType === "iban" ? (
              <>
                <div className="space-y-2"><Label>Banco</Label><Select value={bank} onValueChange={setBank}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="BAI">BAI</SelectItem><SelectItem value="BFA">BFA</SelectItem><SelectItem value="ATL">Atlântico</SelectItem><SelectItem value="BIC">BIC</SelectItem><SelectItem value="OUTRO">Outro</SelectItem></SelectContent></Select></div>
                <div className="space-y-2"><Label>IBAN</Label><Input value={iban} onChange={(e) => setIban(e.target.value)} placeholder="AO06..." /></div>
              </>
            ) : (
              <div className="space-y-2">
                <Label>Número Multicaixa Express</Label>
                <Input value={phoneNumber} onChange={(e) => setPhoneNumber(e.target.value)} placeholder="923456789" />
                <p className="text-xs text-muted-foreground">Introduza os 9 dígitos angolanos. Também pode inserir o indicativo +244.</p>
              </div>
            )}
            <div className="md:col-span-2"><Button onClick={() => void addAccount()}>Adicionar conta</Button></div>
          </div>
        </div>
      </Panel>
    </>
  );
}
