import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  Bell,
  ChevronsUpDown,
  LogOut,
  LifeBuoy,
  User as UserIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/shared/brand-logo";
import { ToneBadge, type Tone } from "@/components/shared/status-badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useCurrentCompany, useCurrentUser } from "@/hooks/use-session";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { accountantService, authService } from "@/services";
import { appStore, useAppStore } from "@/state/app-store";
import type { User, UserRole, WhatsAppStatus } from "@/types";
import { initials } from "@/utils/format";
import { ACCOUNTANT_NAV, BUSINESS_NAV } from "./nav-config";

type PortalRole = Exclude<UserRole, "super_admin">;

const HOME: Record<PortalRole, "/app/dashboard" | "/accountant"> = {
  empresa: "/app/dashboard",
  contabilista: "/accountant",
};

const WHATSAPP_PILL: Record<WhatsAppStatus, { label: string; tone: Tone }> = {
  conectado: { label: "WhatsApp Online", tone: "success" },
  aguardando_qr: { label: "A aguardar QR Code", tone: "warning" },
  desconectado: { label: "WhatsApp Offline", tone: "neutral" },
  erro: { label: "Erro de conexão", tone: "danger" },
};

function PortalSkeleton() {
  return (
    <div className="flex min-h-screen bg-background" aria-busy="true" aria-label="A carregar">
      <div className="hidden w-64 bg-sidebar md:block" />
      <div className="flex-1 space-y-6 p-8">
        <Skeleton className="h-8 w-64" />
        <div className="grid gap-4 md:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    </div>
  );
}

/** Proteção de rotas com sessão Supabase Auth. */
export function AppShell({ portal }: { portal: PortalRole }) {
  const hydrated = useAppStore((s) => s.hydrated);
  const session = useAppStore((s) => s.session);
  const user = useCurrentUser();
  const company = useCurrentCompany();
  const navigate = useNavigate();

  useEffect(() => {
    if (!hydrated) return;
    if (!session || !user) {
      void navigate({ to: "/login", replace: true });
    } else if (session.activeRole !== portal) {
      void navigate({ to: session.activeRole === "super_admin" ? "/admin" : HOME[session.activeRole], replace: true });
    }
  }, [hydrated, session, user, portal, navigate]);

  if (!hydrated || !session || !user || session.activeRole !== portal) return <PortalSkeleton />;

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-background">
        <PortalSidebar portal={portal} user={user} />
        <SidebarInset className="min-w-0 bg-background">
          <Topbar portal={portal} user={user} companyId={company?.id ?? null} />
          <NotificationBanner />
          {portal === "empresa" && <BalcaoBar />}
          <main className="mx-auto w-full max-w-[1400px] flex-1 space-y-6 px-4 py-6 md:px-8">
            <Outlet />
          </main>
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}

function useLogout() {
  const navigate = useNavigate();
  return async () => {
    await authService.logout();
    toast.success("Sessão terminada");
    void navigate({ to: "/login" });
  };
}

function PortalSidebar({ portal, user }: { portal: PortalRole; user: User }) {
  const { state, isMobile, setOpenMobile } = useSidebar();
  const collapsed = state === "collapsed" && !isMobile;
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [accountantSection, setAccountantSection] = useState("fiscal");
  useEffect(() => {
    if (portal !== "contabilista") return;
    const onSection = (event: Event) => setAccountantSection((event as CustomEvent<string>).detail);
    window.addEventListener("kuvika:accountant-tab", onSection);
    return () => window.removeEventListener("kuvika:accountant-tab", onSection);
  }, [portal]);
  const company = useCurrentCompany();
  const logout = useLogout();
  const items = portal === "empresa" ? BUSINESS_NAV : ACCOUNTANT_NAV;
  const accountant = accountantService.getProfile(user);
  const name = portal === "empresa" ? company?.tradeName ?? "Empresa" : accountant.professionalName;
  const detail = portal === "empresa" ? company?.province ?? "Angola" : accountant.office || "Contabilista";

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-16 justify-center border-b border-sidebar-border px-4">
        <Link to={HOME[portal]} aria-label="Kuvika — início">
          <BrandLogo variant="light" showWordmark={!collapsed} size="sm" />
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup className="py-4">
          {!collapsed && (
            <p className="px-2 pb-2 text-xs font-medium uppercase tracking-wider text-sidebar-foreground/50">
              {portal === "empresa" ? "Empresa" : "Portal do Contabilista"}
            </p>
          )}
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              {items.map((item) => {
                const section = "section" in item ? item.section : undefined;
                const active = portal === "contabilista" ? accountantSection === section : pathname.startsWith(item.to);
                return (
                  <SidebarMenuItem key={section ?? item.to}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      tooltip={item.label}
                      className="h-10 text-sidebar-foreground data-[active=true]:font-medium"
                    >
                      <Link to={item.to} onClick={() => { if (portal === "contabilista" && section) window.dispatchEvent(new CustomEvent("kuvika:accountant-tab", { detail: section })); setOpenMobile(false); }}>
                        <item.icon className={cn(active && "text-sidebar-primary")} aria-hidden />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border p-3">
        <div className="flex items-center gap-2.5">
          <Avatar className="size-9 shrink-0">
            <AvatarFallback className="bg-sidebar-accent text-xs font-semibold text-sidebar-accent-foreground">
              {initials(name)}
            </AvatarFallback>
          </Avatar>
          {!collapsed && (
            <>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-sidebar-accent-foreground">{name}</p>
                <p className="truncate text-xs text-sidebar-foreground/70">{detail}</p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 shrink-0 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                onClick={() => void logout()}
                aria-label="Terminar sessão"
              >
                <LogOut className="size-4" aria-hidden />
              </Button>
            </>
          )}
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}

function Topbar({ portal, user, companyId }: { portal: PortalRole; user: User; companyId: string | null }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [accountantSection, setAccountantSection] = useState("fiscal");
  useEffect(() => {
    if (portal !== "contabilista") return;
    const onSection = (event: Event) => setAccountantSection((event as CustomEvent<string>).detail);
    window.addEventListener("kuvika:accountant-tab", onSection);
    return () => window.removeEventListener("kuvika:accountant-tab", onSection);
  }, [portal]);
  const items = portal === "empresa" ? BUSINESS_NAV : ACCOUNTANT_NAV;
  const current = portal === "contabilista"
    ? ACCOUNTANT_NAV.find((item) => item.section === accountantSection)
    : items.find((item) => pathname.startsWith(item.to));

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-card px-4 md:px-8">
      <SidebarTrigger className="-ml-1 shrink-0" aria-label="Mostrar ou ocultar o menu" />
      <BrandLogo size="sm" className="shrink-0 md:hidden" />
      <nav aria-label="Localização" className="min-w-0 flex-1 text-sm">
        <ol className="flex items-center gap-2">
          <li className="hidden text-muted-foreground sm:block">Kuvika</li>
          <li className="hidden text-muted-foreground sm:block" aria-hidden>
            /
          </li>
          <li className="hidden truncate font-medium text-foreground min-[480px]:block">{current?.crumb ?? "Kuvika"}</li>
        </ol>
      </nav>
      <div className="flex shrink-0 items-center gap-2 md:gap-3">
        {portal === "empresa" && <BusinessActions />}
        <SupportButton portal={portal} user={user} companyId={companyId} />
        <NotificationsButton />
        <UserMenu portal={portal} user={user} />
      </div>
    </header>
  );
}

function BusinessActions() {
  const status = useAppStore((s) => s.whatsapp.status);
  const pill = WHATSAPP_PILL[status];
  return (
    <>
      <Link to="/app/whatsapp" className="hidden sm:block" aria-label={`Estado: ${pill.label}`}>
        <ToneBadge tone={pill.tone} className="py-1">
          <span className="size-1.5 rounded-full bg-current" aria-hidden />
          {pill.label}
        </ToneBadge>
      </Link>
      <div className="flex items-center gap-2">
        <Switch
          id="balcao-mode"
          checked={false}
          disabled
          aria-label="Modo Balcão indisponível até à integração do motor WhatsApp"
        />
        <Label htmlFor="balcao-mode" className="cursor-pointer text-sm font-medium">
          <span className="hidden lg:inline">Modo Balcão (Som)</span>
          <span className="lg:hidden">Balcão</span>
        </Label>
      </div>
    </>
  );
}

function BalcaoBar() {
  const balcao = useAppStore((s) => s.balcaoMode);
  if (!balcao) return null;
  return (
    <div className="flex items-center gap-2 border-b bg-muted px-4 py-2 text-sm text-muted-foreground md:px-8">
      O Modo Balcão ficará disponível quando o motor WhatsApp estiver integrado.
    </div>
  );
}

type PortalNotification = {
  id: string;
  title: string;
  message: string;
  notification_type: string;
  created_at: string;
  action_label?: string | null;
  action_url?: string | null;
  receipt_id?: string | null;
  source: "system" | "receipt";
};
function usePortalNotifications() {
  const [items, setItems] = useState<PortalNotification[]>([]);
  const [readIds, setReadIds] = useState<string[]>([]);
  const load = async () => {
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) return;

      const [{ data: systemItems, error: systemError }, { data: reads, error: readsError }, { data: receiptItems, error: receiptError }] = await Promise.all([
        supabase.from("system_notifications")
          .select("id,title,message,notification_type,created_at,action_label,action_url")
          .order("created_at", { ascending: false }).limit(30),
        supabase.from("notification_reads")
          .select("notification_id").eq("user_id", auth.user.id),
        supabase.from("device_notifications")
          .select("id,title,message,type,created_at,read_at,receipt_id")
          .eq("user_id", auth.user.id)
          .order("created_at", { ascending: false }).limit(30),
      ]);
      if (systemError) throw systemError;
      if (readsError) throw readsError;
      if (receiptError) throw receiptError;

      const system = (systemItems ?? []).map((item: any) => ({
        ...item,
        source: "system" as const,
        receipt_id: null,
      }));
      const receipts = (receiptItems ?? []).map((item: any) => ({
        id: item.id,
        title: item.title,
        message: item.message,
        notification_type: item.type,
        created_at: item.created_at,
        action_label: "Ver comprovativo",
        action_url: item.receipt_id ? `/app/receipts?receipt=${item.receipt_id}` : null,
        receipt_id: item.receipt_id,
        source: "receipt" as const,
      }));

      setItems([...system, ...receipts]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 40));
      setReadIds([
        ...(reads ?? []).map((row: any) => row.notification_id),
        ...(receiptItems ?? []).filter((row: any) => row.read_at).map((row: any) => row.id),
      ]);
    } catch (err) {
      console.error("[Kuvika Realtime] Falha ao carregar notificações:", err);
    }
  };

  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const initializeRealtime = async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) return;
        await load();
        if (!active) return;

        const topic = `portal-notifications-${crypto.randomUUID()}`;
        channel = supabase.channel(topic);
        channel
          .on("postgres_changes", { event: "*", schema: "public", table: "system_notifications" }, () => {
            if (active) void load();
          })
          .on("postgres_changes", {
            event: "*",
            schema: "public",
            table: "device_notifications",
            filter: `user_id=eq.${auth.user.id}`,
          }, () => {
            if (active) void load();
          })
          .subscribe((status, err) => {
            if (err || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
              console.error("[Kuvika Realtime] Estado do canal de notificações:", status, err);
            }
          });
      } catch (err) {
        console.error("[Kuvika Realtime] Não foi possível iniciar notificações em tempo real:", err);
      }
    };

    void initializeRealtime();
    return () => {
      active = false;
      if (channel) {
        void supabase.removeChannel(channel).catch((err) => {
          console.error("[Kuvika Realtime] Falha ao remover canal de notificações:", err);
        });
      }
    };
  }, []);

  const markRead = async (id: string) => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return;
    const item = items.find((entry) => entry.id === id);
    if (item?.source === "receipt") {
      const { error } = await supabase.from("device_notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", id).eq("user_id", auth.user.id);
      if (error) return;
    } else {
      const { error } = await supabase.from("notification_reads").upsert({
        notification_id: id,
        user_id: auth.user.id,
        read_at: new Date().toISOString(),
      }, { onConflict: "notification_id,user_id" });
      if (error) return;
    }
    setReadIds((current) => current.includes(id) ? current : [...current, id]);
  };

  return { items, readIds, markRead };
}
function SupportButton({ portal, user, companyId }: { portal: PortalRole; user: User; companyId: string | null }) {
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [category, setCategory] = useState("geral");
  const [busy, setBusy] = useState(false);
  const [tickets, setTickets] = useState<any[]>([]);
  const loadTickets = async () => {
    try {
      const { data, error } = await supabase.from("support_tickets").select("id,subject,status,created_at,admin_response").eq("requester_user_id", user.id).order("created_at", { ascending: false }).limit(8);
      if (error) throw error;
      setTickets(data ?? []);
    } catch (err) {
      console.error("[Kuvika Realtime] Falha ao carregar pedidos de suporte:", err);
    }
  };
  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const initializeRealtime = async () => {
      try {
        await loadTickets();
        if (!active) return;

        const topic = `support-tickets-${user.id}-${crypto.randomUUID()}`;
        channel = supabase.channel(topic);
        channel
          .on("postgres_changes", { event: "*", schema: "public", table: "support_tickets", filter: "requester_user_id=eq." + user.id }, () => {
            if (active) void loadTickets();
          })
          .subscribe((status, err) => {
            if (err || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
              console.error("[Kuvika Realtime] Estado do canal de suporte:", status, err);
            }
          });
      } catch (err) {
        console.error("[Kuvika Realtime] Não foi possível iniciar atualizações do suporte:", err);
      }
    };

    void initializeRealtime();
    return () => {
      active = false;
      if (channel) {
        void supabase.removeChannel(channel).catch((err) => {
          console.error("[Kuvika Realtime] Falha ao remover canal de suporte:", err);
        });
      }
    };
  }, [user.id]);
  const submit = async () => {
    if (subject.trim().length < 4 || message.trim().length < 10) {
      toast.error("Indique um assunto e descreva o pedido com pelo menos 10 caracteres.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.from("support_tickets").insert({
      requester_user_id: user.id,
      company_id: portal === "empresa" ? companyId : null,
      requester_role: portal,
      subject: subject.trim(),
      message: message.trim(),
      category,
      priority: "normal",
    });
    setBusy(false);
    if (error) return toast.error("Não foi possível enviar o pedido: " + error.message);
    setSubject(""); setMessage("");
    toast.success("Pedido de suporte enviado.");
    await loadTickets();
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="icon" className="size-9" aria-label="Abrir suporte"><LifeBuoy className="size-4" aria-hidden /></Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,390px)] p-4">
        <div><p className="font-semibold">Central de suporte</p><p className="mt-1 text-xs text-muted-foreground">Envie uma reclamação, dúvida ou pedido de ajuda à equipa Kuvika.</p></div>
        <div className="mt-3 space-y-2">
          <input value={subject} onChange={(e)=>setSubject(e.target.value)} maxLength={180} placeholder="Assunto do pedido" className="h-10 w-full rounded-md border bg-background px-3 text-sm"/>
          <select value={category} onChange={(e)=>setCategory(e.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="geral">Ajuda geral</option><option value="conta">Conta e acesso</option><option value="faturacao">Planos e pagamentos</option><option value="comprovativos">Comprovativos</option><option value="whatsapp">WhatsApp / Kuvika Alerta</option><option value="reclamacao">Reclamação</option></select>
          <textarea value={message} onChange={(e)=>setMessage(e.target.value)} maxLength={10000} rows={4} placeholder="Descreva o que aconteceu e como podemos ajudar…" className="w-full resize-y rounded-md border bg-background px-3 py-2 text-sm"/>
          <Button className="w-full" disabled={busy} onClick={()=>void submit()}>{busy?"A enviar…":"Enviar pedido de suporte"}</Button>
        </div>
        <div className="mt-4 border-t pt-3"><p className="text-xs font-semibold text-muted-foreground">Os teus pedidos recentes</p><div className="mt-2 max-h-40 space-y-2 overflow-y-auto">{tickets.map((ticket)=><div key={ticket.id} className="rounded-md border p-2"><div className="flex items-center justify-between gap-2"><p className="truncate text-xs font-medium">{ticket.subject}</p><span className="shrink-0 text-[10px] text-muted-foreground">{ticket.status}</span></div>{ticket.admin_response&&<p className="mt-1 text-xs text-emerald-700">Resposta: {ticket.admin_response}</p>}</div>)}{!tickets.length&&<p className="text-xs text-muted-foreground">Ainda não enviaste pedidos.</p>}</div></div>
      </PopoverContent>
    </Popover>
  );
}

function NotificationsButton() {
  const { items, readIds, markRead } = usePortalNotifications();
  const navigate = useNavigate();
  const unread = items.filter((item) => !readIds.includes(item.id));

  const openNotification = async (item: PortalNotification) => {
    await markRead(item.id);
    if (item.receipt_id) {
      void navigate({ to: "/app/receipts", search: { receipt: item.receipt_id } });
      return;
    }
    if (item.action_url) window.location.assign(item.action_url);
  };

  const notificationDot = (type: string) => {
    if (type === "approved") return "bg-emerald-600";
    if (type === "duplicate") return "bg-amber-500";
    if (type === "rejected") return "bg-red-600";
    return "bg-slate-400";
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="icon" className="relative size-9" aria-label={`Notificações, ${unread.length} por ler`}>
          <Bell className="size-4" aria-hidden />
          {unread.length > 0 && <span className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-emerald-600 text-[10px] text-white">{Math.min(unread.length, 9)}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-4">
        <div className="flex items-center justify-between"><p className="text-sm font-semibold">Notificações</p><span className="text-xs text-muted-foreground">{unread.length} por ler</span></div>
        <div className="mt-3 max-h-80 space-y-2 overflow-y-auto">
          {items.map((item) => <button key={item.id} onClick={() => void openNotification(item)} className="w-full rounded-lg border p-3 text-left hover:bg-muted/50">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">{item.title}</span>
              {!readIds.includes(item.id) && <span className={`size-2 shrink-0 rounded-full ${notificationDot(item.notification_type)}`} />}
            </div>
            <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{item.message}</p>
            {item.receipt_id && <p className="mt-2 text-xs font-medium text-primary">Abrir comprovativo</p>}
            <p className="mt-2 text-[10px] text-muted-foreground">{new Date(item.created_at).toLocaleString("pt-AO")}</p>
          </button>)}
          {!items.length && <p className="py-4 text-sm text-muted-foreground">Ainda não existem notificações.</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
function NotificationBanner() {
  const { items, readIds, markRead } = usePortalNotifications();
  const urgent = items.find((item) => ["urgent", "warning"].includes(item.notification_type) && !readIds.includes(item.id));
  if (!urgent) return null;
  return <div className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-950 md:mx-8">
    <div><p className="text-sm font-semibold">{urgent.title}</p><p className="text-sm">{urgent.message}</p></div>
    <Button size="sm" variant="outline" onClick={() => void markRead(urgent.id)}>Confirmar leitura</Button>
  </div>;
}

function UserMenu({ portal, user }: { portal: PortalRole; user: User }) {
  const navigate = useNavigate();
  const logout = useLogout();
  const other: PortalRole = portal === "empresa" ? "contabilista" : "empresa";
  const canSwitch = user.roles.includes(other);

  const trigger: ReactNode = (
    <Button variant="outline" className="h-9 gap-2 px-2" aria-label="Menu do utilizador">
      <span className="grid size-6 place-items-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
        {initials(user.fullName)}
      </span>
      <span className="hidden max-w-32 truncate text-sm md:inline">{user.fullName}</span>
      <ChevronsUpDown className="size-3.5 text-muted-foreground" aria-hidden />
    </Button>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>
          <p className="text-sm font-medium">{user.fullName}</p>
          <p className="text-xs font-normal text-muted-foreground">{user.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {portal === "empresa" && (
          <DropdownMenuItem onSelect={() => void navigate({ to: "/app/settings" })}>
            <UserIcon className="size-4" aria-hidden />
            Dados da empresa
          </DropdownMenuItem>
        )}
        {canSwitch && (
          <DropdownMenuItem
            onSelect={() => {
              authService.switchRole(other);
              void navigate({ to: HOME[other] });
            }}
          >
            <ArrowLeftRight className="size-4" aria-hidden />
            {other === "contabilista" ? "Mudar para Portal do Contabilista" : "Mudar para Painel da Empresa"}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void logout()}>
          <LogOut className="size-4" aria-hidden />
          Terminar sessão
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
