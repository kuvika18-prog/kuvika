import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import {
  Activity, Building2, CalendarClock, FileSpreadsheet, FileText, UserCircle,
  Landmark, Loader2, RefreshCw, Search, ShieldCheck, Wallet,
  AlertTriangle, Download, MessageCircle, Plus, Save
} from "lucide-react";
import { strToU8, zipSync } from "fflate";
import { ReceiptsSpreadsheet } from "@/components/accountant/receipts-spreadsheet";

const API_BASE_URL = ((import.meta.env["VITE_API_BASE_URL"] as string | undefined) ?? "https://kuvika-baiyler-whapp-production.up.railway.app").replace(/\/$/, "");

type Tab = "fiscal" | "companies" | "reconciliation" | "requests" | "spreadsheet" | "reports" | "partner" | "settings";
type Company = { id: string; trade_name: string; nif: string; owner_user_id: string };
type Transaction = {
  id: string; company_id: string; bank_code: string; transaction_at: string;
  sender_name: string | null; description: string | null; reference: string | null;
  amount: number; currency_code: string;
};
type Receipt = {
  id: string; company_id: string; bank_code: string | null; amount: number | null;
  transaction_at: string | null; received_at: string; status: string; reconciliation_status: string;
  file_path: string | null; file_name: string | null; mime_type?: string | null; originator_name: string | null;
  beneficiary_name: string | null; receipt_payer_name: string | null; whatsapp_sender_name: string | null;
  reference: string | null; fraud_score: number | null; source?: string | null; sender_email?: string | null; fiscal_nif?: string | null; fiscal_invoice_number?: string | null; is_archived?: boolean; closing_id?: string | null; is_extemporaneous?: boolean; category_id?: string | null; source_bank_code?: string | null; destination_bank_code?: string | null; compensation_status?: string | null; estimated_settlement_from?: string | null; estimated_settlement_until?: string | null; categoria_pagamento?: "produto" | "servico" | "outro" | null; aguardando_classificacao?: boolean; is_organizacao?: boolean;
};
type Rule = { id: string; company_id: string; match_keyword: string; pgc_account_code: string; pgc_account_name: string; tax_type: string | null; is_active: boolean; priority: number };
type Annotation = { id: string; company_id: string; bank_transaction_id: string | null; receipt_id: string | null; pgc_account_code: string | null; pgc_account_name: string | null; retencao_fonte: boolean; retencao_taxa: number | null; retencao_valor: number | null; valor_bruto: number | null; valor_liquido: number | null; retencao_confirmada: boolean };
type ReceiptCategory = { id: string; company_id: string; name: string; pgc_root_code: string; retention_enabled: boolean; retention_rate: number; is_active: boolean };

const money = (value: number | null | undefined) => new Intl.NumberFormat("pt-AO", { maximumFractionDigits: 2 }).format(Number(value || 0)) + " Kz";
const dateLabel = (value: string | null | undefined) => value ? new Date(value).toLocaleDateString("pt-AO") : "—";
function lastBusinessDay(year: number, month: number) {
  const date = new Date(year, month + 1, 0);
  while (date.getDay() === 0 || date.getDay() === 6) date.setDate(date.getDate() - 1);
  return date;
}
function countdown(target: Date) {
  return Math.ceil((new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime() - new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime()) / 86400000);
}
function lastBusinessDayOnOrBefore(date: Date) {
  const due = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  while (due.getDay() === 0 || due.getDay() === 6) due.setDate(due.getDate() - 1);
  return due;
}
function obligationDate(kind: "retencao" | "industrial_geral" | "industrial_simplificado") {
  const now = new Date();
  if (kind === "retencao") {
    return lastBusinessDayOnOrBefore(new Date(now.getFullYear(), now.getMonth() + 2, 0));
  }
  const month = kind === "industrial_geral" ? 4 : 3;
  let due = lastBusinessDayOnOrBefore(new Date(now.getFullYear(), month + 1, 0));
  if (now > due) due = lastBusinessDayOnOrBefore(new Date(now.getFullYear() + 1, month + 1, 0));
  return due;
}
function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = filename; anchor.click();
  URL.revokeObjectURL(url);
}
function csvCell(value: unknown) {
  const text = String(value ?? "");
  return '"' + text.replaceAll('"', '""') + '"';
}

function xmlEscape(value: unknown) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}
function excelColumn(index: number) {
  let n = index + 1, out = "";
  while (n > 0) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
  return out;
}
function makeXlsx(rows: Record<string, unknown>[], explicitHeaders?: string[]) {
  const headers = explicitHeaders ?? Object.keys(rows[0] ?? { "Data Movimento": "", "Descrição": "", "Cliente/Ordenante": "", "NIF": "", "Banco/Conta PGC": "", "Valor Kz": 0, "Referência": "", "Status": "" });
  const matrix = [headers, ...rows.map(row => headers.map(header => row[header]))];
  const sheetRows = matrix.map((row, ri) => {
    const cells = row.map((value, ci) => {
      const ref = excelColumn(ci) + (ri + 1);
      if (typeof value === "number" && Number.isFinite(value)) return '<c r="' + ref + '"><v>' + value + '</v></c>';
      return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(value) + '</t></is></c>';
    }).join("");
    return '<row r="' + (ri + 1) + '">' + cells + '</row>';
  }).join("");
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    "_rels/.rels": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    "xl/workbook.xml": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Movimentos" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    "xl/worksheets/sheet1.xml": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + sheetRows + '</sheetData></worksheet>')
  };
  return zipSync(files, { level: 6 });
}


export const Route = createFileRoute("/accountant/")({
  beforeLoad: () => undefined,
  component: AccountantPortal,
});

function AccountantPortal() {
  const [tab, setTab] = useState<Tab>("fiscal");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [userId, setUserId] = useState("");
  const [profile, setProfile] = useState<any>(null);
  const [subscription, setSubscription] = useState<any>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [receiptCategories, setReceiptCategories] = useState<ReceiptCategory[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [bankAccounts, setBankAccounts] = useState<any[]>([]);
  const [pgcMappings, setPgcMappings] = useState<any[]>([]);
  const [mappingBankId, setMappingBankId] = useState("");
  const [mappingCode, setMappingCode] = useState("");
  const [mappingName, setMappingName] = useState("");
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [referrals, setReferrals] = useState<any[]>([]);
  const [commissions, setCommissions] = useState<any[]>([]);
  const [fiscalProfiles, setFiscalProfiles] = useState<any[]>([]);
  const [selectedMonth, setSelectedMonth] = useState(new Date().toISOString().slice(0, 7));
  const [ruleKeyword, setRuleKeyword] = useState("");
  const [ruleCode, setRuleCode] = useState("");
  const [ruleName, setRuleName] = useState("");
  const [ruleTax, setRuleTax] = useState("");
  const [regime, setRegime] = useState("regime_geral");
  const [limit, setLimit] = useState("");
  const [search, setSearch] = useState("");
  const [receiptBankFilter, setReceiptBankFilter] = useState("all");
  const [requestText, setRequestText] = useState("Para concluirmos a conciliação deste movimento, solicitamos o envio da factura ou documento equivalente e do NIF do emitente. Obrigado.");
  const [requestPhone, setRequestPhone] = useState("");
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState("");
  const [upgradePlanCode, setUpgradePlanCode] = useState("accountant_pro");
  const [erpLayout, setErpLayout] = useState<"primavera" | "sage" | "phc" | "universal">("universal");
  const [accountantCodeCopied, setAccountantCodeCopied] = useState(false);
  const [settingsForm, setSettingsForm] = useState({ full_name: "", professional_name: "", office: "", phone: "", ocpca_number: "", payout_iban: "", avatar_url: "" });

  const selectedCompany = selectedCompanyId === "all" ? undefined : companies.find(c => c.id === selectedCompanyId) ?? companies[0];
  const planFeatures = (subscription?.plan?.features ?? {}) as Record<string, boolean>;
  const expiryDate = subscription?.expires_at
    ? new Date(subscription.expires_at)
    : subscription?.status === "trial" && subscription?.started_at
      ? new Date(new Date(subscription.started_at).getTime() + 30 * 86400000) : null;
  const graceDate = subscription?.grace_until
    ? new Date(subscription.grace_until)
    : expiryDate ? new Date(expiryDate.getTime() + 3 * 86400000) : null;
  const subscriptionExpired = !subscription || (!subscription.manual_override && ["suspended","cancelled"].includes(subscription.status))
    || (!subscription?.manual_override && !!graceDate && Date.now() > graceDate.getTime())
    || (!subscription?.manual_override && subscription.status === "active" && !!expiryDate && Date.now() > expiryDate.getTime() + 3 * 86400000);
  const planLimit = subscription?.plan?.max_managed_companies ?? null;
  const canUseFeature = (feature: string) => {
    if (subscription?.manual_override) return true;
    if (subscriptionExpired) return false;
    if (feature === "csv_export") return !!(planFeatures.csv_export || planFeatures.primavera_export || planFeatures.sage_export || planFeatures.advanced_excel_export);
    return !!planFeatures[feature];
  };
  const askUpgrade = (reason: string, planCode = "accountant_pro") => {
    setUpgradeReason(reason); setUpgradePlanCode(planCode); setUpgradeOpen(true);
  };
  const featureAllowed = (feature: string, label: string) => {
    if (subscriptionExpired) { askUpgrade("A subscrição expirou. Renove o plano para " + label + "."); return false; }
    if (!canUseFeature(feature)) { askUpgrade(label + " não está incluído no plano " + (subscription?.plan?.nome ?? "actual") + "."); return false; }
    return true;
  };
  const activeCompanyIds = useMemo(() => new Set(companies.map(c => c.id)), [companies]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error("Sessão não autenticada. Inicie sessão novamente.");
      setUserId(auth.user.id);
      const [
        { data: p, error: pError },
        { data: memberships, error: mError },
        { data: legacyLinks, error: legacyError },
        { data: subscriptionRow, error: subscriptionError },
        { data: rf, error: referralError },
        { data: cm, error: commissionError }
      ] = await Promise.all([
        supabase.from("profiles").select("id,full_name,email,office,professional_name,referral_code,payout_iban,phone,ocpca_number,avatar_url,role").eq("id", auth.user.id).single(),
        supabase.from("company_members").select("company_id,companies(id,trade_name,nif,owner_user_id)").eq("user_id", auth.user.id).eq("role", "accountant").eq("link_status", "ativo"),
        supabase.from("accountant_clients").select("company_id,companies(id,trade_name,nif,owner_user_id)").eq("accountant_user_id", auth.user.id).eq("status", "active"),
        supabase.from("subscriptions").select("status,started_at,expires_at,grace_until,receipt_usage,trial_receipt_limit,manual_override,plan:planos(id,nome,code,audience,preco_mensal,max_managed_companies,max_users,checkout_url,features)").eq("subject_type", "accountant").eq("user_id", auth.user.id).maybeSingle(),
        supabase.from("accountant_referrals").select("id,referred_company_id,referral_code,status,commission_amount,currency_code,created_at,paid_at").eq("accountant_user_id", auth.user.id).order("created_at", { ascending: false }),
        supabase.from("comissoes_contabilistas").select("*").eq("contabilista_id", auth.user.id).order("periodo", { ascending: false })
      ]);
      for (const error of [pError,mError,legacyError,subscriptionError,referralError,commissionError]) if (error) throw error;
      if (p?.role !== "contabilista") throw new Error("Esta área está reservada a contas com o perfil contabilista.");
      setProfile(p);
      setSettingsForm({ full_name:p.full_name ?? "", professional_name:p.professional_name ?? "", office:p.office ?? "", phone:p.phone ?? "", ocpca_number:p.ocpca_number ?? "", payout_iban:p.payout_iban ?? "", avatar_url:p.avatar_url ?? "" });
      setSubscription(subscriptionRow);
      setReferrals(rf ?? []);
      setCommissions(cm ?? []);
      const linked = [...(memberships ?? []), ...(legacyLinks ?? [])]
        .map((m: any) => m.companies).filter(Boolean) as Company[];
      const uniqueLinked = [...new Map(linked.map(company => [company.id, company])).values()];
      setCompanies(uniqueLinked);
      const companyIds = uniqueLinked.map(company => company.id);
      const nextSelected = selectedCompanyId === "all" || companyIds.includes(selectedCompanyId)
        ? selectedCompanyId : (companyIds[0] ?? "all");
      setSelectedCompanyId(nextSelected);
      if (!companyIds.length) {
        setTransactions([]); setReceipts([]); setReceiptCategories([]); setRules([]); setAnnotations([]); setRequests([]);
        setFiscalProfiles([]); setBankAccounts([]); setPgcMappings([]);
        return;
      }
      const [tx, rc, ru, an, rq, fp, ba, pg, cats] = await Promise.all([
        supabase.from("bank_transactions").select("id,company_id,bank_code,transaction_at,sender_name,description,reference,amount,currency_code").in("company_id", companyIds).order("transaction_at", { ascending: false }).limit(1500),
        supabase.from("receipts").select("id,company_id,bank_code,source_bank_code,destination_bank_code,compensation_status,estimated_settlement_from,estimated_settlement_until,category_id,categoria_pagamento,aguardando_classificacao,is_organizacao,amount,transaction_at,received_at,status,reconciliation_status,file_path,file_name,mime_type,originator_name,beneficiary_name,receipt_payer_name,whatsapp_sender_name,source,sender_email,reference,fraud_score,fiscal_nif,fiscal_invoice_number,is_archived,closing_id,is_extemporaneous,verified_at").in("company_id", companyIds).order("received_at", { ascending: false }).limit(1500),
        supabase.from("pgc_classification_rules").select("*").in("company_id", companyIds).eq("contabilista_id", auth.user.id).order("priority"),
        supabase.from("contabilista_lancamentos").select("*").in("company_id", companyIds).eq("contabilista_id", auth.user.id),
        supabase.from("solicitacoes_contabilista").select("*").eq("contabilista_id", auth.user.id).order("created_at", { ascending: false }).limit(500),
        supabase.from("company_fiscal_profiles").select("*").eq("contabilista_id", auth.user.id).in("company_id", companyIds),
        supabase.from("bank_accounts").select("id,company_id,bank_code,holder_name,iban,is_active").in("company_id", companyIds).eq("is_active", true),
        supabase.from("pgc_accounts").select("id,company_id,bank_account_id,account_code,account_name,is_active").eq("accountant_user_id", auth.user.id).in("company_id", companyIds),
        supabase.from("receipt_categories").select("id,company_id,name,pgc_root_code,retention_enabled,retention_rate,is_active").in("company_id", companyIds).eq("is_active", true).order("sort_order")
      ]);
      for (const result of [tx, rc, ru, an, rq, fp, ba, pg, cats]) if (result.error) throw result.error;
      setTransactions((tx.data ?? []) as Transaction[]);
      setReceipts((rc.data ?? []) as Receipt[]);
      setReceiptCategories((cats.data ?? []) as ReceiptCategory[]);
      setRules((ru.data ?? []) as Rule[]);
      setAnnotations((an.data ?? []) as Annotation[]);
      setRequests(rq.data ?? []);
      setFiscalProfiles(fp.data ?? []);
      setBankAccounts(ba.data ?? []);
      setPgcMappings(pg.data ?? []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar o Portal do Contabilista.");
    } finally { setLoading(false); }
  }, [selectedCompanyId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    try {
      channel = supabase.channel(`accountant-company-links-${userId}-${crypto.randomUUID()}`);
      channel
        .on("postgres_changes", { event: "*", schema: "public", table: "accountant_clients", filter: "accountant_user_id=eq." + userId }, () => {
          if (active) void load();
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "company_members", filter: "user_id=eq." + userId }, () => {
          if (active) void load();
        })
        .subscribe((status, err) => {
          if (err || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            console.error("[Kuvika Realtime] Estado do canal de vínculos do contabilista:", status, err);
          }
        });
    } catch (err) {
      console.error("[Kuvika Realtime] Não foi possível iniciar o canal de vínculos:", err);
    }

    return () => {
      active = false;
      if (channel) {
        void supabase.removeChannel(channel).catch((err) => {
          console.error("[Kuvika Realtime] Falha ao remover canal de vínculos:", err);
        });
      }
    };
  }, [userId, load]);



  // Actualização em tempo real: cada execução do efeito possui um tópico exclusivo.
  useEffect(() => {
    if (!userId || !companies.length) return;
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    try {
      channel = supabase.channel(`accountant-portal-${userId}-${crypto.randomUUID()}`);
      channel
        .on("postgres_changes", { event: "*", schema: "public", table: "receipts" }, () => { if (active) void load(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "receipt_categories" }, () => { if (active) void load(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "company_members" }, () => { if (active) void load(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "accountant_clients" }, () => { if (active) void load(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "bank_transactions" }, () => { if (active) void load(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "subscriptions", filter: "user_id=eq." + userId }, () => { if (active) void load(); })
        .subscribe((status, err) => {
          if (err || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            console.error("[Kuvika Realtime] Estado do canal do portal contabilista:", status, err);
          }
        });
    } catch (err) {
      console.error("[Kuvika Realtime] Não foi possível iniciar o canal do portal contabilista:", err);
    }

    return () => {
      active = false;
      if (channel) {
        void supabase.removeChannel(channel).catch((err) => {
          console.error("[Kuvika Realtime] Falha ao remover canal do portal contabilista:", err);
        });
      }
    };
  }, [userId, companies.length, load]);

  useEffect(() => {
    const onSection = (event: Event) => {
      const section = (event as CustomEvent<Tab>).detail;
      if (["fiscal", "companies", "reconciliation", "requests", "spreadsheet", "reports", "partner", "settings"].includes(section)) setTab(section);
    };
    window.addEventListener("kuvika:accountant-tab", onSection);
    return () => window.removeEventListener("kuvika:accountant-tab", onSection);
  }, []);

  async function saveAccountantSettings() {
    setSaving(true);
    try {
      const payload = { full_name:settingsForm.full_name.trim(), professional_name:settingsForm.professional_name.trim(), office:settingsForm.office.trim(), phone:settingsForm.phone.trim() || null, ocpca_number:settingsForm.ocpca_number.trim() || null, payout_iban:settingsForm.payout_iban.trim() || null, avatar_url:settingsForm.avatar_url.trim() || null, updated_at:new Date().toISOString() };
      const { error } = await supabase.from("profiles").update(payload).eq("id",userId);
      if (error) throw error;
      toast.success("Dados profissionais actualizados.");
      await load();
    } catch(e) { toast.error(e instanceof Error ? e.message : "Não foi possível guardar o perfil."); }
    finally { setSaving(false); }
  }

  const selectedFiscal = fiscalProfiles.find(x => x.company_id === selectedCompany?.id && x.ano_fiscal === new Date().getFullYear());
  useEffect(() => {
    if (selectedFiscal) { setRegime(selectedFiscal.regime_fiscal); setLimit(selectedFiscal.limite_faturacao_anual?.toString() ?? ""); }
    else { setRegime("regime_geral"); setLimit(""); }
  }, [selectedFiscal?.id, selectedCompanyId]);

  const monthStart = new Date(selectedMonth + "-01T00:00:00");
  const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1);
  const monthTransactions = transactions.filter(t => (selectedCompanyId === "all" || t.company_id === selectedCompany?.id) && new Date(t.transaction_at) >= monthStart && new Date(t.transaction_at) < monthEnd);
  const monthReceipts = receipts.filter(r => (selectedCompanyId === "all" || r.company_id === selectedCompany?.id) && new Date(r.transaction_at ?? r.received_at) >= monthStart && new Date(r.transaction_at ?? r.received_at) < monthEnd);
  const validatedReceipts = receipts.filter(r => (selectedCompanyId === "all" || r.company_id === selectedCompany?.id) && (r.status === "confirmado" || r.status === "aprovado"));
  const monthValidated = monthReceipts.filter(r => r.status === "confirmado" || r.status === "aprovado");
  const monthTotal = monthValidated.filter(r => r.compensation_status !== "pending_compensation").reduce((sum, r) => sum + Number(r.amount ?? 0), 0);
  const monthPotentialRetention = monthValidated.reduce((sum, receipt) => {
    const eligible = receipt.categoria_pagamento === "servico"
      && Number(receipt.amount ?? 0) > 20000
      && receipt.is_organizacao === true;
    return sum + (eligible ? Number(receipt.amount ?? 0) * 0.065 : 0);
  }, 0);
  const monthFraud = monthReceipts.filter(r => r.status === "fraude" || Number(r.fraud_score ?? 0) >= 80).length;
  const annualTotal = validatedReceipts.filter(r => r.compensation_status !== "pending_compensation" && new Date(r.transaction_at ?? r.received_at).getFullYear() === new Date().getFullYear()).reduce((sum, r) => sum + Number(r.amount ?? 0), 0);
  const companyConciliation = companies.map(c => {
    const cr = receipts.filter(r => r.company_id === c.id && (r.status === "confirmado" || r.status === "aprovado"));
    const pending = receipts.filter(r => r.company_id === c.id && (r.reconciliation_status === "por_conciliar" || r.status === "pendente"));
    const total = cr.length + pending.length;
    return { ...c, percentage: total ? Math.round(cr.length / total * 100) : 0, pending: pending.length };
  });
  const visibleCompanyConciliation = companyConciliation.filter(c => selectedCompanyId === "all" || c.id === selectedCompanyId);
  const retentionCandidates = monthTransactions.map(t => {
    const net = Number(t.amount);
    const gross = net / 0.935;
    const roundedGross = Math.round(gross / 1000) * 1000;
    const expectedNet = roundedGross * 0.935;
    const match = roundedGross > net && Math.abs(expectedNet - net) <= Math.max(2, net * 0.003);
    return { ...t, gross: roundedGross, retained: roundedGross - net, match };
  }).filter(t => t.match).filter(t => {
    const receipt = monthReceipts.find(r => r.company_id === t.company_id && r.reference && r.reference === t.reference);
    return receipt?.categoria_pagamento === "servico"
      && Number(receipt.amount ?? 0) > 20000
      && receipt.is_organizacao === true;
  });

  async function saveFiscalProfile() {
    if (!selectedCompany) return;
    setSaving(true);
    try {
      const payload = { company_id: selectedCompany.id, contabilista_id: userId, regime_fiscal: regime, limite_faturacao_anual: limit.trim() ? Number(limit) : null, ano_fiscal: new Date().getFullYear() };
      const { error } = await supabase.from("company_fiscal_profiles").upsert(payload, { onConflict: "company_id,contabilista_id,ano_fiscal" });
      if (error) throw error;
      toast.success("Perfil fiscal guardado.");
      await load();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Falha ao guardar regime fiscal."); }
    finally { setSaving(false); }
  }

  async function addRule() {
    if (!selectedCompany || !ruleKeyword.trim() || !ruleCode.trim() || !ruleName.trim()) return toast.error("Preencha palavra-chave, conta PGC e designação.");
    setSaving(true);
    try {
      const { error } = await supabase.from("pgc_classification_rules").insert({
        company_id: selectedCompany.id, contabilista_id: userId, match_keyword: ruleKeyword.trim(),
        pgc_account_code: ruleCode.trim(), pgc_account_name: ruleName.trim(), tax_type: ruleTax.trim() || null
      });
      if (error) throw error;
      setRuleKeyword(""); setRuleCode(""); setRuleName(""); setRuleTax("");
      toast.success("Regra PGC criada."); await load();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Falha ao criar regra."); }
    finally { setSaving(false); }
  }

  async function savePgcMapping() {
    if (!selectedCompany || !mappingBankId || !mappingCode.trim() || !mappingName.trim()) {
      return toast.error("Seleccione a conta bancária e preencha o código e a designação PGC.");
    }
    setSaving(true);
    try {
      const existing = pgcMappings.find(x => x.bank_account_id === mappingBankId && x.company_id === selectedCompany.id);
      const payload = { accountant_user_id: userId, company_id: selectedCompany.id, bank_account_id: mappingBankId, account_code: mappingCode.trim(), account_name: mappingName.trim(), is_active: true };
      const result = existing
        ? await supabase.from("pgc_accounts").update(payload).eq("id", existing.id)
        : await supabase.from("pgc_accounts").insert(payload);
      if (result.error) throw result.error;
      setMappingBankId(""); setMappingCode(""); setMappingName("");
      toast.success("Mapeamento PGC guardado.");
      await load();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Falha ao guardar mapeamento PGC."); }
    finally { setSaving(false); }
  }

  async function applyRules() {
    if (!selectedCompany) return;
    setSaving(true);
    try {
      const rows = monthTransactions.map(t => {
        const haystack = [t.sender_name, t.description].filter(Boolean).join(" ").toLocaleLowerCase("pt-AO");
        const rule = rules.filter(r => r.company_id === selectedCompany.id && r.is_active && haystack.includes(r.match_keyword.toLocaleLowerCase("pt-AO"))).sort((a,b) => a.priority-b.priority)[0];
        return rule ? { company_id: selectedCompany.id, contabilista_id: userId, bank_transaction_id: t.id, pgc_account_code: rule.pgc_account_code, pgc_account_name: rule.pgc_account_name, tax_type: rule.tax_type } : null;
      }).filter(Boolean);
      if (rows.length) {
        const { error } = await supabase.from("contabilista_lancamentos").upsert(rows as any[], { onConflict: "contabilista_id,bank_transaction_id" });
        if (error) throw error;
      }
      toast.success(rows.length ? rows.length + " movimentos classificados por regras PGC." : "Nenhum movimento corresponde às regras activas.");
      await load();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Falha ao aplicar regras PGC."); }
    finally { setSaving(false); }
  }

  async function markRetention(t: typeof retentionCandidates[number]) {
    setSaving(true);
    try {
      const { error } = await supabase.from("contabilista_lancamentos").upsert({
        company_id: t.company_id, contabilista_id: userId, bank_transaction_id: t.id,
        retencao_fonte: false, retencao_taxa: null, retencao_valor: null,
        valor_bruto: null, valor_liquido: null, retencao_confirmada: false,
        observacoes: "Sinal matemático não fiscal. Não constitui retenção nem apuramento; exige factura, natureza do serviço, enquadramento do fornecedor e validação documental."
      }, { onConflict: "contabilista_id,bank_transaction_id" });
      if (error) throw error;
      toast.success("Indicação de retenção guardada para revisão.");
      await load();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Falha ao guardar retenção."); }
    finally { setSaving(false); }
  }

  async function requestJustification(tx: Transaction) {
    if (!featureAllowed("whatsapp_pending_alerts", "Solicitações de factura/NIF via WhatsApp")) return;
    if (!requestText.trim()) return toast.error("Escreva a mensagem de solicitação.");
    if (!/^\+?[0-9\s().-]{9,24}$/.test(requestPhone.trim())) return toast.error("Indique o número WhatsApp do cliente com indicativo internacional.");
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("A sessão expirou. Entre novamente.");
      const { data: previousRequest, error: previousError } = await supabase.from("solicitacoes_contabilista")
        .select("id,status,enviado_em").eq("bank_transaction_id", tx.id).eq("contabilista_id", userId)
        .in("status", ["pendente", "enviado"]).limit(1).maybeSingle();
      if (previousError) throw previousError;
      if (previousRequest) throw new Error("Já existe uma solicitação pendente ou enviada para este movimento. Consulte o histórico antes de repetir.");
      const { data: request, error } = await supabase.from("solicitacoes_contabilista").insert({
        company_id: tx.company_id, contabilista_id: userId, bank_transaction_id: tx.id,
        mensagem: requestText.trim(), status: "pendente", canal_solicitacao: "whatsapp"
      }).select("id").single();
      if (error) throw error;
      const response = await fetch(`${API_BASE_URL}/api/accountant/whatsapp/${encodeURIComponent(tx.company_id)}/message`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: request.id,
          phoneNumber: requestPhone.trim(),
          message: `${requestText.trim()}

Movimento: ${dateLabel(tx.transaction_at)} · ${money(tx.amount)} · Referência: ${tx.reference || tx.id}`
        })
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        const reason = result.error ?? `Falha no motor WhatsApp (HTTP ${response.status}).`;
        throw new Error(reason + " O pedido ficou registado e a falha será apresentada no histórico.");
      }
      toast.success("Pedido de factura e NIF enviado por WhatsApp e registado no histórico.");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao enviar solicitação.");
    } finally { setSaving(false); }
  }

  const canonicalExportRows = monthTransactions.map(t => {
    const a = annotations.find(x => x.bank_transaction_id === t.id);
    const matchedReceipt = receipts.find(r => r.company_id === t.company_id && r.reference && r.reference === t.reference);
    return {
      date: dateLabel(t.transaction_at),
      description: t.description ?? "",
      customer: matchedReceipt?.receipt_payer_name ?? (matchedReceipt?.whatsapp_sender_name ? `${matchedReceipt.whatsapp_sender_name} (via WhatsApp)` : (t.sender_name ?? "")),
      nif: matchedReceipt?.fiscal_nif ?? "",
      account: [t.bank_code, a?.pgc_account_code, a?.pgc_account_name].filter(Boolean).join(" · "),
      amount: Number(t.amount),
      reference: t.reference ?? t.id,
      status: matchedReceipt?.status ?? "Por conciliar",
      paymentNature: matchedReceipt?.categoria_pagamento === "produto" ? "Produto"
        : matchedReceipt?.categoria_pagamento === "servico" ? "Serviço"
          : matchedReceipt?.categoria_pagamento === "outro" ? "Outro" : "Não classificado",
      pgcNatureAccount: matchedReceipt?.categoria_pagamento === "produto" ? "71 - Vendas de Produtos"
        : matchedReceipt?.categoria_pagamento === "servico" ? "72 - Prestações de Serviços" : "",
    };
  });
  const erpColumns = {
    universal: ["Data Movimento","Descrição","Cliente","NIF","Banco / Conta PGC","Valor (Kz)","Referência","Natureza do Pagamento","Conta PGC da Natureza"],
    primavera: ["Data Movimento","Descrição","Entidade","NIF","Conta","Valor","Referência","Natureza do Pagamento","Conta PGC"],
    sage: ["Date","Details","Customer","Tax Number","Nominal Account","Net Amount","Reference","Payment Nature","PGC Account"],
    phc: ["Data","Documento","Nome","NIF","Conta PGC","Valor","Referência","Natureza do Pagamento","Conta PGC"],
  } as const;
  const exportHeaders = erpColumns[erpLayout];
  const exportRows = canonicalExportRows.map(row => {
    const values = [row.date,row.description,row.customer,row.nif,row.account,row.amount,row.reference,row.paymentNature,row.pgcNatureAccount];
    return Object.fromEntries(exportHeaders.map((header,index) => [header,values[index]]));
  });

async function authorizeAccountantExport(): Promise<boolean> {
    if (!selectedCompany) {
      toast.error("Seleccione uma única empresa antes de exportar.");
      return false;
    }
    const { data, error } = await supabase.rpc("kuvika_authorize_accountant_export", {
      p_company_id: selectedCompany.id,
      p_month: selectedMonth + "-01",
    });
    if (error) {
      toast.error(error.message || "O servidor não autorizou esta exportação.");
      return false;
    }
    if (!(data as { authorized?: boolean } | null)?.authorized) {
      toast.error("Não tem autorização activa para exportar os dados desta empresa.");
      return false;
    }
    return true;
  }

  async function saveReceiptPaymentNature(receiptId: string, nature: "produto" | "servico" | "outro" | null): Promise<void> {
    if (!selectedCompany) return toast.error("Seleccione uma empresa antes de editar a natureza.");
    setSaving(true);
    try {
      const receipt = receipts.find(item => item.id === receiptId && item.company_id === selectedCompany.id);
      const { error } = await supabase.rpc("kuvika_accountant_update_receipt_classification", {
        p_company_id: selectedCompany.id,
        p_receipt_id: receiptId,
        p_categoria_pagamento: nature,
        p_is_organizacao: receipt?.is_organizacao ?? false,
      });
      if (error) throw error;
      toast.success("Natureza do pagamento actualizada.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível actualizar a natureza.");
    } finally { setSaving(false); }
  }

  async function saveReceiptOrganization(receiptId: string, isOrganization: boolean): Promise<void> {
    if (!selectedCompany) return toast.error("Seleccione uma empresa antes de editar o pagador.");
    setSaving(true);
    try {
      const receipt = receipts.find(item => item.id === receiptId && item.company_id === selectedCompany.id);
      const { error } = await supabase.rpc("kuvika_accountant_update_receipt_classification", {
        p_company_id: selectedCompany.id,
        p_receipt_id: receiptId,
        p_categoria_pagamento: receipt?.categoria_pagamento ?? null,
        p_is_organizacao: isOrganization,
      });
      if (error) throw error;
      toast.success("Enquadramento do ordenante actualizado.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível actualizar o enquadramento.");
    } finally { setSaving(false); }
  }

  async function saveReceiptCategory(receiptId: string, categoryId: string | null): Promise<void> {
    if (!selectedCompany) {
      toast.error("Seleccione uma empresa antes de editar a planilha.");
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.rpc("kuvika_accountant_update_receipt_category", {
        p_company_id: selectedCompany.id,
        p_receipt_id: receiptId,
        p_category_id: categoryId,
      });
      if (error) throw error;
      toast.success("Categoria do comprovativo actualizada.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível actualizar a categoria.");
    } finally {
      setSaving(false);
    }
  }

    async function exportXlsx() {
    if (!companies.length) return toast.error("Vincule uma empresa antes de exportar movimentos.");
    if (!featureAllowed("primavera_export", "Exportação Excel Primavera/Sage/PHC")) return;
    const data = makeXlsx(exportRows as Record<string, unknown>[], [...exportHeaders]);
    const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    downloadBlob(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "kuvika-erp-" + selectedMonth + ".xlsx");
  }
  function exportCsv() {
    if (!companies.length) return toast.error("Vincule uma empresa antes de exportar movimentos.");
    if (!featureAllowed("csv_export", "Exportação CSV")) return;
    const headers = [...exportHeaders];
    const csv = "\uFEFF" + [headers.map(csvCell).join(";"), ...exportRows.map(row => headers.map(h => csvCell((row as any)[h])).join(";"))].join("\r\n");
    downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), "kuvika-erp-" + selectedMonth + ".csv");
  }
  function exportPdf() {
    if (!companies.length) return toast.error("Vincule uma empresa antes de gerar relatórios.");
    if (!featureAllowed("pdf_reports", "Relatório PDF")) return;
    const retained = annotations.filter(a => a.company_id === selectedCompany?.id && a.retencao_fonte && monthTransactions.some(t => t.id === a.bank_transaction_id)).reduce((sum,a) => sum + Number(a.retencao_valor ?? 0),0);
    const bankTotals = new Map<string,number>();
    monthValidated.forEach(r => bankTotals.set(r.bank_code || "Não identificado", (bankTotals.get(r.bank_code || "Não identificado") || 0) + Number(r.amount ?? 0)));
    const rows = monthTransactions.map(t => '<tr><td>' + xmlEscape(dateLabel(t.transaction_at)) + '</td><td>' + xmlEscape(t.bank_code) + '</td><td>' + xmlEscape(t.sender_name || t.description || "—") + '</td><td>' + xmlEscape(money(t.amount)) + '</td><td>' + xmlEscape(t.reference || t.id) + '</td></tr>').join("");
    const banks = [...bankTotals].map(([bank,value]) => '<li>' + xmlEscape(bank) + ': ' + xmlEscape(money(value)) + '</li>').join("");
    const html = '<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>Relatório Kuvika ' + xmlEscape(selectedMonth) + '</title><style>body{font:12px Arial,sans-serif;color:#0f172a;margin:28px}header{background:#0f172a;color:white;padding:18px;margin:-28px -28px 22px}h1{font-size:18px;margin:0 0 6px}.metrics{display:flex;gap:28px;margin:18px 0}.metric{padding:12px;background:#f1f5f9;border-radius:8px;flex:1}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border-bottom:1px solid #e2e8f0;padding:7px;text-align:left}th{background:#f8fafc}@media print{body{margin:12mm}header{print-color-adjust:exact;-webkit-print-color-adjust:exact}}</style></head><body><header><h1>KUVIKA | RELATÓRIO EXECUTIVO</h1><div>' + xmlEscape(profile?.office || profile?.professional_name || "Gabinete de Contabilidade") + ' · ' + xmlEscape(selectedCompany?.trade_name ?? "") + '</div></header><p>Período: <b>' + xmlEscape(selectedMonth) + '</b></p><div class="metrics"><div class="metric">Entradas validadas<br><b>' + xmlEscape(money(monthTotal)) + '</b></div><div class="metric">Fraudes sinalizadas<br><b>' + monthFraud + '</b></div><div class="metric">Retenções sinalizadas<br><b>' + xmlEscape(money(retained)) + '</b></div></div><h2>Resumo por banco</h2><ul>' + banks + '</ul><h2>Movimentos bancários</h2><table><thead><tr><th>Data</th><th>Banco</th><th>Ordenante/Descrição</th><th>Valor</th><th>Referência</th></tr></thead><tbody>' + rows + '</tbody></table><script>window.onload=()=>window.print()</script></body></html>';
    const popup = window.open("", "_blank");
    if (!popup) return toast.error("Permita pop-ups para gerar o relatório PDF através da impressão do navegador.");
    popup.document.open(); popup.document.write(html); popup.document.close();
  }
  async function goToUpgrade() {
    const { data, error } = await supabase.from("planos").select("checkout_url").eq("code", upgradePlanCode).eq("audience", "contabilista").maybeSingle();
    if (error) toast.error("Não foi possível consultar o checkout. A abrir a gestão de subscrição.");
    window.location.assign(data?.checkout_url || "/app/settings?section=subscription&plan=" + upgradePlanCode);
  }

  async function closeMonth() {
    if (!selectedCompany) return toast.error("Seleccione uma empresa antes de fechar o mês.");
    const periodStart = `${selectedMonth}-01`;
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc("close_accounting_month", {
        p_company_id: selectedCompany.id,
        p_period_start: periodStart
      });
      if (error) throw error;
      toast.success("Fecho mensal registado e arquivo fiscal actualizado.");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível fechar o mês.");
    } finally { setSaving(false); }
  }

  async function openReceipt(receipt: Receipt) {
    if (!receipt.file_path) return toast.error("Este comprovativo não tem ficheiro associado.");
    const { data, error } = await supabase.storage.from("kuvika-receipts").createSignedUrl(receipt.file_path, 60);
    if (error || !data?.signedUrl) return toast.error(error?.message || "Não foi possível abrir o comprovativo.");
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function exportZip() {
    if (!companies.length) return toast.error("Vincule uma empresa antes de gerar o pacote fiscal.");
    if (!featureAllowed("fiscal_zip", "Pacote Fiscal ZIP")) return;
    const zipFiles: Record<string, Uint8Array> = {};
    const docs = monthReceipts.filter(r => !!r.file_path);
    if (!docs.length) return toast.error("Não existem comprovativos originais identificados neste mês.");
    setSaving(true);
    try {
      for (const receipt of docs) {
        const { data, error } = await supabase.storage.from("kuvika-receipts").download(receipt.file_path!);
        if (error) { console.warn("Documento não acessível:", receipt.id, error.message); continue; }
        const date = (receipt.transaction_at ?? receipt.received_at).slice(0,10);
        const amount = Number(receipt.amount ?? 0).toFixed(2) + "Kz";
        const name = (receipt.originator_name || "CLIENTE").normalize("NFKD").replace(/[^\p{L}\p{N}-]+/gu, "_").replace(/^_+|_+$/g, "").slice(0,40) || "CLIENTE";
        const reference = (receipt.reference || receipt.id.slice(0,8)).normalize("NFKD").replace(/[^\p{L}\p{N}-]+/gu, "_").replace(/^_+|_+$/g, "").slice(0,32) || receipt.id.slice(0,8);
        const mime = (receipt.mime_type || "").toLowerCase();
        const extension = mime.includes("pdf") ? "pdf" : mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : mime.includes("jpeg") || mime.includes("jpg") ? "jpg" : (receipt.file_path!.split(".").pop() || "bin").replace(/[^a-z0-9]/gi, "").toLowerCase();
        zipFiles[date + "_" + amount + "_" + name + "_" + reference + "." + extension] = new Uint8Array(await data.arrayBuffer());
      }
      if (!Object.keys(zipFiles).length) throw new Error("Os PDFs existem, mas nenhum documento pôde ser descarregado com as permissões actuais.");
      const zipped = zipSync(zipFiles, { level: 6 });
      const buffer = zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
      downloadBlob(new Blob([buffer], { type: "application/zip" }), "kuvika-pacote-fiscal-" + selectedMonth + ".zip");
      toast.success("Pacote fiscal gerado no navegador.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Falha ao criar ZIP."); }
    finally { setSaving(false); }
  }

  const pendingTransactions = transactions.filter(t => selectedCompanyId === "all" || t.company_id === selectedCompanyId).filter(t => {
    if (!activeCompanyIds.has(t.company_id)) return false;
    const matched = receipts.find(r => r.company_id === t.company_id && r.reference && r.reference === t.reference);
    return !matched || !matched.fiscal_nif || !matched.fiscal_invoice_number;
  });
  const filteredPending = pendingTransactions.filter(t => [t.sender_name,t.description,t.reference].some(v => (v || "").toLocaleLowerCase("pt-AO").includes(search.toLocaleLowerCase("pt-AO"))));
  const visibleReferrals = referrals.filter(r => selectedCompanyId === "all" || r.referred_company_id === selectedCompanyId);
  const visibleCommissions = commissions.filter(c => selectedCompanyId === "all" || c.company_id === selectedCompanyId);
  const referralCount = companies.length;
  const commissionRate = referralCount >= 20 ? 30 : referralCount >= 5 ? 25 : 20;
  const commissionBalance = visibleCommissions.filter(c => c.status !== "pago").reduce((sum,c) => sum + Number(c.valor_comissao ?? 0), 0);
  if (loading) return <div className="min-h-[70vh] grid place-items-center text-slate-500"><Loader2 className="mr-2 inline size-5 animate-spin"/> A carregar o Portal do Contabilista…</div>;

  return <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
    <main className="mx-auto max-w-[1600px] p-4 md:p-7">
      <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {(tab === "fiscal" || tab === "spreadsheet") && <label className="flex items-center gap-2 text-sm font-medium text-slate-600">Empresa<select aria-label="Empresa seleccionada para o portal contabilista" disabled={!companies.length} value={selectedCompanyId || "all"} onChange={e=>setSelectedCompanyId(e.target.value)} className="max-w-[260px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"><option value="all">Todas as empresas</option>{companies.map(c=><option key={c.id} value={c.id}>{c.trade_name}</option>)}</select></label>}
        <button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50"><RefreshCw className="size-4"/> Actualizar</button>
      </div>
      {tab==="fiscal" && <section className="grid gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 sm:grid-cols-[1fr_1fr_auto] sm:items-center">
        <div><p className="text-xs text-slate-500">Subscrição do contabilista</p><p className="mt-1 font-semibold">{subscription?.plan?.nome ?? "Oferta inicial Kuvika"}</p><p className="mt-1 text-xs text-slate-500">Estado: {({trial:"Período gratuito",active:"Ativa",past_due:"Pagamento pendente",expired:"Expirada",suspended:"Suspensa",cancelled:"Cancelada"} as Record<string,string>)[subscription?.status] ?? "A aguardar configuração"}</p></div>
        <div><p className="text-xs text-slate-500">Tempo restante</p><p className="mt-1 font-semibold">{expiryDate ? `${Math.max(0,Math.ceil((expiryDate.getTime()-Date.now())/86400000))} dias` : "Data não configurada"}</p><p className="mt-1 text-xs text-slate-500">{expiryDate ? `Até ${expiryDate.toLocaleDateString("pt-AO")}${graceDate ? ` · tolerância até ${graceDate.toLocaleDateString("pt-AO")}` : ""}` : "Consulte as condições da oferta"}</p></div>
        <div><p className="text-xs text-slate-500">Empresas geridas</p><p className="mt-1 font-semibold">{companies.length} / {planLimit ?? "ilimitado"}</p><p className="mt-1 text-xs text-slate-500">A capacidade depende do plano ativo.</p></div>
        <div><p className="text-xs text-slate-500">Empresas geridas</p><p className="text-lg font-semibold">{companies.length} <span className="text-slate-400">/ {planLimit ?? "—"}</span></p></div>
        <button onClick={()=>askUpgrade("Consulte os planos e condições de renovação.", "accountant_pro")} className="rounded-lg bg-[#111827] px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">Gerir plano</button>
      </section>}
      {tab==="fiscal" && !companies.length && !accountantCodeCopied && <section className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3"><div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-800"><AlertTriangle className="size-4"/></div><div><p className="text-sm font-semibold text-amber-950">A sua carteira ainda não tem empresas vinculadas</p><p className="mt-1 text-sm text-amber-800">O Radar Fiscal está pronto. Assim que uma empresa concluir o vínculo, os comprovativos, alertas e totais aparecerão aqui. Consulte o seu código em Configurações para o partilhar com os clientes.</p></div></section>}
      {tab==="fiscal" && <div className="space-y-5">{!companies.length && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">O Radar Fiscal está pronto. Assim que uma empresa concluir o vínculo, os comprovativos, alertas e totais aparecerão aqui.</div>}
        <div className="grid gap-4 md:grid-cols-2">{([{name:"Retenção provisória — Imposto Industrial (6,5%)",date:obligationDate("retencao"),note:"Art. 67.º: entrega pela entidade pagadora até ao último dia útil do mês seguinte"},{name:"Liquidação definitiva — Imposto Industrial",date:obligationDate(regime==="regime_simplificado"?"industrial_simplificado":"industrial_geral"),note:regime==="regime_simplificado"?"Regime Simplificado · último dia útil de Abril":"Regime Geral · último dia útil de Maio"}] as const).map(o=><section key={o.name} className="rounded-xl border border-slate-200 bg-white p-5"><div className="flex items-center justify-between"><p className="text-sm font-semibold">{o.name}</p><CalendarClock className="size-5 text-emerald-600"/></div><p className="mt-3 text-3xl font-bold tabular-nums">{Math.max(0,countdown(o.date))}<span className="ml-1 text-sm font-medium text-slate-500">dias</span></p><p className="mt-1 text-xs text-slate-500">{o.note} · {dateLabel(o.date.toISOString())}</p></section>)}</div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4"><Metric title="Total recebido no mês" value={money(monthTotal)} icon={Wallet}/><Metric title="Comprovativos validados" value={String(monthValidated.length)} icon={ShieldCheck}/><Metric title="Retenção potencial (referência 6,5%)" value={money(monthPotentialRetention)} icon={Activity}/><Metric title="Pendências fiscais" value={String(monthReceipts.filter(r => !(r.status === "confirmado" || r.status === "aprovado") || !r.fiscal_nif || !r.fiscal_invoice_number).length)} icon={AlertTriangle}/></div>
        
        <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Conciliação da carteira</h2><div className="mt-4 space-y-4">{visibleCompanyConciliation.map(c=><div key={c.id}><div className="mb-1 flex justify-between gap-3 text-sm"><span className="font-medium">{c.trade_name}</span><span className="tabular-nums">{c.percentage}% · {c.pending} pendência(s)</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{width:c.percentage+"%"}}/></div></div>)}</div></section>
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950"><h2 className="font-semibold">Regras legais de retenção — validação obrigatória</h2><p className="mt-2">A indicação potencial de 6,5% só é apresentada quando as três condições são cumulativas: natureza da operação Serviço, montante estritamente superior a 20.000 Kz e ordenante identificado como pessoa colectiva/organização. Vendas de Produtos e pagamentos de 20.000 Kz ou menos não geram esta indicação. A pessoa colectiva pagadora do serviço é, em regra, responsável pela liquidação e entrega, sem prejuízo das exclusões e regras especiais legais.</p><p className="mt-2">O sistema não infere a natureza do serviço a partir de uma transferência: usa a classificação do comprovativo e a confirmação do contabilista. O sinal de 6,5% é potencial e não constitui liquidação fiscal automática.</p><p className="mt-2">A base é o valor global do serviço, excluindo matérias-primas, peças ou materiais necessários devidamente documentados. Não estão abrangidos, entre outros, serviços educativos, médico-sanitários, transportes de passageiros, intermediação financeira/seguradora, hotelaria e telecomunicações, nem prestações cujo valor integral não ultrapasse 20.000 Kz. Existem regras especiais, incluindo autofacturação.</p><p className="mt-2">Para apurar, exigir factura/documento equivalente, NIF e enquadramento fiscal do fornecedor, descrição do serviço, valor e discriminação dos materiais, prova da retenção e mapa legal. O detector matemático abaixo é apenas um alerta para revisão e nunca calcula imposto devido.</p><p className="mt-3 font-semibold">Fontes legais consultadas:</p><ul className="mt-1 list-disc pl-5"><li><a className="underline" href="https://legislangola.ao/codigo-imposto-industrial/artigo/67" target="_blank" rel="noreferrer">Código do Imposto Industrial, artigo 67.º (Lei n.º 26/20)</a></li><li><a className="underline" href="https://portaldocontribuinte.minfin.gov.ao/impostos-e-taxas/imposto-industrial" target="_blank" rel="noreferrer">Portal do Contribuinte — Imposto Industrial (AGT)</a></li></ul></section><p className="text-xs text-slate-500">Os prazos exibidos são calculados pelo calendário civil e fins-de-semana; feriados, alterações legislativas, regimes especiais e instruções da AGT podem alterar a data aplicável. Confirmar no Portal do Contribuinte antes da submissão.</p>
      </div>}
      {tab==="companies" && <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">{!companies.length && <div className="xl:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">A carteira está vazia. O contabilista ainda não tem empresas activas vinculadas. O mapeamento PGC ficará disponível assim que uma empresa aceitar o convite.</div>}
        <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Carteira de empresas</h2><div className="mt-4 space-y-3">{!companyConciliation.length && <p className="py-6 text-center text-sm text-slate-500">Ainda não existem empresas vinculadas. Quando uma empresa aceitar o convite, aparecerá aqui.</p>}{companyConciliation.map(c=><button key={c.id} onClick={()=>setSelectedCompanyId(c.id)} className={`w-full rounded-lg border p-3 text-left ${selectedCompanyId===c.id?"border-emerald-400 bg-emerald-50/50":"border-slate-200"}`}><div className="flex justify-between gap-3"><span className="font-semibold">{c.trade_name}</span><span className="text-sm font-medium">{c.percentage}%</span></div><p className="mt-1 text-xs text-slate-500">NIF {c.nif} · {money(receipts.filter(r=>r.company_id===c.id && r.status==="aprovado").reduce((s,r)=>s+Number(r.amount??0),0))} auditados</p></button>)}</div>
        <div className="mt-5 border-t pt-5"><h3 className="font-semibold">Regime fiscal · {selectedCompany?.trade_name}</h3><div className="mt-3 grid gap-3 sm:grid-cols-2"><select value={regime} onChange={e=>setRegime(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="regime_geral">Regime Geral</option><option value="regime_simplificado">Regime Simplificado</option><option value="regime_exclusao">Regime de Exclusão</option></select><input type="number" min="0" placeholder="Limite anual (Kz), se aplicável" value={limit} onChange={e=>setLimit(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"/></div><div className="mt-3"><div className="mb-1 flex justify-between text-xs text-slate-500"><span>Faturação validada no ano</span><span>{limit ? Math.min(100,annualTotal/Number(limit)*100).toFixed(1)+"%" : "Limite não definido"}</span></div><div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-emerald-500" style={{width:limit?Math.min(100,annualTotal/Number(limit)*100)+"%":"0%"}}/></div><p className="mt-1 text-xs text-slate-500">{money(annualTotal)} acumulados</p></div><button disabled={saving} onClick={()=>void saveFiscalProfile()} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Save className="size-4"/> Guardar regime</button></div></section>
        <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Mapeamento bancário para PGC</h2><p className="mt-1 text-sm text-slate-500">Associe cada IBAN da empresa à respectiva conta do Plano Geral de Contabilidade.</p><div className="mt-4 grid gap-2 sm:grid-cols-2"><select value={mappingBankId} onChange={e=>setMappingBankId(e.target.value)} className="rounded-lg border px-3 py-2 text-sm"><option value="">Seleccionar IBAN / conta bancária</option>{bankAccounts.filter(b=>selectedCompanyId==="all" || b.company_id===selectedCompanyId).map(b=><option key={b.id} value={b.id}>{companies.find(c=>c.id===b.company_id)?.trade_name || "Empresa"} · {b.bank_code} · {b.iban || b.holder_name}</option>)}</select><input value={mappingCode} onChange={e=>setMappingCode(e.target.value)} placeholder="Código PGC (ex.: 43.1.1)" className="rounded-lg border px-3 py-2 text-sm"/><input value={mappingName} onChange={e=>setMappingName(e.target.value)} placeholder="Designação (ex.: Banco BAI)" className="rounded-lg border px-3 py-2 text-sm"/></div><button disabled={saving || !mappingBankId || !selectedCompany} onClick={()=>void savePgcMapping()} className="mt-3 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Guardar associação PGC</button><div className="mt-4 space-y-2">{pgcMappings.filter(x=>(selectedCompanyId==="all" || x.company_id===selectedCompanyId) && x.is_active).map(x=><div key={x.id} className="rounded-lg bg-slate-50 p-3 text-sm"><b>{x.account_code} · {x.account_name}</b><p className="text-xs text-slate-500">{bankAccounts.find(b=>b.id===x.bank_account_id)?.iban || bankAccounts.find(b=>b.id===x.bank_account_id)?.bank_code || "Conta bancária"}</p></div>)}</div></section>
        <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Motor de regras PGC</h2><p className="mt-1 text-sm text-slate-500">As regras são aplicadas por prioridade ao ordenante e à descrição bancária.</p><div className="mt-4 grid gap-2 sm:grid-cols-2"><input value={ruleKeyword} onChange={e=>setRuleKeyword(e.target.value)} placeholder="Palavra-chave (ex.: Serviço)" className="rounded-lg border px-3 py-2 text-sm"/><input value={ruleCode} onChange={e=>setRuleCode(e.target.value)} placeholder="Conta PGC (ex.: 72.1)" className="rounded-lg border px-3 py-2 text-sm"/><input value={ruleName} onChange={e=>setRuleName(e.target.value)} placeholder="Designação da conta" className="rounded-lg border px-3 py-2 text-sm"/><input value={ruleTax} onChange={e=>setRuleTax(e.target.value)} placeholder="Tipo fiscal (opcional)" className="rounded-lg border px-3 py-2 text-sm"/></div><button disabled={saving} onClick={()=>void addRule()} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white"><Plus className="size-4"/> Criar regra</button><div className="mt-5 space-y-2">{rules.filter(r=>selectedCompanyId==="all" || r.company_id===selectedCompanyId).map(r=><div key={r.id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-sm"><div><p className="font-semibold">{r.match_keyword} → {r.pgc_account_code}</p><p className="text-xs text-slate-500">{r.pgc_account_name}</p></div><span className={r.is_active?"text-emerald-600":"text-slate-400"}>{r.is_active?"Activa":"Inactiva"}</span></div>)}</div><button disabled={saving||!monthTransactions.length} onClick={()=>void applyRules()} className="mt-4 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50">Aplicar regras aos movimentos do mês</button></section>
      </div>}
      {tab==="reconciliation" && <div className="space-y-5">{!companies.length && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">A conciliação e a análise de retenção aguardam o vínculo de uma empresa. Nenhum movimento será inventado ou estimado sem dados bancários.</div>}<section className="rounded-xl border border-slate-200 bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Alertas matemáticos para revisão (não fiscais)</h2><p className="text-sm text-slate-500">Sinaliza padrões de valores compatíveis com 6,5%; uma transferência bancária isolada não prova prestação de serviços, base tributável nem retenção.</p></div><span className="rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-700">{retentionCandidates.length} candidato(s)</span></div><div className="mt-4 space-y-2">{retentionCandidates.map(t=><div key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"><div><p className="font-semibold">{t.sender_name || t.description || "Movimento bancário"}</p><p className="text-xs text-slate-500">{t.bank_code} · {dateLabel(t.transaction_at)} · Líquido {money(t.amount)}</p><p className="text-xs text-amber-700">Bruto estimado {money(t.gross)} · Retenção estimada {money(t.retained)}</p></div><button disabled={saving} onClick={()=>void markRetention(t)} className="rounded-lg bg-[#0F172A] px-3 py-2 text-xs font-semibold text-white">Marcar para revisão</button></div>)}{!retentionCandidates.length&&<p className="py-6 text-center text-sm text-slate-500">Nenhum candidato matemático encontrado no mês.</p>}</div></section>
        <section className="rounded-xl border border-slate-200 bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Entradas bancárias e comprovativos</h2><select value={receiptBankFilter} onChange={e=>setReceiptBankFilter(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="all">Todos os bancos</option>{Array.from(new Set(monthReceipts.map(r=>r.bank_code).filter(Boolean))).map(bank=><option key={bank} value={bank!}>{bank}</option>)}</select></div><div className="mt-3 grid gap-4 lg:grid-cols-2"><div><h3 className="mb-2 text-sm font-semibold">Movimentos bancários ({monthTransactions.length})</h3>{monthTransactions.slice(0,100).map(t=><div key={t.id} className="border-t py-2 text-sm"><div className="flex justify-between gap-2"><span>{t.sender_name||t.description||"—"}</span><b>{money(t.amount)}</b></div><p className="text-xs text-slate-500">{t.bank_code} · {dateLabel(t.transaction_at)}</p></div>)}</div><div><h3 className="mb-2 text-sm font-semibold">Comprovativos ({monthReceipts.length})</h3>{monthReceipts.filter(r=>receiptBankFilter==="all"||r.bank_code===receiptBankFilter).slice(0,100).map(r=><div key={r.id} className="border-t py-2 text-sm"><div className="flex justify-between gap-2"><span>{r.receipt_payer_name || (r.whatsapp_sender_name ? `${r.whatsapp_sender_name} (via WhatsApp)` : r.file_name) || "Comprovativo"}</span><b>{money(r.amount)}</b></div><p className="text-xs text-slate-500">{r.bank_code||"Banco —"} · {r.status} · {r.reconciliation_status}</p><p className="mt-1 text-xs text-slate-600">Destinatário (PDF): {r.beneficiary_name || "Não identificado"} · Ordenante (PDF): {r.receipt_payer_name || (r.bank_code === "MCX" ? "Não informado pelo banco (MCX)" : "Não identificado")}</p><p className="text-xs text-slate-500">WhatsApp: {r.whatsapp_sender_name || "Não identificado"}</p>{r.is_extemporaneous && <span className="mt-1 inline-flex rounded-full bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-800">Extemporâneo (Mês Anterior Já Fechado)</span>}{r.is_archived && <span className="ml-2 inline-flex rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700">Arquivado</span>}{r.file_path&&<button onClick={()=>void openReceipt(r)} className="mt-1 text-xs font-semibold text-emerald-700 underline">Abrir original</button>}</div>)}</div></div></section></div>}
      {tab==="requests" && <div className="grid gap-5 xl:grid-cols-[1.2fr_.8fr]">{!companies.length && <div className="xl:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">As cobranças WhatsApp só ficam disponíveis depois de uma empresa estar vinculada e existirem movimentos sem factura ou NIF.</div>}<section className="rounded-xl border border-slate-200 bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Movimentos sem comprovativo associado</h2><div className="relative"><Search className="absolute left-3 top-2.5 size-4 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Pesquisar" className="rounded-lg border py-2 pl-9 pr-3 text-sm"/></div></div><div className="mt-4 space-y-2">{filteredPending.slice(0,100).map(t=><div key={t.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-3"><div><p className="font-medium">{t.sender_name||t.description||"Movimento"}</p><p className="text-xs text-slate-500">{companies.find(c=>c.id===t.company_id)?.trade_name} · {t.bank_code} · {dateLabel(t.transaction_at)} · {money(t.amount)}</p></div><button disabled={saving} onClick={()=>void requestJustification(t)} className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-700"><MessageCircle className="size-4"/> Enviar pedido WhatsApp</button></div>)}{!filteredPending.length&&<p className="py-6 text-center text-sm text-slate-500">Sem movimentos pendentes encontrados.</p>}</div></section><section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Registar diligência</h2><p className="mt-1 text-sm text-slate-500">Envie pedidos de factura e NIF pelo número WhatsApp do cliente. O pedido também fica registado no histórico da empresa.</p><label className="mt-4 block text-xs font-medium text-slate-600">WhatsApp do cliente (com indicativo internacional)</label><input value={requestPhone} onChange={e=>setRequestPhone(e.target.value)} placeholder="+244 923 000 000" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"/><label className="mt-3 block text-xs font-medium text-slate-600">Mensagem do pedido</label><textarea value={requestText} onChange={e=>setRequestText(e.target.value)} rows={5} className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm"/><div className="mt-5 border-t pt-4"><h3 className="font-semibold">Histórico de solicitações</h3>{requests.filter(r=>selectedCompanyId==="all" || r.company_id===selectedCompanyId).slice(0,30).map(r=><div key={r.id} className="border-t py-3 text-sm"><p>{r.mensagem}</p><p className="mt-1 text-xs text-slate-500">{companies.find(c=>c.id===r.company_id)?.trade_name||"Empresa"} · {dateLabel(r.created_at)} · {r.enviado_em ? "WhatsApp enviado em " + new Date(r.enviado_em).toLocaleString("pt-AO") : (r.canal_solicitacao || "painel") + " · " + r.status}</p>{r.resposta && <p className="mt-1 text-xs text-amber-700">{r.resposta}</p>}</div>)}</div></section></div>}
      {tab==="spreadsheet" && <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <div><h2 className="font-semibold">Planilha de Comprovativos</h2><p className="mt-1 text-sm text-slate-500">Consulte os comprovativos validados de uma empresa e ajuste a classificação contabilística sem alterar a prova original.</p></div>
          <label className="text-sm">Mês/Ano<input type="month" value={selectedMonth} onChange={e=>setSelectedMonth(e.target.value)} className="mt-1 block rounded-lg border border-slate-200 px-3 py-2"/></label>
        </div>
        {!selectedCompany && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Seleccione uma única empresa no selector acima para consultar ou exportar a respectiva planilha.</div>}
        {selectedCompany && <ReceiptsSpreadsheet
          receipts={monthReceipts.filter(receipt => receipt.company_id === selectedCompany.id)}
          categories={receiptCategories.filter(category => category.company_id === selectedCompany.id)}
          month={selectedMonth}
          companyName={selectedCompany.trade_name}
          editable
          saving={saving}
          onCategoryChange={saveReceiptCategory}
          onPaymentNatureChange={saveReceiptPaymentNature}
          onOrganizationChange={saveReceiptOrganization}
          onAuthorizeExport={authorizeAccountantExport}
        />}
      </section>}
      {tab==="reports" && <section className="rounded-xl border border-slate-200 bg-white p-5">{!companies.length && <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Não há empresas vinculadas para fechar ou exportar. O arquivo fiscal só será criado quando houver comprovativos elegíveis.</div>}<div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="font-semibold">Fecho mensal & exportação</h2><p className="text-sm text-slate-500">Os ficheiros são gerados localmente no navegador, sem processamento de PDF/Excel no Railway.</p></div><label className="text-sm">Mês/Ano<input type="month" value={selectedMonth} onChange={e=>setSelectedMonth(e.target.value)} className="mt-1 block rounded-lg border border-slate-200 px-3 py-2"/></label></div><div className="mt-5 grid gap-3 md:grid-cols-3"><ExportCard icon={FileText} title="Relatório Executivo PDF" description="Resumo de entradas, fraudes, bancos e movimentos." action="Gerar PDF" onClick={exportPdf}/><ExportCard icon={FileSpreadsheet} title="Exportar ERP XLSX / CSV" description="Colunas de movimento, ordenante, NIF, banco/PGC, valor, referência e estado." action="Descarregar XLSX" onClick={()=>void exportXlsx()}/><ExportCard icon={Download} title="Pacote Fiscal ZIP" description="PDFs originais disponíveis no armazenamento privado." action="Gerar ZIP" onClick={()=>void exportZip()}/></div><div className="mt-5 flex flex-wrap items-center gap-2"><label className="text-sm font-medium">Layout ERP<select value={erpLayout} onChange={e=>setErpLayout(e.target.value as typeof erpLayout)} className="ml-2 rounded-lg border border-slate-300 px-3 py-2"><option value="universal">Universal (Onta / Kacennu / SIGESC / AFROGEST / INVGEST)</option><option value="primavera">Cegid Primavera</option><option value="sage">Sage</option><option value="phc">PHC CS</option></select></label><button onClick={exportCsv} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Exportar CSV</button><button disabled={saving || !selectedCompany} onClick={() => void closeMonth()} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Fechar Mês e Arquivar</button><span className="self-center text-xs text-slate-500">{monthTransactions.length} movimentos · {monthValidated.length} comprovativos validados · {money(monthTotal)}</span></div></section>}
      {tab==="settings" && <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="rounded-xl border border-slate-200 bg-white p-5 md:p-6">
          <div className="mb-5 flex items-center gap-3"><UserCircle className="size-5 text-emerald-600"/><div><h2 className="font-semibold">Perfil profissional</h2><p className="text-sm text-slate-500">Mantenha os dados do gabinete actualizados.</p></div></div>
          <div className="grid gap-4 sm:grid-cols-2">
            {([["full_name","Nome completo"],["professional_name","Nome profissional"],["office","Gabinete / Escritório"],["phone","Telefone"],["ocpca_number","Cédula / Nº OCPCA"],["payout_iban","IBAN para comissões"]] as const).map(([key,label])=><label key={key} className="block text-sm font-medium text-slate-700">{label}<input value={settingsForm[key]} onChange={e=>setSettingsForm(v=>({...v,[key]:e.target.value}))} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"/></label>)}
            <label className="block text-sm font-medium text-slate-700 sm:col-span-2">URL da imagem de perfil<input value={settingsForm.avatar_url} onChange={e=>setSettingsForm(v=>({...v,avatar_url:e.target.value}))} placeholder="https://..." className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"/></label>
          </div>
          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold text-slate-900">Código único do contabilista</p><p className="mt-1 text-xs text-slate-600">Partilhe este código com as empresas para receber convites de vinculação.</p></div><div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2"><span className="font-mono text-base font-bold tracking-wider text-slate-900">{profile?.referral_code || "Ainda não atribuído"}</span>{profile?.referral_code && <button onClick={()=>{void navigator.clipboard.writeText(profile.referral_code).then(()=>{setAccountantCodeCopied(true);toast.success("Código copiado. O aviso do Painel Fiscal foi dispensado.");},()=>toast.error("Não foi possível copiar o código."));}} className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white">Copiar código</button>}</div></div></div>
          <div className="mt-5 flex justify-end"><button disabled={saving} onClick={()=>void saveAccountantSettings()} className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Guardar alterações</button></div>
        </section>
        <aside className="rounded-xl border border-slate-200 bg-white p-5"><div className="mx-auto grid size-20 place-items-center overflow-hidden rounded-full bg-slate-100 text-2xl font-bold text-slate-500">{settingsForm.avatar_url ? <img src={settingsForm.avatar_url} alt="Imagem de perfil" className="size-full object-cover"/> : (settingsForm.full_name || "C").slice(0,1).toUpperCase()}</div><h3 className="mt-3 text-center font-semibold">{settingsForm.professional_name || settingsForm.full_name || "Contabilista"}</h3><p className="text-center text-sm text-slate-500">{settingsForm.office || "Gabinete não definido"}</p><div className="mt-5 border-t pt-4 text-sm"><p className="text-xs uppercase tracking-wide text-slate-400">Conta Kuvika</p><p className="mt-2">{profile?.email}</p><p className="mt-1 text-xs text-slate-500">O endereço de email é gerido pelo serviço de autenticação.</p></div></aside>
      </div>}
      {tab==="partner" && <div className="grid gap-5 lg:grid-cols-2"><section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Programa de parceria</h2><p className="mt-3 text-sm text-slate-500">Código exclusivo</p><p className="text-2xl font-bold tracking-wide">{profile?.referral_code || "Código não atribuído"}</p><p className="mt-2 break-all text-sm text-emerald-700">{profile?.referral_code ? "https://kuvika.online/register?ref="+profile.referral_code : "Solicite a atribuição do código ao suporte."}</p><div className="mt-5 rounded-xl bg-slate-50 p-4"><p className="text-sm text-slate-500">Nível actual · {referralCount} empresas activas vinculadas</p><p className="mt-1 text-3xl font-bold text-emerald-600">{commissionRate}%</p><p className="text-sm font-semibold">{referralCount>=20?"Parceiro Embaixador":referralCount>=5?"Gabinete Certificado":"Parceiro Iniciante"}</p><p className="mt-2 text-xs text-slate-500">Escada indicativa: 20% (1–4), 25% (5–19), 30% (20+). O apuramento financeiro efectivo depende dos registos de comissão aprovados.</p></div><div className="mt-5 border-t pt-4"><h3 className="font-semibold">Empresas indicadas</h3>{visibleReferrals.slice(0,20).map(r=><div key={r.id} className="flex justify-between gap-3 border-t py-2 text-sm"><span>{r.referral_code} · {r.status}</span><b>{money(r.commission_amount)}</b></div>)}{!visibleReferrals.length&&<p className="mt-2 text-xs text-slate-500">Sem indicações registadas para a selecção actual.</p>}</div></section><section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Extrato de comissões</h2><Metric title="Saldo de comissões não pagas" value={money(commissionBalance)} icon={Wallet}/><p className="mt-4 text-xs text-slate-500">IBAN de resgate: {profile?.payout_iban || "Não configurado"}</p><div className="mt-4 space-y-2">{visibleCommissions.slice(0,30).map(c=><div key={c.id} className="flex justify-between gap-3 border-t py-2 text-sm"><span>{dateLabel(c.periodo)} · {c.status}</span><b>{money(c.valor_comissao)}</b></div>)}{!visibleCommissions.length&&<p className="py-4 text-sm text-slate-500">Ainda não existem comissões para a selecção actual.</p>}</div></section></div>}
      </div>
    </main>
    {upgradeOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="accountant-upgrade-title"><div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Kuvika · Planos</p><h2 id="accountant-upgrade-title" className="mt-1 text-xl font-bold">Upgrade necessário</h2></div><button onClick={()=>setUpgradeOpen(false)} className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100" aria-label="Fechar">✕</button></div><p className="mt-3 text-sm text-slate-600">{upgradeReason}</p><div className="mt-4 rounded-xl bg-slate-50 p-4"><p className="font-semibold">{upgradePlanCode==="accountant_enterprise"?"Gabinete Enterprise":"Gabinete Pro"}</p><p className="mt-1 text-sm text-slate-600">{upgradePlanCode==="accountant_enterprise"?"Até 50 empresas · colaboradores ilimitados · ferramentas avançadas":"Até 15 empresas · 4 colaboradores · Excel/ERP · ZIP · WhatsApp"}</p></div><div className="mt-5 flex flex-wrap justify-end gap-2"><button onClick={()=>setUpgradeOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm">Agora não</button><button onClick={()=>void goToUpgrade()} className="rounded-lg bg-[#111827] px-4 py-2 text-sm font-semibold text-white">Continuar para upgrade</button></div><p className="mt-3 text-[11px] text-slate-500">O checkout Kursinha será aberto quando o URL estiver configurado no plano. Caso contrário, segue para a gestão de subscrição da Kuvika.</p></div></div>}
  </div>;
}

function Metric({title,value,icon:Icon}: {title:string;value:string;icon:any}) {
  return <section className="rounded-xl border border-slate-200 bg-white p-4"><Icon className="mb-2 size-5 text-emerald-600"/><p className="text-xs text-slate-500">{title}</p><p className="mt-1 text-xl font-bold">{value}</p></section>;
}
function ExportCard({icon:Icon,title,description,action,onClick}:{icon:any;title:string;description:string;action:string;onClick:()=>void}) {
  return <div className="rounded-xl border border-slate-200 p-4"><Icon className="mb-3 size-6 text-emerald-600"/><h3 className="font-semibold">{title}</h3><p className="mt-1 min-h-10 text-sm text-slate-500">{description}</p><button onClick={onClick} className="mt-4 w-full rounded-lg bg-[#0F172A] px-3 py-2 text-sm font-semibold text-white">{action}</button></div>;
}
