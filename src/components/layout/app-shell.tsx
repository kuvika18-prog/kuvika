import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  Bell,
  ChevronsUpDown,
  LogOut,
  Radio,
  RotateCcw,
  User as UserIcon,
} from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/shared/brand-logo";
import { ToneBadge, TONE_ICON_CLASS, type Tone } from "@/components/shared/status-badge";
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
import { NOTIFICATIONS } from "@/data/mock/dashboard";
import { useBalcaoSimulation } from "@/hooks/use-balcao";
import { useCurrentCompany, useCurrentUser } from "@/hooks/use-session";
import { cn } from "@/lib/utils";
import { accountantService, authService } from "@/services";
import { appStore, useAppStore } from "@/state/app-store";
import type { User, UserRole, WhatsAppStatus } from "@/types";
import { initials } from "@/utils/format";
import { ACCOUNTANT_NAV, BUSINESS_NAV } from "./nav-config";

const HOME: Record<UserRole, "/app/dashboard" | "/accountant/companies"> = {
  empresa: "/app/dashboard",
  contabilista: "/accountant/companies",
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

/** Proteção de rotas com sessão simulada. */
export function AppShell({ portal }: { portal: UserRole }) {
  const hydrated = useAppStore((s) => s.hydrated);
  const session = useAppStore((s) => s.session);
  const user = useCurrentUser();
  const navigate = useNavigate();

  useEffect(() => {
    if (!hydrated) return;
    if (!session || !user) {
      void navigate({ to: "/login", replace: true });
    } else if (session.activeRole !== portal) {
      void navigate({ to: HOME[session.activeRole], replace: true });
    }
  }, [hydrated, session, user, portal, navigate]);

  if (!hydrated || !session || !user || session.activeRole !== portal) return <PortalSkeleton />;

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-background">
        <PortalSidebar portal={portal} user={user} />
        <SidebarInset className="min-w-0 bg-background">
          <Topbar portal={portal} user={user} />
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

function PortalSidebar({ portal, user }: { portal: UserRole; user: User }) {
  const { state, isMobile, setOpenMobile } = useSidebar();
  const collapsed = state === "collapsed" && !isMobile;
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const company = useCurrentCompany();
  const logout = useLogout();
  const items = portal === "empresa" ? BUSINESS_NAV : ACCOUNTANT_NAV;
  const accountant = accountantService.getProfile(user);
  const name = portal === "empresa" ? company.tradeName : accountant.professionalName;
  const detail = portal === "empresa" ? company.province : accountant.office || "Contabilista";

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
                const active = pathname.startsWith(item.to);
                return (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      tooltip={item.label}
                      className="h-10 text-sidebar-foreground data-[active=true]:font-medium"
                    >
                      <Link to={item.to} onClick={() => setOpenMobile(false)}>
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

function Topbar({ portal, user }: { portal: UserRole; user: User }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const items = portal === "empresa" ? BUSINESS_NAV : ACCOUNTANT_NAV;
  const current = items.find((i) => pathname.startsWith(i.to));

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-card px-4 md:px-8">
      <SidebarTrigger className="-ml-1 shrink-0" aria-label="Mostrar ou ocultar o menu" />
      <nav aria-label="Localização" className="min-w-0 flex-1 text-sm">
        <ol className="flex items-center gap-2">
          <li className="hidden text-muted-foreground sm:block">Kuvika</li>
          <li className="hidden text-muted-foreground sm:block" aria-hidden>
            /
          </li>
          <li className="truncate font-medium text-foreground">{current?.crumb ?? "Kuvika"}</li>
        </ol>
      </nav>
      <div className="flex shrink-0 items-center gap-2 md:gap-3">
        {portal === "empresa" && <BusinessActions />}
        <NotificationsButton />
        <UserMenu portal={portal} user={user} />
      </div>
    </header>
  );
}

function BusinessActions() {
  const status = useAppStore((s) => s.whatsapp.status);
  const balcao = useAppStore((s) => s.balcaoMode);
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
          checked={balcao}
          onCheckedChange={(checked) => {
            appStore.setState({ balcaoMode: checked, balcaoEvents: [] });
            toast(checked ? "Modo Balcão ativado" : "Modo Balcão desativado", {
              description: checked ? "A simular a chegada de novos comprovativos." : undefined,
            });
          }}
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
  useBalcaoSimulation();
  if (!balcao) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-success/20 bg-success-soft px-4 py-2 text-sm text-success-strong md:px-8">
      <p className="flex items-center gap-2 font-medium">
        <Radio className="size-4" aria-hidden />
        Modo Balcão ativo — eventos de pagamento simulados
      </p>
      <Link to="/app/dashboard" className="font-medium underline underline-offset-4">
        Ver painel operacional
      </Link>
    </div>
  );
}

const NOTIFICATION_TONE: Record<(typeof NOTIFICATIONS)[number]["tone"], Tone> = {
  fraude: "danger",
  aviso: "warning",
  sucesso: "success",
};

function NotificationsButton() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="icon" className="relative size-9" aria-label="Notificações">
          <Bell className="size-4" aria-hidden />
          <span className="absolute right-2 top-2 size-1.5 rounded-full bg-danger" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <p className="border-b px-4 py-3 text-sm font-semibold">Notificações</p>
        <ul className="divide-y">
          {NOTIFICATIONS.map((n) => (
            <li key={n.id} className="flex items-start gap-3 px-4 py-3">
              <span
                className={cn(
                  "mt-0.5 grid size-7 shrink-0 place-items-center rounded-full",
                  TONE_ICON_CLASS[NOTIFICATION_TONE[n.tone]],
                )}
              >
                <Bell className="size-3.5" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{n.title}</p>
                <p className="text-xs text-muted-foreground">{n.detail}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">Notificações de demonstração.</p>
      </PopoverContent>
    </Popover>
  );
}

function UserMenu({ portal, user }: { portal: UserRole; user: User }) {
  const navigate = useNavigate();
  const logout = useLogout();
  const other: UserRole = portal === "empresa" ? "contabilista" : "empresa";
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
        <DropdownMenuItem
          onSelect={() => {
            appStore.resetDemo();
            toast.success("Dados de demonstração repostos");
          }}
        >
          <RotateCcw className="size-4" aria-hidden />
          Repor dados de demonstração
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void logout()}>
          <LogOut className="size-4" aria-hidden />
          Terminar sessão
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
