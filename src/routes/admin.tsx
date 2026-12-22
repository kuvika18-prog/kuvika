import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Activity, Building2, Calculator, CreditCard, FileSearch, LogOut, Megaphone, RefreshCw, ShieldAlert, ShieldCheck, ScrollText, Bell, Smartphone, Headset } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, BarChart, Bar } from "recharts";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/lib/supabase";
import { useAppStore } from "@/state/app-store";
import { authService } from "@/services";

type Tab = "overview" | "companies" | "plans" | "notifications" | "receipts" | "connections" | "accountants" | "logs" | "support";
type CompanyRow = { id: string; trade_name: string; nif: string; subscription_status: string; data_expiracao: string | null; plan_id: string | null };
type PlanRow = { id: string; nome: string; code?: string | null; audience?: string | null; preco_mensal: number; limite_comprovativos: number; limite_ibans: number; max_receipts?: number | null; max_ibans?: number | null; max_devices?: number | null; max_clients?: number | null; max_managed_companies?: number | null; kursinha_product_id?: string | null; checkout_url?: string | null; is_active: boolean };
type SessionRow = { id: string; company_id: string; phone_number: string | null; status: string; last_activity_at: string | null; last_error?: string | null; companies?: { trade_name: string } | null };

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Torre de Controlo — Kuvika" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: AdminPage,
});

const API_BASE_URL = ((import.meta.env["VITE_API_BASE_URL"] as string | undefined) ?? "https://kuvika-baiyler-whapp-production.up.railway.app").replace(/\/$/, "");

const tabs: { id: Tab; label: string; icon: typeof Activity }[] = [
  { id: "overview", label: "Torre de Controlo", icon: Activity },
  { id: "companies", label: "Empresas & Assinaturas", icon: Building2 },
  { id: "plans", label: "Planos & Preços", icon: CreditCard },
  { id: "notifications", label: "Notificações Globais", icon: Bell },
  { id: "receipts", label: "Comprovativos & Fraude", icon: ShieldAlert },
  { id: "connections", label: "Conexões & Dispositivos", icon: Smartphone },
  { id: "accountants", label: "Contabilistas & Comissões", icon: Calculator },
  { id: "logs", label: "Auditoria & Segurança", icon: ScrollText },
  { id: "support", label: "Central de Suporte", icon: Headset },
];

function AdminPage() {
  const role = useAppStore((s) => s.session?.activeRole);
  const hydrated = useAppStore((s) => s.hydrated);
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("overview");
  const [loading, setLoading] = useState(true);
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [accountants, setAccountants] = useState<any[]>([]);
  const [frauds, setFrauds] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [adminReason, setAdminReason] = useState("");
  const [companySearch, setCompanySearch] = useState("");
  const [companyFilter, setCompanyFilter] = useState("all");
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [receiptStats, setReceiptStats] = useState({ total: 0, approved: 0, fraud: 0, pending: 0 });
  const [noticeTitle, setNoticeTitle] = useState("");
  const [noticeMessage, setNoticeMessage] = useState("");
  const [planName, setPlanName] = useState("");
  const [planPrice, setPlanPrice] = useState("0");
  const [planReceipts, setPlanReceipts] = useState("100");
  const [planIbans, setPlanIbans] = useState("1");
  const [metrics, setMetrics] = useState<any>(null);
  const [notificationRows, setNotificationRows] = useState<any[]>([]);
  const [receiptRows, setReceiptRows] = useState<any[]>([]);
  const [deviceRows, setDeviceRows] = useState<any[]>([]);
  const [noticeAudience, setNoticeAudience] = useState<"all" | "companies" | "accountants" | "selected_companies" | "selected_accountants">("all");
  const [noticeTargetIds, setNoticeTargetIds] = useState<string[]>([]);
  const [supportRows, setSupportRows] = useState<any[]>([]);
  const [supportReplyDrafts, setSupportReplyDrafts] = useState<Record<string,string>>({});
  const [noticeType, setNoticeType] = useState<"info" | "warning" | "urgent" | "update">("info");
  const [commissionRows, setCommissionRows] = useState<any[]>([]);
  const [offerMode, setOfferMode] = useState<"days" | "volume">("volume");
  const [trialDays, setTrialDays] = useState("30");
  const [freeReceiptLimit, setFreeReceiptLimit] = useState("15");
  const [maintenance, setMaintenance] = useState(false);
  const [planDrafts, setPlanDrafts] = useState<Record<string, any>>({});

  useEffect(() => {
    if (!hydrated) return;
    if (!role) void navigate({ to: "/login", replace: true });
    else if (role !== "super_admin") void navigate({ to: role === "contabilista" ? "/accountant/companies" : "/app/dashboard", replace: true });
  }, [hydrated, role, navigate]);

  async function leaveAdmin() {
    try {
      await authService.logout();
      toast.success("Sessão administrativa terminada.");
      await navigate({ to: "/", replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível terminar a sessão.");
    }
  }

  async function load() {
    setLoading(true);
    try {
      const results = await Promise.all([
        supabase.from("companies").select("id,trade_name,nif,subscription_status,data_expiracao,plan_id").order("created_at", { ascending: false }),
        supabase.from("planos").select("*").order("preco_mensal"),
        supabase.from("whatsapp_connections").select("id,company_id,phone_number,status,last_activity_at,last_error,companies(trade_name)"),
        supabase.from("profiles").select("id,full_name,email,ocpca_number,referral_code,is_active").eq("role", "contabilista"),
        supabase.from("blacklist_fraudes").select("*").order("created_at", { ascending: false }).limit(100),
        supabase.from("pagamentos_assinaturas").select("*,companies(trade_name)").eq("status", "pendente").order("created_at", { ascending: false }),
        supabase.from("receipts").select("id,status"),
        supabase.from("subscriptions").select("id,subject_type,company_id,user_id,plan_id,status,expires_at,receipt_usage,manual_override,updated_at,planos(nome,code,audience)").order("updated_at", { ascending: false }),
        supabase.from("admin_audit_logs").select("id,actor_user_id,action,entity_type,entity_id,details,created_at").order("created_at", { ascending: false }).limit(100),
        supabase.rpc("kuvika_admin_dashboard_metrics"),
        supabase.from("system_notifications").select("*").order("created_at", { ascending: false }).limit(100),
        supabase.from("receipts").select("id,company_id,status,amount,currency_code,reference,bank_code,created_at,verified_at").order("created_at", { ascending: false }).limit(100),
        supabase.from("kuvika_devices").select("id,company_id,user_id,device_label,app_version,notification_permission,last_seen_at,is_active").order("last_seen_at", { ascending: false }).limit(100),
        supabase.from("comissoes_contabilistas").select("id,contabilista_id,company_id,periodo,valor_comissao,status,paid_at").order("created_at", { ascending: false }).limit(100),
        supabase.from("system_settings").select("value").eq("key", "free_offer_mode").maybeSingle(),
        supabase.from("system_settings").select("value").eq("key", "maintenance_mode").maybeSingle(),
      ]);
      // Cada módulo é independente: uma consulta opcional não bloqueia todo o painel.
      const labels = ["Empresas","Planos","Conexões WhatsApp","Contabilistas","Blacklist de fraudes","Pagamentos pendentes","Comprovativos","Subscrições","Auditoria administrativa","Métricas","Notificações","Feed de comprovativos","Dispositivos","Comissões","Oferta grátis","Manutenção"];
      const failed = results.map((result, index) => result.error ? labels[index] + ": " + result.error.message : null).filter((message): message is string => Boolean(message));
      const dataAt = (index: number): any => {
        const result = results[index] as any;
        return result?.error ? null : result?.data;
      };
      if (failed.length) {
        console.error("[Super Admin] Consultas com falha:", failed);
        toast.warning("Alguns módulos não carregaram: " + failed.join(" · "));
      }
      setCompanies((dataAt(0) ?? []) as CompanyRow[]);
      setPlans((dataAt(1) ?? []) as PlanRow[]);
      setSessions((dataAt(2) ?? []) as SessionRow[]);
      setAccountants(dataAt(3) ?? []);
      setFrauds(dataAt(4) ?? []);
      setPayments(dataAt(5) ?? []);
      const loadedReceipts = dataAt(6) ?? [];
      setSubscriptions(dataAt(7) ?? []);
      setAuditLogs(dataAt(8) ?? []);
      setMetrics(dataAt(9) ?? null);
      setNotificationRows(dataAt(10) ?? []);
      setReceiptRows(dataAt(11) ?? []);
      setDeviceRows(dataAt(12) ?? []);
      setCommissionRows(dataAt(13) ?? []);
      const offer = dataAt(14)?.value ?? {};
      setOfferMode(offer.mode === "days" ? "days" : "volume");
      setTrialDays(String(offer.trial_days ?? 30));
      setFreeReceiptLimit(String(offer.free_receipt_limit ?? 15));
      setMaintenance(Boolean(dataAt(15)?.value?.enabled));
      const ticketResult = await supabase.from("support_tickets").select("*,companies(trade_name)").order("created_at", { ascending: false }).limit(100);
      if (ticketResult.error) console.error("[Super Admin] Suporte:", ticketResult.error.message);
      else setSupportRows(ticketResult.data ?? []);
      setReceiptStats({
        total: loadedReceipts.length,
        approved: loadedReceipts.filter((r: any) => ["aprovado","approved","validado","validated"].includes(String(r.status).toLowerCase())).length,
        fraud: loadedReceipts.filter((r: any) => ["fraude","fraud","blocked"].includes(String(r.status).toLowerCase())).length,
        pending: loadedReceipts.filter((r: any) => !["aprovado","approved","validado","validated","fraude","fraud","blocked"].includes(String(r.status).toLowerCase())).length,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao carregar dados administrativos.");
    } finally { setLoading(false); }
  }

  useEffect(() => { if (role === "super_admin") void load(); }, [role]);

  const activeCompanies = useMemo(() => companies.filter((c) => ["ativo", "active"].includes(String(c.subscription_status).toLowerCase())).length, [companies]);
  const trialCompanies = useMemo(() => companies.filter((c) => String(c.subscription_status).toLowerCase() === "trial").length, [companies]);
  const hotOpportunities = useMemo(() => companies.map((company) => {
    const subscription = subscriptions.find((item) => item.subject_type === "company" && item.company_id === company.id);
    const plan = plans.find((item) => item.id === (subscription?.plan_id ?? company.plan_id));
    const limit = Number(plan?.max_receipts ?? plan?.limite_comprovativos ?? 0);
    const used = Number(subscription?.receipt_usage ?? 0);
    return { company, used, limit, percent: limit > 0 ? Math.round((used / limit) * 100) : 0 };
  }).filter((item) => item.limit > 0 && item.percent >= 80).sort((a, b) => b.percent - a.percent).slice(0, 8), [companies, subscriptions, plans]);

  const filteredCompanies = useMemo(() => companies.filter((company) => {
    const sub = subscriptions.find((item) => item.subject_type === "company" && item.company_id === company.id);
    const status = String(sub?.status ?? company.subscription_status ?? "").toLowerCase();
    const matchesFilter = companyFilter === "all"
      || (companyFilter === "active" && ["active","ativo"].includes(status))
      || (companyFilter === "trial" && status === "trial")
      || (companyFilter === "expired" && ["expired","expirado","past_due"].includes(status))
      || (companyFilter === "suspended" && ["suspended","bloqueado"].includes(status));
    const term = companySearch.trim().toLowerCase();
    return matchesFilter && (!term || [company.trade_name, company.nif].some((value) => String(value ?? "").toLowerCase().includes(term)));
  }), [companies, subscriptions, companyFilter, companySearch]);

  async function changeSubscription(subjectType: "company" | "accountant", subjectId: string, planId: string | null, status: string | null, days: number | null, reason: string) {
    const { error } = await supabase.rpc("kuvika_admin_update_subscription", {
      p_subject_type: subjectType,
      p_subject_id: subjectId,
      p_plan_id: planId,
      p_status: status,
      p_days: days,
      p_reason: reason || null,
      p_is_founder: null,
      p_founder_price: null,
    });
    if (error) return toast.error(error.message);
    toast.success("Subscrição atualizada e ação registada na auditoria.");
    setAdminReason("");
    await load();
  }
  async function renew(company: CompanyRow, days: number) {
    await changeSubscription("company", company.id, company.plan_id, "active", days, "Renovação manual pelo Super Admin");
  }
  async function suspend(company: CompanyRow) {
    if (!adminReason.trim()) return toast.error("Indique o motivo da suspensão.");
    await changeSubscription("company", company.id, company.plan_id, "suspended", null, adminReason.trim());
  }
  async function grantTrialCredits(company: CompanyRow, delta: number) {
    const { error } = await supabase.rpc("kuvika_admin_adjust_trial_credits", {
      p_company_id: company.id,
      p_delta: delta,
      p_reason: adminReason.trim() || "Créditos de cortesia concedidos pelo Super Admin",
    });
    if (error) return toast.error(error.message);
    toast.success(`Foram adicionados ${delta} créditos à conta gratuita.`);
    await load();
  }
  async function setAccountantCap(accountant: any, cap: number | null) {
    const { error } = await supabase.rpc("kuvika_admin_set_accountant_company_cap", {
      p_accountant_user_id: accountant.id,
      p_max_companies: cap,
      p_reason: adminReason.trim() || "Ajuste de carteira pelo Super Admin",
    });
    if (error) return toast.error(error.message);
    toast.success(cap === null ? "Carteira configurada sem limite personalizado." : `Limite da carteira atualizado para ${cap} empresas.`);
    await load();
  }
  async function deleteAccountant(accountant: any) {
    if (deleteConfirmEmail.trim().toLowerCase() !== String(accountant.email ?? "").trim().toLowerCase()) {
      return toast.error("O email digitado não corresponde ao email da conta.");
    }
    setDeleteBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-delete-user", {
        body: { targetUserId: accountant.id, confirmEmail: deleteConfirmEmail.trim(), confirmation: "DELETE" },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.message ?? data.error);
      toast.success(data?.audit_warning ? "Conta eliminada; atenção: o registo de auditoria precisa de revisão." : "Conta eliminada.");
      setDeleteTargetId(null);
      setDeleteConfirmEmail("");
      await load();
    } catch (error) {
      let message = error instanceof Error ? error.message : "Não foi possível eliminar a conta.";
      const context = error && typeof error === "object" ? (error as { context?: Response }).context : undefined;
      if (context && typeof context.clone === "function") {
        try {
          const payload = await context.clone().json() as { message?: string; blockers?: Record<string, number> };
          if (payload.message) {
            const details = Object.entries(payload.blockers ?? {}).map(([key, count]) => `${key}: ${count}`).join(" · ");
            message = details ? `${payload.message} Dependências: ${details}` : payload.message;
          }
        } catch { /* keep the original error message */ }
      }
      toast.error(message);
    } finally {
      setDeleteBusy(false);
    }
  }
  async function command(session: SessionRow, action: "reconnect" | "reset") {
    if (action === "reset" && !window.confirm("Isto vai desligar o WhatsApp e remover as credenciais guardadas. A empresa terá de emparelhar novamente. Continuar?")) return;
    try {
      const { data: { session: authSession } } = await supabase.auth.getSession();
      if (!authSession?.access_token) throw new Error("A sessão expirou. Entre novamente.");
      const response = await fetch(`${API_BASE_URL}/api/admin/whatsapp/${encodeURIComponent(session.company_id)}/${action}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${authSession.access_token}`, "Content-Type": "application/json" },
      });
      const body = await response.json().catch(() => ({})) as { error?: string; status?: string };
      if (!response.ok) throw new Error(body.error ?? `Falha no motor WhatsApp (HTTP ${response.status}).`);
      toast.success(action === "reset" ? "Credenciais da sessão removidas e WhatsApp desligado." : "Pedido de reconexão enviado ao motor WhatsApp.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível executar o comando WhatsApp.");
    }
  }
  async function createPlan() {
    if (!planName.trim()) return toast.error("Indique o nome do plano.");
    const { error } = await supabase.from("planos").insert({ nome: planName.trim(), preco_mensal: Number(planPrice), limite_comprovativos: Number(planReceipts), limite_ibans: Number(planIbans) });
    if (error) return toast.error(error.message);
    setPlanName(""); toast.success("Plano criado."); await load();
  }
  async function publishNotice() {
    if (!noticeTitle.trim() || !noticeMessage.trim()) return toast.error("Preencha o título e a mensagem.");
    if ((noticeAudience === "selected_companies" || noticeAudience === "selected_accountants") && !noticeTargetIds.length) return toast.error("Seleccione pelo menos um destinatário.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return toast.error("Sessão administrativa não encontrada.");
    const base = { title: noticeTitle.trim(), message: noticeMessage.trim(), notification_type: noticeType, is_published: true, created_by: auth.user.id };
    const rows: Record<string, unknown>[] = noticeAudience === "selected_companies"
      ? noticeTargetIds.map((id) => ({ ...base, audience: "companies", target_company_id: id }))
      : noticeAudience === "selected_accountants"
        ? noticeTargetIds.map((id) => ({ ...base, audience: "accountants", target_user_id: id }))
        : [{ ...base, audience: noticeAudience }];
    const { error } = await supabase.from("system_notifications").insert(rows);
    if (error) return toast.error(error.message);
    setNoticeTitle(""); setNoticeMessage(""); setNoticeTargetIds([]);
    toast.success(rows.length > 1 ? "Notificações enviadas aos destinatários seleccionados." : "Notificação publicada.");
    await load();
  }
  async function updateSupportTicket(ticket: any, status: string) {
    const { error } = await supabase.from("support_tickets").update({ status, updated_at: new Date().toISOString(), resolved_at: status === "resolved" || status === "closed" ? new Date().toISOString() : null }).eq("id", ticket.id);
    if (error) return toast.error(error.message);
    toast.success("Estado do pedido actualizado.");
    setSupportRows((rows) => rows.map((row) => row.id === ticket.id ? { ...row, status } : row));
  }
  async function replySupportTicket(ticket: any) {
    const reply = (supportReplyDrafts[ticket.id] ?? "").trim();
    if (reply.length < 5) return toast.error("Escreva uma resposta com pelo menos 5 caracteres.");
    const { error } = await supabase.from("support_tickets").update({ admin_response: reply, status: "waiting_user", updated_at: new Date().toISOString() }).eq("id", ticket.id);
    if (error) return toast.error(error.message);
    setSupportRows((rows) => rows.map((row) => row.id === ticket.id ? { ...row, admin_response: reply, status: "waiting_user" } : row));
    setSupportReplyDrafts((drafts) => ({ ...drafts, [ticket.id]: "" }));
    toast.success("Resposta enviada ao cliente.");
  }
  async function savePlan(plan: any) {
    const draft = planDrafts[plan.id] ?? {};
    const { error } = await supabase.from("planos").update({
      preco_mensal: Number(draft.preco_mensal ?? plan.preco_mensal),
      max_receipts: Number(draft.max_receipts ?? plan.max_receipts ?? plan.limite_comprovativos),
      max_ibans: Number(draft.max_ibans ?? plan.max_ibans ?? plan.limite_ibans),
      max_devices: Number(draft.max_devices ?? plan.max_devices ?? 1),
      max_managed_companies: Number(draft.max_managed_companies ?? plan.max_managed_companies ?? 0),
      max_clients: Number(draft.max_clients ?? plan.max_clients ?? 0),
      kursinha_product_id: draft.kursinha_product_id ?? plan.kursinha_product_id ?? null,
      checkout_url: draft.checkout_url ?? plan.checkout_url ?? null,
    }).eq("id", plan.id);
    if (error) return toast.error(error.message);
    toast.success("Plano actualizado.");
    await load();
  }
  async function saveOfferMode() {
    const { error } = await supabase.from("system_settings").upsert({ key: "free_offer_mode", value: { mode: offerMode, trial_days: Number(trialDays), free_receipt_limit: Number(freeReceiptLimit) }, description: "Configuração global da oferta gratuita Kursinha", is_public: true }, { onConflict: "key" });
    if (error) return toast.error(error.message);
    toast.success("Configuração da oferta gratuita guardada.");
  }
  async function toggleMaintenance() {
    const next = !maintenance;
    const { error } = await supabase.from("system_settings").upsert({ key: "maintenance_mode", value: { enabled: next }, description: "Modo de manutenção global", is_public: true }, { onConflict: "key" });
    if (error) return toast.error(error.message);
    setMaintenance(next);
    toast.success(next ? "Modo manutenção activado na configuração do sistema." : "Modo manutenção desactivado.");
  }
  async function markCommissionPaid(item: any) {
    const { error } = await supabase.from("comissoes_contabilistas").update({ status: "pago", paid_at: new Date().toISOString() }).eq("id", item.id);
    if (error) return toast.error(error.message);
    toast.success("Comissão marcada como paga.");
    await load();
  }
  async function approvePayment(payment: any, approved: boolean) {
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from("pagamentos_assinaturas").update({ status: approved ? "aprovado" : "rejeitado", reviewed_by: auth.user?.id, reviewed_at: new Date().toISOString() }).eq("id", payment.id);
    if (error) return toast.error(error.message);
    toast.success(approved ? "Pagamento aprovado." : "Pagamento rejeitado."); await load();
  }

  if (!hydrated || role !== "super_admin") return <div className="min-h-screen bg-slate-50 p-8 text-slate-600">A validar permissões administrativas…</div>;

  return <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col bg-[#0F172A] p-4 text-white lg:flex">
      <BrandLogo variant="light" size="md" />
      <div className="mt-10 space-y-1">{tabs.map((item) => <button key={item.id} onClick={() => setTab(item.id)} className={`flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm ${tab === item.id ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5"}`}><item.icon className="size-4"/>{item.label}</button>)}</div>
      <div className="mt-auto border-t border-white/10 pt-4 text-xs text-slate-400">Kuvika · Administração global</div>
    </aside>
    <main className="lg:ml-64">
      <header className="sticky top-0 z-10 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-5 md:px-8">
        <div className="flex min-w-0 items-center gap-3"><BrandLogo size="sm" showWordmark={false} className="shrink-0 lg:hidden" /><div className="min-w-0"><p className="text-xs text-slate-500">Kuvika / Super Admin</p><h1 className="font-semibold">{tabs.find((t) => t.id === tab)?.label}</h1></div></div>
        <div className="flex items-center gap-2"><Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className={`mr-2 size-4 ${loading ? "animate-spin" : ""}`}/>Atualizar</Button><Button variant="outline" size="sm" onClick={() => void leaveAdmin()}><LogOut className="mr-2 size-4"/>Voltar ao site</Button></div>
      </header>
      <nav className="flex gap-1 overflow-x-auto border-b bg-white p-2 lg:hidden">{tabs.map((item) => <button key={item.id} onClick={() => setTab(item.id)} className={`whitespace-nowrap rounded-md px-3 py-2 text-xs ${tab === item.id ? "bg-slate-900 text-white" : "bg-slate-100"}`}>{item.label}</button>)}</nav>
      <div className="space-y-6 p-5 md:p-8">
        {loading ? <p className="text-sm text-slate-500">A carregar dados reais do Supabase…</p> : null}
        {tab === "overview" && <><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Pagamentos de assinatura por aprovar</h2>{payments.length ? payments.map((p) => <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-3"><div><p className="font-medium">{p.companies?.trade_name ?? "Empresa"}</p><p className="text-sm text-slate-500">{Number(p.valor).toLocaleString("pt-AO")} Kz</p></div><div className="flex gap-2"><Button size="sm" onClick={() => void approvePayment(p,true)}>Aprovar</Button><Button size="sm" variant="outline" onClick={() => void approvePayment(p,false)}>Rejeitar</Button></div></div>) : <p className="mt-3 text-sm text-slate-500">Sem pagamentos pendentes.</p>}</section></>}
        {tab === "companies" && <section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Empresas & subscrições</h2><p className="text-sm text-slate-500">Alterações de plano, renovação e suspensão passam por operação autorizada no servidor e ficam auditadas.</p><Input className="mt-3 max-w-xl" placeholder="Motivo obrigatório para suspender uma empresa" value={adminReason} onChange={(e) => setAdminReason(e.target.value)}/><div className="mt-3 flex flex-wrap gap-2"><Input className="max-w-sm" placeholder="Pesquisar empresa ou NIF" value={companySearch} onChange={(e)=>setCompanySearch(e.target.value)}/><select aria-label="Filtrar empresas" className="h-10 rounded-md border bg-white px-3 text-sm" value={companyFilter} onChange={(e)=>setCompanyFilter(e.target.value)}><option value="all">Todas as empresas</option><option value="active">Subscrições pagas activas</option><option value="trial">Trial / Grátis</option><option value="expired">Expiradas</option><option value="suspended">Suspensas</option></select></div></div>{filteredCompanies.map((c) => { const sub = subscriptions.find((s) => s.subject_type === "company" && s.company_id === c.id); const companyPlan = plans.find((p) => p.id === (sub?.plan_id ?? c.plan_id)); const isFreeTrial = companyPlan?.code === "empresa_free_trial" || sub?.status === "trial"; return <div key={c.id} className="flex flex-col gap-3 border-b p-4 last:border-0 xl:flex-row xl:items-center xl:justify-between"><div className="min-w-0"><p className="font-medium">{c.trade_name}</p><p className="text-xs text-slate-500">NIF {c.nif || "Não indicado"} · {sub?.status ?? c.subscription_status}{sub?.is_founder_customer ? " · Cliente fundador" : ""} · Expira: {sub?.expires_at ? new Date(sub.expires_at).toLocaleDateString("pt-AO") : c.data_expiracao ? new Date(c.data_expiracao).toLocaleDateString("pt-AO") : "Não definida"}</p><p className="text-xs text-slate-500">{isFreeTrial ? `Validações gratuitas: ${sub?.credits_used ?? 0} / ${sub?.credits_limit ?? 20}` : `Comprovativos no ciclo: ${sub?.receipt_usage ?? 0} / ${companyPlan?.max_receipts ?? "ilimitado"}`}</p></div><div className="flex flex-wrap items-center gap-2"><select aria-label={`Plano de ${c.trade_name}`} className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm" value={sub?.plan_id ?? c.plan_id ?? ""} onChange={(e) => void changeSubscription("company",c.id,e.target.value || null,null,null,"Alteração de plano pelo Super Admin")}><option value="">Manter plano atual</option>{plans.filter((p) => p.audience === "empresa").map((p) => <option key={p.id} value={p.id}>{p.nome} · {Number(p.preco_mensal).toLocaleString("pt-AO")} Kz</option>)}</select>{isFreeTrial && <><Button size="sm" variant="outline" onClick={() => void grantTrialCredits(c,10)}>+10 créditos</Button><Button size="sm" variant="outline" onClick={() => void grantTrialCredits(c,20)}>+20 créditos</Button></>}<Button size="sm" variant="outline" onClick={() => void renew(c,30)}>Ativar / +30 dias</Button><Button size="sm" variant="outline" onClick={() => void renew(c,365)}>+1 ano</Button>{sub?.status === "suspended" || c.subscription_status === "bloqueado" ? <Button size="sm" onClick={() => void renew(c,30)}>Reativar</Button> : <Button size="sm" variant="destructive" onClick={() => void suspend(c)}>Suspender</Button>}</div></div>;})}</section>}
        {tab === "connections" && <div className="space-y-5"><section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Monitor de instâncias WhatsApp</h2><p className="text-sm text-slate-500">Os comandos ficam em fila para o serviço Railway consumir.</p></div>{sessions.map((s) => <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 border-b p-4"><div><p className="font-medium">{s.companies?.trade_name ?? s.company_id}</p><p className="text-xs text-slate-500">{s.phone_number ?? "Sem número"} · {s.status} · {s.last_activity_at ? new Date(s.last_activity_at).toLocaleString("pt-AO") : "Sem atividade"}</p>{s.last_error && <p className="mt-1 text-xs text-red-600">{s.last_error}</p>}</div><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => void command(s,"reconnect")}>Reconectar</Button><Button size="sm" variant="destructive" onClick={() => void command(s,"reset")}>Resetar sessão</Button></div></div>)}</section><section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Kuvika Alerta · Dispositivos</h2><p className="text-sm text-slate-500">Telemetria de dispositivos registados e permissão de notificações.</p></div>{deviceRows.map((d) => <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 border-b p-4 text-sm"><div><p className="font-medium">{d.device_label || "Dispositivo sem nome"} · {d.app_version || "Versão desconhecida"}</p><p className="text-xs text-slate-500">Empresa: {d.company_id} · Última actividade: {d.last_seen_at ? new Date(d.last_seen_at).toLocaleString("pt-AO") : "—"}</p></div><span>{d.is_active ? "Activo" : "Inactivo"} · Notificações {d.notification_permission ? "permitidas" : "não permitidas"}</span></div>)}{!deviceRows.length && <p className="p-5 text-sm text-slate-500">Ainda não há dispositivos registados.</p>}</section></div>}
        {tab === "accountants" && <section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Contabilistas parceiros</h2><p className="text-sm text-slate-500">Gestão de plano, ativação e suspensão com registo de auditoria.</p></div>{accountants.map((a) => { const sub = subscriptions.find((s) => s.subject_type === "accountant" && s.user_id === a.id); return <div key={a.id} className="flex flex-col gap-3 border-b p-4 last:border-0 xl:flex-row xl:items-center xl:justify-between"><div><p className="font-medium">{a.full_name}</p><p className="text-sm text-slate-500">{a.email} · OCPCA: {a.ocpca_number ?? "Não indicado"} · {sub?.status ?? (a.is_active ? "Ativo" : "Inativo")}</p><p className="text-xs text-slate-500">Expira: {sub?.expires_at ? new Date(sub.expires_at).toLocaleDateString("pt-AO") : "Não definida"}</p>{deleteTargetId === a.id && <div className="mt-3 flex flex-wrap items-center gap-2"><Input className="max-w-xs" type="email" placeholder="Digite o email exato para confirmar" value={deleteConfirmEmail} onChange={(e) => setDeleteConfirmEmail(e.target.value)}/><Button size="sm" variant="destructive" disabled={deleteBusy} onClick={() => void deleteAccountant(a)}>{deleteBusy ? "A eliminar…" : "Confirmar eliminação"}</Button><Button size="sm" variant="outline" onClick={() => { setDeleteTargetId(null); setDeleteConfirmEmail(""); }}>Cancelar</Button></div>}</div><div className="flex flex-wrap items-center gap-2"><select aria-label={`Plano de ${a.full_name}`} className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm" value={sub?.plan_id ?? ""} onChange={(e) => void changeSubscription("accountant",a.id,e.target.value || null,null,null,"Alteração de plano pelo Super Admin")}><option value="">Manter plano atual</option>{plans.filter((p) => p.audience === "contabilista").map((p) => <option key={p.id} value={p.id}>{p.nome} · {Number(p.preco_mensal).toLocaleString("pt-AO")} Kz</option>)}</select><Button size="sm" variant="outline" onClick={() => void setAccountantCap(a,50)}>Limite 50</Button><Button size="sm" variant="outline" onClick={() => void setAccountantCap(a,null)}>Ilimitado</Button><Button size="sm" onClick={() => void changeSubscription("accountant",a.id,sub?.plan_id ?? null,"active",30,"Reativação/renovação pelo Super Admin")}>Ativar +30 dias</Button><Button size="sm" variant="destructive" onClick={() => void changeSubscription("accountant",a.id,sub?.plan_id ?? null,"suspended",null,"Suspensão administrativa")}>Suspender</Button><Button size="sm" variant="outline" onClick={() => { setDeleteTargetId(a.id); setDeleteConfirmEmail(""); }}>Eliminar conta</Button></div></div>;})}<div className="border-t p-5"><h3 className="font-medium">Pagamentos de comissões</h3>{commissionRows.map((c)=><div key={c.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-3 text-sm"><div><p className="font-medium">{c.contabilista_id} · {c.periodo}</p><p className="text-slate-500">{Number(c.valor_comissao||0).toLocaleString("pt-AO")} Kz · {c.status}</p></div>{c.status!=="pago" && <Button size="sm" onClick={()=>void markCommissionPaid(c)}>Marcar como Pago</Button>}</div>)}{!commissionRows.length && <p className="mt-2 text-sm text-slate-500">Não existem comissões lançadas.</p>}</div></section>}
        {tab === "receipts" && <div className="space-y-5"><section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Feed global de comprovativos</h2><p className="text-sm text-slate-500">Últimos 100 registos.</p></div>{receiptRows.map((r) => <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-b p-4 text-sm"><div><p className="font-medium">{r.reference || r.id}</p><p className="text-xs text-slate-500">Empresa {r.company_id} · {r.bank_code || "Banco não identificado"} · {new Date(r.created_at).toLocaleString("pt-AO")}</p></div><div className="text-right"><p className="font-semibold">{Number(r.amount || 0).toLocaleString("pt-AO")} {r.currency_code || "AOA"}</p><p className="text-xs text-slate-500">{r.status}</p></div></div>)}</section><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Blacklist global de fraudes</h2>{frauds.map((f) => <div key={f.id} className="border-t py-3 text-sm"><p className="font-medium">{f.transaction_reference}</p><p className="text-slate-500">{f.bank_code ?? "Banco não indicado"} · {f.reason}</p></div>)}{!frauds.length && <p className="mt-3 text-sm text-slate-500">Nenhuma referência registada.</p>}</section></div>}
{tab === "support" && <section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Pedidos de suporte</h2><p className="text-sm text-slate-500">Pedidos enviados pelos painéis das empresas e dos contabilistas.</p><div className="mt-3 flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-amber-50 px-3 py-1 text-amber-800">{supportRows.filter((t)=>t.status==="open").length} abertos</span><span className="rounded-full bg-blue-50 px-3 py-1 text-blue-800">{supportRows.filter((t)=>t.status==="in_progress").length} em tratamento</span><span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-800">{supportRows.filter((t)=>t.status==="resolved"||t.status==="closed").length} resolvidos</span></div></div>{supportRows.map((ticket)=><article key={ticket.id} className="space-y-3 border-b p-5 last:border-0"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold">{ticket.subject}</p><p className="mt-1 text-xs text-slate-500">{ticket.companies?.trade_name || (ticket.requester_role==="contabilista"?"Contabilista":"Empresa")} · {ticket.requester_role} · {new Date(ticket.created_at).toLocaleString("pt-AO")}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs">{ticket.status}</span></div><p className="whitespace-pre-wrap text-sm text-slate-700">{ticket.message}</p>{ticket.admin_response && <div className="rounded-lg bg-emerald-50 p-3 text-sm"><p className="mb-1 font-medium">Resposta administrativa</p>{ticket.admin_response}</div>}<div className="grid gap-2 sm:grid-cols-[1fr_auto]"><Textarea rows={2} placeholder="Escrever resposta ao cliente…" value={supportReplyDrafts[ticket.id] ?? ""} onChange={(e)=>setSupportReplyDrafts((drafts)=>({...drafts,[ticket.id]:e.target.value}))}/><Button size="sm" onClick={()=>void replySupportTicket(ticket)}>Enviar resposta</Button></div><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={()=>void updateSupportTicket(ticket,"in_progress")}>Em tratamento</Button><Button size="sm" variant="outline" onClick={()=>void updateSupportTicket(ticket,"waiting_user")}>A aguardar cliente</Button><Button size="sm" onClick={()=>void updateSupportTicket(ticket,"resolved")}>Marcar resolvido</Button><Button size="sm" variant="ghost" onClick={()=>void updateSupportTicket(ticket,"closed")}>Fechar</Button></div></article>)}{!supportRows.length && <p className="p-5 text-sm text-slate-500">Ainda não existem pedidos de suporte.</p>}</section>}{tab === "logs" && <section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Registo de auditoria administrativa</h2><p className="text-sm text-slate-500">Últimas 100 ações, com ator, entidade, motivo e valores anteriores/novos.</p></div>{auditLogs.length ? auditLogs.map((log) => <div key={log.id} className="border-b p-4 last:border-0"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{log.action} · {log.entity_type}</p><time className="text-xs text-slate-500">{new Date(log.created_at).toLocaleString("pt-AO")}</time></div><p className="mt-1 text-xs text-slate-500">Entidade: {log.entity_id ?? "—"} · Operador: {log.actor_user_id ?? "Sistema"}</p><pre className="mt-2 overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{JSON.stringify(log.details ?? {},null,2)}</pre></div>) : <p className="p-5 text-sm text-slate-500">Ainda não existem ações administrativas registadas.</p>}</section>}
                {tab === "plans" && <div className="grid gap-5 xl:grid-cols-2"><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Planos disponíveis</h2>{plans.map((p) => <div key={p.id} className="space-y-2 border-t py-3"><div className="flex items-center justify-between gap-3"><span className="font-medium">{p.nome} · {p.audience}</span><strong className="tabular-nums">{Number(p.preco_mensal).toLocaleString("pt-AO")} Kz</strong></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-3"><Input aria-label="Preço Kz" type="number" value={planDrafts[p.id]?.preco_mensal ?? p.preco_mensal} onChange={(e)=>setPlanDrafts((d)=>({...d,[p.id]:{...d[p.id],preco_mensal:e.target.value}}))}/><Input aria-label="Limite comprovativos" type="number" value={planDrafts[p.id]?.max_receipts ?? p.max_receipts ?? p.limite_comprovativos} onChange={(e)=>setPlanDrafts((d)=>({...d,[p.id]:{...d[p.id],max_receipts:e.target.value}}))}/><Input aria-label="Limite IBANs" type="number" value={planDrafts[p.id]?.max_ibans ?? p.max_ibans ?? p.limite_ibans} onChange={(e)=>setPlanDrafts((d)=>({...d,[p.id]:{...d[p.id],max_ibans:e.target.value}}))}/><Input aria-label="Limite dispositivos" type="number" placeholder="Dispositivos" value={planDrafts[p.id]?.max_devices ?? p.max_devices ?? 1} onChange={(e)=>setPlanDrafts((d)=>({...d,[p.id]:{...d[p.id],max_devices:e.target.value}}))}/><Input aria-label="Limite clientes" type="number" placeholder="Clientes" value={planDrafts[p.id]?.max_clients ?? p.max_clients ?? p.max_managed_companies ?? 0} onChange={(e)=>setPlanDrafts((d)=>({...d,[p.id]:{...d[p.id],max_clients:e.target.value,max_managed_companies:e.target.value}}))}/><Input aria-label="Product ID Kursinha" placeholder="Product ID Kursinha" value={planDrafts[p.id]?.kursinha_product_id ?? p.kursinha_product_id ?? ""} onChange={(e)=>setPlanDrafts((d)=>({...d,[p.id]:{...d[p.id],kursinha_product_id:e.target.value}}))}/></div><Input aria-label="Checkout URL Kursinha" placeholder="Link de checkout Kursinha" value={planDrafts[p.id]?.checkout_url ?? p.checkout_url ?? ""} onChange={(e)=>setPlanDrafts((d)=>({...d,[p.id]:{...d[p.id],checkout_url:e.target.value}}))}/><div className="flex justify-end"><Button size="sm" onClick={()=>void savePlan(p)}>Guardar alterações</Button></div></div>)}<div className="mt-4 grid gap-2"><Input placeholder="Nome do plano" value={planName} onChange={(e) => setPlanName(e.target.value)}/><div className="grid grid-cols-3 gap-2"><Input aria-label="Preço mensal" type="number" value={planPrice} onChange={(e) => setPlanPrice(e.target.value)}/><Input aria-label="Limite de comprovativos" type="number" value={planReceipts} onChange={(e) => setPlanReceipts(e.target.value)}/><Input aria-label="Limite de IBANs" type="number" value={planIbans} onChange={(e) => setPlanIbans(e.target.value)}/></div><Button onClick={() => void createPlan()}>Criar plano</Button></div></section></div>}
        {tab === "notifications" && <div className="space-y-5"><section className="rounded-xl border border-emerald-100 bg-white p-5 shadow-sm"><div className="mb-4"><h2 className="font-semibold">Criar comunicado</h2><p className="text-sm text-slate-500">Envie avisos às empresas, contabilistas, a toda a plataforma ou a destinatários específicos.</p></div><Input placeholder="Título do aviso" value={noticeTitle} onChange={(e) => setNoticeTitle(e.target.value)}/><Textarea className="mt-2" placeholder="Escreva a mensagem completa…" value={noticeMessage} onChange={(e) => setNoticeMessage(e.target.value)}/><div className="mt-3 grid gap-2 sm:grid-cols-2"><select aria-label="Público-alvo" className="h-10 rounded-md border bg-white px-3 text-sm" value={noticeAudience} onChange={(e) => { setNoticeAudience(e.target.value as any); setNoticeTargetIds([]); }}><option value="all">Empresas e contabilistas</option><option value="companies">Todas as empresas</option><option value="accountants">Todos os contabilistas</option><option value="selected_companies">Seleccionar empresas específicas</option><option value="selected_accountants">Seleccionar contabilistas específicos</option></select><select aria-label="Tipo de comunicado" className="h-10 rounded-md border bg-white px-3 text-sm" value={noticeType} onChange={(e) => setNoticeType(e.target.value as any)}><option value="info">Informativo</option><option value="warning">Alerta</option><option value="urgent">Alerta urgente</option><option value="update">Novidade / Actualização</option></select></div>{(noticeAudience === "selected_companies" || noticeAudience === "selected_accountants") && <div className="mt-4 rounded-lg border p-3"><div className="mb-2 flex items-center justify-between"><p className="text-sm font-medium">{noticeAudience === "selected_companies" ? "Empresas destinatárias" : "Contabilistas destinatários"}</p><span className="text-xs text-slate-500">{noticeTargetIds.length} seleccionado(s)</span></div><div className="max-h-56 space-y-2 overflow-y-auto">{(noticeAudience === "selected_companies" ? companies : accountants).map((person: any) => { const id = noticeAudience === "selected_companies" ? person.id : person.id; const name = noticeAudience === "selected_companies" ? person.trade_name : (person.professional_name || person.full_name || person.email); return <label key={id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-slate-50"><input type="checkbox" checked={noticeTargetIds.includes(id)} onChange={(e) => setNoticeTargetIds((ids) => e.target.checked ? [...ids,id] : ids.filter((value) => value !== id))}/><span>{name}</span></label>; })}{!(noticeAudience === "selected_companies" ? companies : accountants).length && <p className="text-sm text-slate-500">Não existem destinatários disponíveis.</p>}</div><div className="mt-2 flex gap-2"><Button size="sm" variant="outline" onClick={() => setNoticeTargetIds((noticeAudience === "selected_companies" ? companies : accountants).map((item:any)=>item.id))}>Seleccionar todos</Button><Button size="sm" variant="ghost" onClick={() => setNoticeTargetIds([])}>Limpar</Button></div></div>}<Button className="mt-4 w-full" onClick={() => void publishNotice()}>Enviar comunicado</Button></section><section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Histórico de notificações enviadas</h2></div>{notificationRows.map((n) => <div key={n.id} className="border-b p-4"><div className="flex justify-between gap-2"><p className="font-medium">{n.title}</p><span className="text-xs">{n.audience} · {n.notification_type}</span></div><p className="mt-1 text-sm text-slate-600">{n.message}</p><p className="mt-2 text-xs text-slate-400">{new Date(n.created_at).toLocaleString("pt-AO")}</p></div>)}{!notificationRows.length && <p className="p-5 text-sm text-slate-500">Ainda não há notificações.</p>}</section></div>}
        {tab === "overview" && metrics && <div className="space-y-5">
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[["MRR",Number(metrics.mrr_aoa||0).toLocaleString("pt-AO")+" Kz"],["GMV validado",Number(metrics.gmv_aoa||0).toLocaleString("pt-AO")+" Kz"],["Comprovativos validados",metrics.receipts_validated??0],["Validados nas últimas 24h",metrics.receipts_24h??0],["Empresas registadas",metrics.companies_total??companies.length],["Empresas em trial",metrics.companies_trial??trialCompanies],["Contabilistas",metrics.accountants_total??accountants.length],["Subscrições pagas activas",metrics.companies_active??activeCompanies],["Empresas em operação",activeCompanies+trialCompanies],["Fraudes bloqueadas",metrics.fraud_blacklist_total??frauds.length]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p></div>)}
          </section>
          <section className="grid gap-5 xl:grid-cols-2">
            <div className="rounded-xl border bg-white p-5"><h2 className="mb-1 font-semibold">Receita mensal confirmada</h2><p className="mb-4 text-xs text-slate-500">Pagamentos de subscrições aprovados, sem estimativas.</p><div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={metrics.revenue_monthly||[]}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="month_key"/><YAxis/><Tooltip formatter={(value:any)=>Number(value).toLocaleString("pt-AO")+" Kz"}/><Legend/><Bar dataKey="revenue_aoa" name="Receita (Kz)" fill="#059669"/></BarChart></ResponsiveContainer></div>{!(metrics.revenue_monthly||[]).length&&<p className="text-sm text-slate-500">Ainda não existem pagamentos aprovados no período.</p>}</div>
            <div className="rounded-xl border bg-white p-5"><h2 className="mb-1 font-semibold">Crescimento da plataforma</h2><p className="mb-4 text-xs text-slate-500">Novas empresas e contabilistas por mês.</p><div className="h-72"><ResponsiveContainer width="100%" height="100%"><LineChart data={(metrics.new_companies_monthly||[]).map((m:any)=>({month:m.month_key,companies:m.total,accountants:(metrics.new_accountants_monthly||[]).find((a:any)=>a.month_key===m.month_key)?.total||0}))}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="month"/><YAxis allowDecimals={false}/><Tooltip/><Legend/><Line type="monotone" dataKey="companies" name="Empresas" stroke="#059669" strokeWidth={2}/><Line type="monotone" dataKey="accountants" name="Contabilistas" stroke="#2563eb" strokeWidth={2}/></LineChart></ResponsiveContainer></div></div>
            <div className="rounded-xl border bg-white p-5 xl:col-span-2"><h2 className="mb-1 font-semibold">Produtividade e volume validado</h2><p className="mb-4 text-xs text-slate-500">Quantidade de comprovativos e valor financeiro validado por mês.</p><div className="h-72"><ResponsiveContainer width="100%" height="100%"><LineChart data={metrics.receipts_monthly||[]}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="month_key"/><YAxis yAxisId="count" allowDecimals={false}/><YAxis yAxisId="amount" orientation="right"/><Tooltip/><Legend/><Line yAxisId="count" type="monotone" dataKey="validated_count" name="Comprovativos" stroke="#059669" strokeWidth={2}/><Line yAxisId="amount" type="monotone" dataKey="validated_amount" name="Volume (Kz)" stroke="#2563eb" strokeWidth={2}/></LineChart></ResponsiveContainer></div></div>
          </section>
        </div>}
        {tab === "overview" && <section className="rounded-xl border bg-white p-5"><div className="mb-3"><h2 className="font-semibold">Oportunidades quentes</h2><p className="text-xs text-slate-500">Contas que já consumiram pelo menos 80% do limite do plano.</p></div>{hotOpportunities.length ? hotOpportunities.map((item) => <div key={item.company.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-3"><div><p className="font-medium">{item.company.trade_name}</p><p className="text-xs text-slate-500">{item.used}/{item.limit} comprovativos utilizados</p></div><span className="rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-700">{item.percent}%</span></div>) : <p className="border-t pt-3 text-sm text-slate-500">Ainda não há empresas com consumo igual ou superior a 80% do limite.</p>}</section>}
        {tab === "overview" && <section className="grid gap-4 md:grid-cols-2"><div className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Oferta gratuita Kursinha</h2><p className="mt-1 text-sm text-slate-500">Define o critério global da experiência gratuita.</p><select className="mt-3 h-10 w-full rounded-md border bg-white px-3" value={offerMode} onChange={(e)=>setOfferMode(e.target.value as any)}><option value="days">Modo Dias</option><option value="volume">Modo Volume</option></select><div className="mt-3 grid grid-cols-2 gap-2"><Input type="number" aria-label="Dias grátis" value={trialDays} onChange={(e)=>setTrialDays(e.target.value)}/><Input type="number" aria-label="Comprovativos grátis" value={freeReceiptLimit} onChange={(e)=>setFreeReceiptLimit(e.target.value)}/></div><Button className="mt-3" onClick={()=>void saveOfferMode()}>Guardar oferta</Button></div><div className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Modo de manutenção</h2><p className="mt-1 text-sm text-slate-500">Guarda a configuração global no Supabase. A aplicação pública deve consumir esta definição para bloquear o acesso.</p><Button className="mt-4" variant={maintenance?"destructive":"default"} onClick={()=>void toggleMaintenance()}>{maintenance?"Desactivar manutenção":"Activar manutenção"}</Button></div></section>}
      </div>
    </main>
  </div>;
}
