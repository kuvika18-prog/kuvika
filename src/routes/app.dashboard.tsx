import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  CheckCircle,
  Clock,
  FileCheck,
  FileText,
  Landmark,
  MessageCircle,
  MoreHorizontal,
  ShieldAlert,
  ShieldQuestion,
  TrendingUp,
} from "lucide-react";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ReceiptDrawer } from "@/components/receipts/receipt-drawer";
import { StatementUpload } from "@/components/reconciliation/statement-upload";
import { ReceiptStatusBadge, ToneBadge, TONE_ICON_CLASS, type Tone } from "@/components/shared/status-badge";
import { ErrorState, KpiCard, PageHeader, Panel, PanelHeader, TableSkeleton } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useReceipts, useSetReceiptStatus } from "@/hooks/use-receipts";
import { useAppStore } from "@/state/app-store";
import { cn } from "@/lib/utils";
import { dashboardService, queryKeys } from "@/services";
import type { ActivityItem } from "@/types";
import { formatKz, formatKzCompact, formatTime } from "@/utils/format";

export const Route = createFileRoute("/app/dashboard")({
  head: () => ({ meta: [{ title: "Painel Principal — Kuvika" }] }),
  component: DashboardPage,
});

const ACTIVITY: Record<ActivityItem["kind"], { icon: typeof Clock; tone: Tone }> = {
  whatsapp: { icon: MessageCircle, tone: "success" },
  pdf: { icon: FileText, tone: "info" },
  fraude: { icon: ShieldAlert, tone: "danger" },
  validado: { icon: FileCheck, tone: "success" },
  conciliado: { icon: Landmark, tone: "neutral" },
};

function DashboardPage() {
  const companyId = useAppStore((state) => {
    const userId = state.session?.userId;
    return userId ? state.companies[userId]?.id : undefined;
  });

  const subscription = useQuery({
    queryKey: ["subscription", "company", companyId ?? "none"],
    enabled: Boolean(companyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("subscriptions")
        .select("status,expires_at,grace_until,receipt_usage,trial_receipt_limit,credits_limit,credits_used,credits_expires_at,plan:planos(nome,code,max_receipts,checkout_url)")
        .eq("subject_type", "company")
        .eq("company_id", companyId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const summary = useQuery({ queryKey: [...queryKeys.dashboardSummary, companyId ?? "no-company"], queryFn: () => dashboardService.getSummary(), enabled: Boolean(companyId) });
  const activity = useQuery({ queryKey: [...queryKeys.dashboardActivity, companyId ?? "no-company"], queryFn: () => dashboardService.getActivity(), enabled: Boolean(companyId) });
  const weekly = useQuery({ queryKey: [...queryKeys.dashboardWeekly, companyId ?? "no-company"], queryFn: () => dashboardService.getWeekly(), enabled: Boolean(companyId) });
  const receipts = useReceipts();
  const setStatus = useSetReceiptStatus();
  const [openId, setOpenId] = useState<string | null>(null);
  const latest = receipts.data?.slice(0, 5) ?? [];
  const open = receipts.data?.find((r) => r.id === openId) ?? null;
  const s = summary.data;

  return (
    <>
      <PageHeader title="Dashboard da Empresa" subtitle="Monitorização de pagamentos em tempo real." />


      <Panel>
        <PanelHeader title="Plano e subscrição" actions={<Button asChild size="sm" variant="outline"><Link to="/" hash="precos">Ver planos</Link></Button>} />
        {subscription.isPending ? (
          <p className="px-5 pb-5 text-sm text-muted-foreground">A carregar o estado da subscrição…</p>
        ) : subscription.isError ? (
          <p className="px-5 pb-5 text-sm text-destructive">Não foi possível carregar a subscrição.</p>
        ) : subscription.data ? (() => {
          const sub = subscription.data as any;
          const isFreeTrial = sub.plan?.code === "empresa_free_trial" || sub.status === "trial";
          const expiryValue = isFreeTrial ? (sub.credits_expires_at ?? sub.expires_at) : sub.expires_at;
          const expiry = expiryValue ? new Date(expiryValue) : null;
          const daysLeft = expiry ? Math.max(0, Math.ceil((expiry.getTime() - Date.now()) / 86400000)) : null;
          const limit = isFreeTrial ? Number(sub.credits_limit ?? 20) : sub.plan?.max_receipts ?? sub.trial_receipt_limit;
          const used = Number(isFreeTrial ? sub.credits_used ?? 0 : sub.receipt_usage ?? 0);
          const percent = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
          const statusLabel: Record<string, string> = { trial: "Plano gratuito", active: "Ativa", past_due: "Pagamento pendente", expired: "Expirada", suspended: "Suspensa", cancelled: "Cancelada" };
          return <div className="grid gap-4 px-5 pb-5 sm:grid-cols-3">
            <div><p className="text-xs text-muted-foreground">Estado</p><p className="mt-1 font-semibold">{statusLabel[sub.status] ?? sub.status}</p><p className="mt-1 text-xs text-muted-foreground">{sub.plan?.nome ?? "Oferta inicial Kuvika"}</p></div>
            <div><p className="text-xs text-muted-foreground">{isFreeTrial ? "Validade dos créditos" : "Tempo restante"}</p><p className="mt-1 font-semibold">{daysLeft === null ? "Sem data definida" : daysLeft === 0 ? "Termina hoje" : `${daysLeft} dias`}</p><p className="mt-1 text-xs text-muted-foreground">{expiry ? `Até ${expiry.toLocaleDateString("pt-AO")}` : "Consulte as condições da oferta"}</p></div>
            <div><div className="flex items-center justify-between text-xs"><span className="text-muted-foreground">{isFreeTrial ? "Validações gratuitas utilizadas" : "Comprovativos usados no ciclo"}</span><span className="font-medium tabular-nums">{used}{limit ? ` / ${limit}` : " / ilimitado"}</span></div>{limit ? <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent}%` }} /></div> : <div className="mt-2 h-2 rounded-full bg-muted" />}<p className="mt-1 text-xs text-muted-foreground">{limit ? `${Math.max(0, limit - used)} disponíveis` : "Sem limite de comprovativos configurado"}</p>{isFreeTrial && used >= 17 && <p className="mt-2 text-xs font-medium text-amber-700">Restam apenas {Math.max(0, limit - used)} validações gratuitas. Consulte os planos para continuar sem interrupções.</p>}</div>
          </div>;
        })() : <p className="px-5 pb-5 text-sm text-muted-foreground">Ainda não existe uma subscrição associada a esta empresa.</p>}
      </Panel>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard
          title="Total Confirmado Hoje"
          value={s ? formatKz(s.confirmedToday) : ""}
          icon={CheckCircle}
          tone="success"
          loading={summary.isPending}
          footer={
            s && (
              <ToneBadge tone="success" icon={TrendingUp}>
                {s.confirmedTrend}
              </ToneBadge>
            )
          }
        />
        <KpiCard title="Comprovativos Validados" value={String(s?.validated24h ?? "")} icon={FileCheck} tone="info" loading={summary.isPending} footer="Últimas 24h" />
        <KpiCard
          title="Fraudes Bloqueadas"
          value={String(s?.fraudsBlocked ?? "")}
          icon={ShieldAlert}
          tone="danger"
          loading={summary.isPending}
          footer={s && <ToneBadge tone="danger">{s.fraudsBlocked} tentativas identificadas</ToneBadge>}
        />
        <KpiCard title="Suspeitos" value={String(s?.suspiciousReceipts ?? "")} icon={ShieldQuestion} tone="warning" loading={summary.isPending} footer="Em análise / revisão manual" />
        <KpiCard title="Pendentes de Extrato" value={String(s?.pendingStatement ?? "")} icon={Clock} tone="warning" loading={summary.isPending} footer="Aguardando conciliação" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <Panel>
            <PanelHeader
              title="Últimos Pagamentos Recebidos (WhatsApp)"
              actions={
                <Button asChild variant="outline" size="sm">
                  <Link to="/app/receipts">Ver todos</Link>
                </Button>
              }
            />
            {receipts.isPending ? (
              <TableSkeleton rows={5} />
            ) : receipts.isError ? (
              <ErrorState onRetry={() => void receipts.refetch()} />
            ) : (
              <div className="overflow-x-auto">
                <Table className="min-w-[720px]">
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableHead className="pl-5">Cliente</TableHead>
                      <TableHead>Canal / Banco</TableHead>
                      <TableHead className="text-right">Valor (Kz)</TableHead>
                      <TableHead>Nº Operação</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead className="pr-5 text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {latest.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="pl-5 font-medium">{r.customerName}</TableCell>
                        <TableCell className="text-muted-foreground">{r.channel}</TableCell>
                        <TableCell className="tnum text-right font-medium">{r.amount > 0 ? formatKz(r.amount) : "Por extrair"}</TableCell>
                        <TableCell className="tnum text-muted-foreground">{r.reference}</TableCell>
                        <TableCell>
                          <ReceiptStatusBadge status={r.status} />
                        </TableCell>
                        <TableCell className="pr-5">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button variant="outline" size="sm" className="h-8" onClick={() => setOpenId(r.id)}>
                              Ver Talão
                            </Button>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="outline" size="icon" className="size-8" aria-label={`Mais ações para ${r.customerName}`}>
                                  <MoreHorizontal className="size-4" aria-hidden />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={() => setOpenId(r.id)}>Abrir Raio-X de Fraude</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setStatus.mutate({ id: r.id, status: "suspeito" })}>
                                  Marcar como suspeito
                                </DropdownMenuItem>
                                <DropdownMenuItem asChild>
                                  <Link to="/app/reconciliation" search={{ q: r.reference }}>
                                    Ver no extrato
                                  </Link>
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Panel>

          <Panel>
            <PanelHeader title="Comprovativos recebidos nos últimos 7 dias" description="Movimentos registados na sua conta, em Kz." />
            <div className="h-64 p-5">
              {weekly.isPending ? (
                <Skeleton className="size-full" />
              ) : (weekly.data ?? []).length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <FileText className="size-8 text-muted-foreground" aria-hidden />
                  <p className="mt-3 text-sm font-medium">Sem comprovativos nos últimos 7 dias</p>
                  <p className="mt-1 text-xs text-muted-foreground">O gráfico será preenchido quando existirem registos reais.</p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weekly.data ?? []} barGap={4}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="dia" tickLine={false} axisLine={false} fontSize={12} stroke="var(--muted-foreground)" />
                    <YAxis tickLine={false} axisLine={false} fontSize={12} width={48} stroke="var(--muted-foreground)" tickFormatter={(v: number) => formatKzCompact(v)} />
                    <Tooltip
                      cursor={{ fill: "var(--muted)" }}
                      formatter={(value: number, name: string) => [formatKz(value), name === "confirmado" ? "Confirmado" : "Pendente"]}
                      contentStyle={{ borderRadius: 10, border: "1px solid var(--border)", fontSize: 12 }}
                    />
                    <Bar dataKey="confirmado" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                    <Bar dataKey="pendente" fill="var(--chart-4)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </Panel>
        </div>

        <Panel className="self-start">
          <PanelHeader title="Atividade em Tempo Real" />
          {activity.isPending ? (
            <TableSkeleton rows={5} />
          ) : (activity.data ?? []).length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted-foreground">Ainda não existem eventos registados para esta empresa.</p>
          ) : (
            <ol className="divide-y px-5">
              {(activity.data ?? []).map((item) => {
                const a = ACTIVITY[item.kind];
                return (
                  <li key={item.id} className="flex items-start gap-3 py-3">
                    <span className={cn("mt-0.5 grid size-7 shrink-0 place-items-center rounded-full", TONE_ICON_CLASS[a.tone])}>
                      <a.icon className="size-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground">{item.title}</p>
                      <p className="truncate text-xs text-muted-foreground">{item.detail}</p>
                    </div>
                    <span className="tnum shrink-0 text-xs text-muted-foreground">{formatTime(item.at)}</span>
                  </li>
                );
              })}
            </ol>
          )}
          <div className="border-t p-5">
            <StatementUpload compact />
          </div>
        </Panel>
      </div>

      <ReceiptDrawer receipt={open} onClose={() => setOpenId(null)} />
    </>
  );
}
