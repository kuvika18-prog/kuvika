import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Activity, Building2, Calculator, CreditCard, FileSearch, LogOut, Megaphone, RefreshCw, ShieldAlert, ShieldCheck, ScrollText } from "lucide-react";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/lib/supabase";
import { useAppStore } from "@/state/app-store";
import { authService } from "@/services";

type Tab = "overview" | "companies" | "whatsapp" | "accountants" | "fraud" | "plans" | "logs";
type CompanyRow = { id: string; trade_name: string; nif: string; subscription_status: string; data_expiracao: string | null; plan_id: string | null };
type PlanRow = { id: string; nome: string; code?: string | null; audience?: string | null; preco_mensal: number; limite_comprovativos: number; limite_ibans: number; max_receipts?: number | null; max_ibans?: number | null; is_active: boolean };
type SessionRow = { id: string; company_id: string; phone_number: string | null; status: string; last_activity_at: string | null; last_error?: string | null; companies?: { trade_name: string } | null };

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Torre de Controlo — Kuvika" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: AdminPage,
});

const API_BASE_URL = ((import.meta.env["VITE_API_BASE_URL"] as string | undefined) ?? "https://kuvika-baiyler-whapp-production.up.railway.app").replace(/\/$/, "");

const tabs: { id: Tab; label: string; icon: typeof Activity }[] = [
  { id: "overview", label: "Torre de Controlo", icon: Activity },
  { id: "companies", label: "Empresas & Assinaturas", icon: Building2 },
  { id: "whatsapp", label: "Instâncias WhatsApp", icon: RefreshCw },
  { id: "accountants", label: "Contabilistas & Comissões", icon: Calculator },
  { id: "fraud", label: "Laboratório Antifraude", icon: ShieldAlert },
  { id: "plans", label: "Planos & Avisos", icon: Megaphone },
  { id: "logs", label: "Auditoria & Segurança", icon: ScrollText },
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
      ]);
      const labels = [
        "Empresas", "Planos", "Conexões WhatsApp", "Contabilistas",
        "Blacklist de fraudes", "Pagamentos pendentes", "Comprovativos",
        "Subscrições", "Auditoria administrativa",
      ];
      const failed = results
        .map((result, index) => result.error ? `${labels[index]}: ${result.error.message}` : null)
        .filter((message): message is string => Boolean(message));
      if (failed.length) throw new Error(`Falha ao consultar dados administrativos — ${failed.join(" | ")}`);
      setCompanies((results[0].data ?? []) as CompanyRow[]);
      setPlans((results[1].data ?? []) as PlanRow[]);
      setSessions((results[2].data ?? []) as SessionRow[]);
      setAccountants(results[3].data ?? []);
      setFrauds(results[4].data ?? []);
      setPayments(results[5].data ?? []);
      const receiptRows = results[6].data ?? [];
      setSubscriptions(results[7].data ?? []);
      setAuditLogs(results[8].data ?? []);
      setReceiptStats({ total: receiptRows.length, approved: receiptRows.filter((r: any) => r.status === "aprovado").length, fraud: receiptRows.filter((r: any) => r.status === "fraude").length, pending: receiptRows.filter((r: any) => !["aprovado", "fraude"].includes(r.status)).length });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao carregar dados administrativos.");
    } finally { setLoading(false); }
  }

  useEffect(() => { if (role === "super_admin") void load(); }, [role]);

  const activeCompanies = useMemo(() => companies.filter((c) => c.subscription_status === "ativo").length, [companies]);
  const trialCompanies = useMemo(() => companies.filter((c) => c.subscription_status === "trial").length, [companies]);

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
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from("avisos_globais").insert({ titulo: noticeTitle.trim(), mensagem: noticeMessage.trim(), is_published: true, created_by: auth.user?.id });
    if (error) return toast.error(error.message);
    setNoticeTitle(""); setNoticeMessage(""); toast.success("Aviso publicado."); await load();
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
        <div><p className="text-xs text-slate-500">Kuvika / Super Admin</p><h1 className="font-semibold">{tabs.find((t) => t.id === tab)?.label}</h1></div>
        <div className="flex items-center gap-2"><Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className={`mr-2 size-4 ${loading ? "animate-spin" : ""}`}/>Atualizar</Button><Button variant="outline" size="sm" onClick={() => void leaveAdmin()}><LogOut className="mr-2 size-4"/>Voltar ao site</Button></div>
      </header>
      <nav className="flex gap-1 overflow-x-auto border-b bg-white p-2 lg:hidden">{tabs.map((item) => <button key={item.id} onClick={() => setTab(item.id)} className={`whitespace-nowrap rounded-md px-3 py-2 text-xs ${tab === item.id ? "bg-slate-900 text-white" : "bg-slate-100"}`}>{item.label}</button>)}</nav>
      <div className="space-y-6 p-5 md:p-8">
        {loading ? <p className="text-sm text-slate-500">A carregar dados reais do Supabase…</p> : null}
        {tab === "overview" && <><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[
          ["Empresas ativas",activeCompanies,Building2],["Empresas em trial",trialCompanies,Activity],["Contabilistas parceiros",accountants.length,Calculator],["Fraudes na blacklist",frauds.length,ShieldAlert],["Comprovativos registados",receiptStats.total,FileSearch],["Aprovados automaticamente",receiptStats.approved,ShieldCheck]
        ].map(([label,value,Icon]: any) => <section key={label} className="rounded-xl border border-slate-200 bg-white p-5"><Icon className="mb-3 size-5 text-emerald-600"/><p className="text-sm text-slate-500">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p></section>)}</div><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Pagamentos de assinatura por aprovar</h2>{payments.length ? payments.map((p) => <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-3"><div><p className="font-medium">{p.companies?.trade_name ?? "Empresa"}</p><p className="text-sm text-slate-500">{Number(p.valor).toLocaleString("pt-AO")} Kz</p></div><div className="flex gap-2"><Button size="sm" onClick={() => void approvePayment(p,true)}>Aprovar</Button><Button size="sm" variant="outline" onClick={() => void approvePayment(p,false)}>Rejeitar</Button></div></div>) : <p className="mt-3 text-sm text-slate-500">Sem pagamentos pendentes.</p>}</section></>}
        {tab === "companies" && <section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Empresas & subscrições</h2><p className="text-sm text-slate-500">Alterações de plano, renovação e suspensão passam por operação autorizada no servidor e ficam auditadas.</p><Input className="mt-3 max-w-xl" placeholder="Motivo obrigatório para suspender uma empresa" value={adminReason} onChange={(e) => setAdminReason(e.target.value)}/></div>{companies.map((c) => { const sub = subscriptions.find((s) => s.subject_type === "company" && s.company_id === c.id); return <div key={c.id} className="flex flex-col gap-3 border-b p-4 last:border-0 xl:flex-row xl:items-center xl:justify-between"><div className="min-w-0"><p className="font-medium">{c.trade_name}</p><p className="text-xs text-slate-500">NIF {c.nif || "Não indicado"} · {sub?.status ?? c.subscription_status} · Expira: {sub?.expires_at ? new Date(sub.expires_at).toLocaleDateString("pt-AO") : c.data_expiracao ? new Date(c.data_expiracao).toLocaleDateString("pt-AO") : "Não definida"}</p><p className="text-xs text-slate-500">Comprovativos usados: {sub?.receipt_usage ?? 0}</p></div><div className="flex flex-wrap items-center gap-2"><select aria-label={`Plano de ${c.trade_name}`} className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm" value={sub?.plan_id ?? c.plan_id ?? ""} onChange={(e) => void changeSubscription("company",c.id,e.target.value || null,null,null,"Alteração de plano pelo Super Admin")}><option value="">Manter plano atual</option>{plans.filter((p) => p.audience === "empresa").map((p) => <option key={p.id} value={p.id}>{p.nome} · {Number(p.preco_mensal).toLocaleString("pt-AO")} Kz</option>)}</select><Button size="sm" variant="outline" onClick={() => void renew(c,30)}>Ativar / +30 dias</Button><Button size="sm" variant="outline" onClick={() => void renew(c,365)}>+1 ano</Button>{sub?.status === "suspended" || c.subscription_status === "bloqueado" ? <Button size="sm" onClick={() => void renew(c,30)}>Reativar</Button> : <Button size="sm" variant="destructive" onClick={() => void suspend(c)}>Suspender</Button>}</div></div>;})}</section>}
        {tab === "whatsapp" && <section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Monitor de instâncias WhatsApp</h2><p className="text-sm text-slate-500">Os comandos ficam em fila para o serviço Railway consumir.</p></div>{sessions.map((s) => <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 border-b p-4"><div><p className="font-medium">{s.companies?.trade_name ?? s.company_id}</p><p className="text-xs text-slate-500">{s.phone_number ?? "Sem número"} · {s.status} · {s.last_activity_at ? new Date(s.last_activity_at).toLocaleString("pt-AO") : "Sem atividade"}</p>{s.last_error && <p className="mt-1 text-xs text-red-600">{s.last_error}</p>}</div><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => void command(s,"reconnect")}>Reconectar</Button><Button size="sm" variant="destructive" onClick={() => void command(s,"reset")}>Resetar sessão</Button></div></div>)}</section>}
        {tab === "accountants" && <section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Contabilistas parceiros</h2><p className="text-sm text-slate-500">Gestão de plano, ativação e suspensão com registo de auditoria.</p></div>{accountants.map((a) => { const sub = subscriptions.find((s) => s.subject_type === "accountant" && s.user_id === a.id); return <div key={a.id} className="flex flex-col gap-3 border-b p-4 last:border-0 xl:flex-row xl:items-center xl:justify-between"><div><p className="font-medium">{a.full_name}</p><p className="text-sm text-slate-500">{a.email} · OCPCA: {a.ocpca_number ?? "Não indicado"} · {sub?.status ?? (a.is_active ? "Ativo" : "Inativo")}</p><p className="text-xs text-slate-500">Expira: {sub?.expires_at ? new Date(sub.expires_at).toLocaleDateString("pt-AO") : "Não definida"}</p>{deleteTargetId === a.id && <div className="mt-3 flex flex-wrap items-center gap-2"><Input className="max-w-xs" type="email" placeholder="Digite o email exato para confirmar" value={deleteConfirmEmail} onChange={(e) => setDeleteConfirmEmail(e.target.value)}/><Button size="sm" variant="destructive" disabled={deleteBusy} onClick={() => void deleteAccountant(a)}>{deleteBusy ? "A eliminar…" : "Confirmar eliminação"}</Button><Button size="sm" variant="outline" onClick={() => { setDeleteTargetId(null); setDeleteConfirmEmail(""); }}>Cancelar</Button></div>}</div><div className="flex flex-wrap items-center gap-2"><select aria-label={`Plano de ${a.full_name}`} className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm" value={sub?.plan_id ?? ""} onChange={(e) => void changeSubscription("accountant",a.id,e.target.value || null,null,null,"Alteração de plano pelo Super Admin")}><option value="">Manter plano atual</option>{plans.filter((p) => p.audience === "contabilista").map((p) => <option key={p.id} value={p.id}>{p.nome} · {Number(p.preco_mensal).toLocaleString("pt-AO")} Kz</option>)}</select><Button size="sm" onClick={() => void changeSubscription("accountant",a.id,sub?.plan_id ?? null,"active",30,"Reativação/renovação pelo Super Admin")}>Ativar +30 dias</Button><Button size="sm" variant="destructive" onClick={() => void changeSubscription("accountant",a.id,sub?.plan_id ?? null,"suspended",null,"Suspensão administrativa")}>Suspender</Button><Button size="sm" variant="outline" onClick={() => { setDeleteTargetId(a.id); setDeleteConfirmEmail(""); }}>Eliminar conta</Button></div></div>;})}<div className="border-t p-5"><h3 className="font-medium">Pagamentos de comissões</h3><p className="mt-1 text-sm text-slate-500">O lançamento de repasses será ligado ao fluxo de comissões na próxima entrega desta fase.</p></div></section>}
        {tab === "fraud" && <div className="space-y-5"><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Blacklist global de fraudes</h2>{frauds.map((f) => <div key={f.id} className="border-t py-3 text-sm"><p className="font-medium">{f.transaction_reference}</p><p className="text-slate-500">{f.bank_code ?? "Banco não indicado"} · {f.reason}</p></div>)}{!frauds.length && <p className="mt-3 text-sm text-slate-500">Nenhuma referência registada.</p>}</section></div>}
{tab === "logs" && <section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Registo de auditoria administrativa</h2><p className="text-sm text-slate-500">Últimas 100 ações, com ator, entidade, motivo e valores anteriores/novos.</p></div>{auditLogs.length ? auditLogs.map((log) => <div key={log.id} className="border-b p-4 last:border-0"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{log.action} · {log.entity_type}</p><time className="text-xs text-slate-500">{new Date(log.created_at).toLocaleString("pt-AO")}</time></div><p className="mt-1 text-xs text-slate-500">Entidade: {log.entity_id ?? "—"} · Operador: {log.actor_user_id ?? "Sistema"}</p><pre className="mt-2 overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{JSON.stringify(log.details ?? {},null,2)}</pre></div>) : <p className="p-5 text-sm text-slate-500">Ainda não existem ações administrativas registadas.</p>}</section>}
                {tab === "plans" && <div className="grid gap-5 xl:grid-cols-2"><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Planos disponíveis</h2>{plans.map((p) => <div key={p.id} className="flex justify-between border-t py-3 text-sm"><span>{p.nome} · {p.limite_comprovativos} comprovativos · {p.limite_ibans} IBANs</span><strong className="tabular-nums">{Number(p.preco_mensal).toLocaleString("pt-AO")} Kz</strong></div>)}<div className="mt-4 grid gap-2"><Input placeholder="Nome do plano" value={planName} onChange={(e) => setPlanName(e.target.value)}/><div className="grid grid-cols-3 gap-2"><Input aria-label="Preço mensal" type="number" value={planPrice} onChange={(e) => setPlanPrice(e.target.value)}/><Input aria-label="Limite de comprovativos" type="number" value={planReceipts} onChange={(e) => setPlanReceipts(e.target.value)}/><Input aria-label="Limite de IBANs" type="number" value={planIbans} onChange={(e) => setPlanIbans(e.target.value)}/></div><Button onClick={() => void createPlan()}>Criar plano</Button></div></section><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Avisos globais</h2><Input className="mt-4" placeholder="Título do aviso" value={noticeTitle} onChange={(e) => setNoticeTitle(e.target.value)}/><Textarea className="mt-2" placeholder="Mensagem a apresentar às empresas" value={noticeMessage} onChange={(e) => setNoticeMessage(e.target.value)}/><Button className="mt-3 w-full" onClick={() => void publishNotice()}>Publicar aviso</Button></section></div>}
      </div>
    </main>
  </div>;
}
