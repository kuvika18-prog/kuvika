import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import { Toaster } from "@/components/ui/sonner";
import { appStore } from "@/state/app-store";
import { authService } from "@/services";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A página que procura não existe ou foi movida.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

function readDiagnostic(error: unknown) {
  const value = error && typeof error === "object"
    ? error as { name?: unknown; message?: unknown; code?: unknown; status?: unknown; statusCode?: unknown; cause?: unknown; details?: unknown; hint?: unknown }
    : {};
  const clean = (input: unknown): string | undefined => {
    if (typeof input !== "string" || !input.trim()) return undefined;
    return input
      .replace(/(access_token|refresh_token|password|authorization)\s*[:=]\s*[^&\s]+/gi, "$1=[ocultado]")
      .replace(/Bearer\s+[A-Za-z0-9._~-]+/gi, "Bearer [ocultado]")
      .slice(0, 700);
  };
  const cause = value.cause && typeof value.cause === "object"
    ? (value.cause as { message?: unknown }).message
    : value.cause;
  const code = clean(value.code);
  const status = typeof value.status === "number" ? value.status
    : typeof value.statusCode === "number" ? value.statusCode : undefined;
  return {
    name: clean(value.name) ?? (error instanceof Error ? error.name : "Erro desconhecido"),
    message: clean(value.message) ?? (typeof error === "string" ? clean(error) : undefined) ?? "A aplicação não forneceu uma mensagem técnica.",
    code,
    status,
    cause: clean(cause),
    details: clean(value.details),
    hint: clean(value.hint),
  };
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error("[KUVIKA_PAGE_ERROR]", error);
  const router = useRouter();
  const diagnostic = readDiagnostic(error);
  const incidentId = `KUV-${Date.now().toString(36).toUpperCase()}`;
  const route = typeof window !== "undefined" ? window.location.pathname : "rota indisponível";

  useEffect(() => {
    reportLovableError(error, {
      boundary: "tanstack_root_error_component",
      incident_id: incidentId,
      route,
      error_name: diagnostic.name,
      error_code: diagnostic.code,
      error_status: diagnostic.status,
    });
  }, [error, incidentId, route, diagnostic.name, diagnostic.code, diagnostic.status]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-8">
      <div className="w-full max-w-xl rounded-xl border border-border bg-card p-6 text-left shadow-sm">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Não foi possível carregar esta página
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          A aplicação encontrou uma falha ao abrir esta rota. Consulte o diagnóstico abaixo
          para identificar se o problema está na autenticação, nas permissões ou no carregamento do painel.
        </p>

        <section className="mt-5 space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-4" aria-live="polite">
          <h2 className="text-sm font-semibold text-foreground">Diagnóstico técnico</h2>
          <p className="break-words text-sm text-foreground">{diagnostic.message}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <dt>Tipo</dt><dd className="break-all">{diagnostic.name}</dd>
            <dt>Rota</dt><dd className="break-all">{route}</dd>
            {diagnostic.code && <><dt>Código</dt><dd className="break-all">{diagnostic.code}</dd></>}
            {diagnostic.status !== undefined && <><dt>HTTP</dt><dd>{diagnostic.status}</dd></>}
            {diagnostic.cause && <><dt>Causa</dt><dd className="break-words">{diagnostic.cause}</dd></>}
            {diagnostic.details && <><dt>Detalhes</dt><dd className="break-words">{diagnostic.details}</dd></>}
            {diagnostic.hint && <><dt>Sugestão</dt><dd className="break-words">{diagnostic.hint}</dd></>}
            <dt>Referência</dt><dd className="font-mono">{incidentId}</dd>
          </dl>
        </section>

        <p className="mt-3 text-xs text-muted-foreground">
          Nenhuma palavra-passe ou token de sessão é apresentado. Se precisar de suporte,
          envie a referência e o diagnóstico técnico acima.
        </p>

        <div className="mt-6 flex flex-wrap gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Tentar novamente
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Voltar ao início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Kuvika — Verificação de comprovativos e conciliação bancária" },
      {
        name: "description",
        content:
          "Plataforma angolana de verificação de comprovativos de pagamento, deteção de fraude, automação no WhatsApp e conciliação bancária.",
      },
      { name: "author", content: "Kuvika" },
      { property: "og:title", content: "Kuvika — Fintech & Conciliação" },
      {
        property: "og:description",
        content: "A confiança que os seus pagamentos precisam.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-AO">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  // Preferências visuais locais; autenticação real restaurada pelo Supabase.
  useEffect(() => {
    appStore.hydrate();
    void authService.restoreSession().catch((error) => console.error("Falha ao restaurar sessão Supabase:", error));
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster position="top-right" richColors closeButton />
    </QueryClientProvider>
  );
}
