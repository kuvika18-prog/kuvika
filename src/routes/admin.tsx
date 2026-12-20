import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Activity, Building2, Calculator, CreditCard, FileSearch, Megaphone, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/lib/supabase";
import { useAppStore } from "@/state/app-store";

type Tab = "overview" | "companies" | "whatsapp" | "accountants" | "fraud" | "plans";
type CompanyRow = { id: string; trade_name: string; nif: string; subscription_status: string; data_expiracao: string | null; plan_id: string | null };
type PlanRow = { id: string; nome: string; preco_mensal: number; limite_comprovativos: number; limite_ibans: number; is_active: boolean };
type SessionRow = { id: string; company_id: string; phone_number: string | null; status: string; last_activity_at: string | null; companies?: { trade_name: string } | null };

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Torre de Controlo — Kuvika" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: AdminPage,
});

const tabs: { id: Tab; label: string; icon: typeof Activity }[] = [
  { id: "overview", label: "Torre de Controlo", icon: Activity },
  { id: "companies", label: "Empresas & Assinaturas", icon: Building2 },
  { id: "whatsapp", label: "Instâncias WhatsApp", icon: RefreshCw },
  { id: "accountants", label: "Contabilistas & Comissões", icon: Calculator },
  { id: "fraud", label: "Laboratório Antifraude", icon: ShieldAlert },
  { id: "plans", label: "Planos & Avisos", icon: Megaphone },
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

  async function load() {
    setLoading(true);
    try {
      const results = await Promise.all([
        supabase.from("companies").select("id,trade_name,nif,subscription_status,data_expiracao,plan_id").order("created_at", { ascending: false }),
        supabase.from("planos").select("*").order("preco_mensal"),
        supabase.from("whatsapp_connections").select("id,company_id,phone_number,status,last_activity_at,companies(trade_name)"),
        supabase.from("profiles").select("id,full_name,email,ocpca_number,referral_code,is_active").eq("role", "contabilista"),
        supabase.from("blacklist_fraudes").select("*").order("created_at", { ascending: false }).limit(100),
        supabase.from("pagamentos_assinaturas").select("*,companies(trade_name)").eq("status", "pendente").order("created_at", { ascending: false }),
        supabase.from("receipts").select("id,status"),
      ]);
      for (const result of results) if (result.error) throw result.error;
      setCompanies((results[0].data ?? []) as CompanyRow[]);
      setPlans((results[1].data ?? []) as PlanRow[]);
      setSessions((results[2].data ?? []) as SessionRow[]);
      setAccountants(results[3].data ?? []);
      setFrauds(results[4].data ?? []);
      setPayments(results[5].data ?? []);
      const receiptRows = results[6].data ?? [];
      setReceiptStats({ total: receiptRows.length, approved: receiptRows.filter((r: any) => r.status === "aprovado").length, fraud: receiptRows.filter((r: any) => r.status === "fraude").length, pending: receiptRows.filter((r: any) => !["aprovado", "fraude"].includes(r.status)).length });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao carregar dados administrativos.");
    } finally { setLoading(false); }
  }

  useEffect(() => { if (role === "super_admin") void load(); }, [role]);

  const activeCompanies = useMemo(() => companies.filter((c) => c.subscription_status === "ativo").length, [companies]);
  const trialCompanies = useMemo(() => companies.filter((c) => c.subscription_status === "trial").length, [companies]);

  async function renew(company: CompanyRow, days: number) {
    const expiry = new Date(Math.max(Date.now(), company.data_expiracao ? new Date(company.data_expiracao).getTime() : 0));
    expiry.setDate(expiry.getDate() + days);
    const { error } = await supabase.from("companies").update({ data_expiracao: expiry.toISOString(), subscription_status: "ativo", suspended_at: null, suspended_reason: null }).eq("id", company.id);
    if (error) return toast.error(error.message);
    toast.success("Subscrição atualizada.");
    await load();
  }
  async function suspend(company: CompanyRow) {
    const { error } = await supabase.from("companies").update({ subscription_status: "bloqueado", suspended_at: new Date().toISOString() }).eq("id", company.id);
    if (error) return toast.error(error.message);
    toast.success("Empresa suspensa. O backend WhatsApp deve consumir este estado para pausar a sessão.");
    await load();
  }
  async function command(session: SessionRow, action: string) {
    const { error } = await supabase.from("whatsapp_connections").update({ requested_action: action, action_requested_at: new Date().toISOString() }).eq("id", session.id);
    if (error) return toast.error(error.message);
    toast.success("Comando registado para o worker WhatsApp.");
    await load();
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
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className={`mr-2 size-4 ${loading ? "animate-spin" : ""}`}/>Atualizar</Button>
      </header>
      <nav className="flex gap-1 overflow-x-auto border-b bg-white p-2 lg:hidden">{tabs.map((item) => <button key={item.id} onClick={() => setTab(item.id)} className={`whitespace-nowrap rounded-md px-3 py-2 text-xs ${tab === item.id ? "bg-slate-900 text-white" : "bg-slate-100"}`}>{item.label}</button>)}</nav>
      <div className="space-y-6 p-5 md:p-8">
        {loading ? <p className="text-sm text-slate-500">A carregar dados reais do Supabase…</p> : null}
        {tab === "overview" && <><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[
          ["Empresas ativas",activeCompanies,Building2],["Empresas em trial",trialCompanies,Activity],["Contabilistas parceiros",accountants.length,Calculator],["Fraudes na blacklist",frauds.length,ShieldAlert],["Comprovativos registados",receiptStats.total,FileSearch],["Aprovados automaticamente",receiptStats.approved,ShieldCheck]
        ].map(([label,value,Icon]: any) => <section key={label} className="rounded-xl border border-slate-200 bg-white p-5"><Icon className="mb-3 size-5 text-emerald-600"/><p className="text-sm text-slate-500">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p></section>)}</div><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Pagamentos de assinatura por aprovar</h2>{payments.length ? payments.map((p) => <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-3"><div><p className="font-medium">{p.companies?.trade_name ?? "Empresa"}</p><p className="text-sm text-slate-500">{Number(p.valor).toLocaleString("pt-AO")} Kz</p></div><div className="flex gap-2"><Button size="sm" onClick={() => void approvePayment(p,true)}>Aprovar</Button><Button size="sm" variant="outline" onClick={() => void approvePayment(p,false)}>Rejeitar</Button></div></div>) : <p className="mt-3 text-sm text-slate-500">Sem pagamentos pendentes.</p>}</section></>}
        {tab === "companies" && <section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Empresas & subscrições</h2><p className="text-sm text-slate-500">Renovações e suspensão são gravadas no banco.</p></div>{companies.map((c) => <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 border-b p-4 last:border-0"><div><p className="font-medium">{c.trade_name}</p><p className="text-xs text-slate-500">NIF {c.nif} · {c.subscription_status} · Expira: {c.data_expiracao ? new Date(c.data_expiracao).toLocaleDateString("pt-AO") : "Não definida"}</p></div><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => void renew(c,30)}>Renovar +30 dias</Button><Button size="sm" variant="outline" onClick={() => void renew(c,365)}>+1 ano</Button><Button size="sm" variant="destructive" onClick={() => void suspend(c)}>Suspender</Button></div></div>)}</section>}
        {tab === "whatsapp" && <section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Monitor de instâncias WhatsApp</h2><p className="text-sm text-slate-500">Os comandos ficam em fila para o serviço Railway consumir.</p></div>{sessions.map((s) => <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 border-b p-4"><div><p className="font-medium">{s.companies?.trade_name ?? s.company_id}</p><p className="text-xs text-slate-500">{s.phone_number ?? "Sem número"} · {s.status} · {s.last_activity_at ? new Date(s.last_activity_at).toLocaleString("pt-AO") : "Sem atividade"}</p></div><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => void command(s,"reconnect")}>Reconectar</Button><Button size="sm" variant="destructive" onClick={() => void command(s,"reset")}>Resetar sessão</Button></div></div>)}</section>}
        {tab === "accountants" && <section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-5"><h2 className="font-semibold">Contabilistas parceiros</h2></div>{accountants.map((a) => <div key={a.id} className="border-b p-4"><p className="font-medium">{a.full_name}</p><p className="text-sm text-slate-500">{a.email} · OCPCA: {a.ocpca_number ?? "Não indicado"} · Código: {a.referral_code ?? "—"}</p></div>)}<div className="border-t p-5"><h3 className="font-medium">Pagamentos de comissões</h3><p className="mt-1 text-sm text-slate-500">O registo de repasses requer lançamento de comissão validada na tabela comissoes_contabilistas.</p></div></section>}
        {tab === "fraud" && <div className="space-y-5"><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Blacklist global de fraudes</h2>{frauds.map((f) => <div key={f.id} className="border-t py-3 text-sm"><p className="font-medium">{f.transaction_reference}</p><p className="text-slate-500">{f.bank_code ?? "Banco não indicado"} · {f.reason}</p></div>)}{!frauds.length && <p className="mt-3 text-sm text-slate-500">Nenhuma referência registada.</p>}</section></div>}
        {tab === "plans" && <div className="grid gap-5 xl:grid-cols-2"><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Planos disponíveis</h2>{plans.map((p) => <div key={p.id} className="flex justify-between border-t py-3 text-sm"><span>{p.nome} · {p.limite_comprovativos} comprovativos · {p.limite_ibans} IBANs</span><strong className="tabular-nums">{Number(p.preco_mensal).toLocaleString("pt-AO")} Kz</strong></div>)}<div className="mt-4 grid gap-2"><Input placeholder="Nome do plano" value={planName} onChange={(e) => setPlanName(e.target.value)}/><div className="grid grid-cols-3 gap-2"><Input aria-label="Preço mensal" type="number" value={planPrice} onChange={(e) => setPlanPrice(e.target.value)}/><Input aria-label="Limite de comprovativos" type="number" value={planReceipts} onChange={(e) => setPlanReceipts(e.target.value)}/><Input aria-label="Limite de IBANs" type="number" value={planIbans} onChange={(e) => setPlanIbans(e.target.value)}/></div><Button onClick={() => void createPlan()}>Criar plano</Button></div></section><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Avisos globais</h2><Input className="mt-4" placeholder="Título do aviso" value={noticeTitle} onChange={(e) => setNoticeTitle(e.target.value)}/><Textarea className="mt-2" placeholder="Mensagem a apresentar às empresas" value={noticeMessage} onChange={(e) => setNoticeMessage(e.target.value)}/><Button className="mt-3 w-full" onClick={() => void publishNotice()}>Publicar aviso</Button></section></div>}
      </div>
    </main>
  </div>;
}
