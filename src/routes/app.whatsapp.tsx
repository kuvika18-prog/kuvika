import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { MessageCircle, QrCode, Smartphone, ShieldCheck, RefreshCw, Copy } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel, PanelHeader } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAppStore } from "@/state/app-store";
import { useCurrentCompany } from "@/hooks/use-session";
import { supabase } from "@/lib/supabase";
import { whatsappService } from "@/services";
import type { TemplateKey } from "@/types";

export const Route = createFileRoute("/app/whatsapp")({
  head: () => ({ meta: [{ title: "Conexão WhatsApp — Kuvika" }] }),
  component: WhatsAppPage,
});

const labels: Record<TemplateKey, string> = {
  rececao: "Receção do comprovativo",
  confirmacao: "Pagamento confirmado",
  pendente: "Pagamento pendente",
  suspeito: "Comprovativo suspeito",
};

type EngineStatus = {
  empresaId: string;
  status: "conectado" | "desconectado" | "aguardando_qr" | "conectando" | "erro";
  phoneNumber: string | null;
  qrCodeDataUrl: string | null;
  pairingCode: string | null;
  lastActivityAt: string | null;
  lastError: string | null;
};

const API_BASE_URL = ((import.meta.env["VITE_API_BASE_URL"] as string | undefined) ?? "https://kuvika-baiyler-whapp-production.up.railway.app").replace(/\/$/, "");

async function engineRequest(companyId: string, path: string, init: RequestInit = {}) {
  if (!API_BASE_URL) throw new Error("VITE_API_BASE_URL não está configurada na Netlify.");
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error("A sessão de autenticação expirou. Entre novamente.");
  const response = await fetch(`${API_BASE_URL}/api/whatsapp/${encodeURIComponent(companyId)}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
      ...init.headers,
    },
  });
  const body = await response.json().catch(() => ({})) as EngineStatus & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `Falha no motor WhatsApp (HTTP ${response.status}).`);
  return body;
}

function WhatsAppPage() {
  const company = useCurrentCompany();
  const connection = useAppStore((s) => s.whatsapp);
  const savedTemplates = useAppStore((s) => s.templates);
  const [templates, setTemplates] = useState(savedTemplates);
  const [saving, setSaving] = useState(false);
  const [phone, setPhone] = useState("");
  const [requesting, setRequesting] = useState(false);

  const session = useQuery({
    queryKey: ["whatsapp-engine-session", company?.id],
    enabled: Boolean(company?.id && API_BASE_URL),
    queryFn: () => engineRequest(company!.id, "/status") as Promise<EngineStatus>,
    // Consultar uma vez ao abrir a página; continuar a consultar apenas enquanto
    // o emparelhamento iniciado pelo utilizador estiver pendente.
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === "aguardando_qr" || status === "conectando" ? 1800 : false;
    },
    retry: 1,
  });

  const requestConnection = async (method: "qr" | "pairing_code") => {
    if (!company?.id) { toast.error("Não foi encontrada uma empresa associada à conta."); return; }
    if (method === "pairing_code" && phone.replace(/\D/g, "").length < 9) {
      toast.error("Indique o número completo com indicativo internacional, por exemplo +244."); return;
    }
    setRequesting(true);
    try {
      const result = await engineRequest(company.id, "/connect", {
        method: "POST",
        body: JSON.stringify({ method, ...(method === "pairing_code" ? { phoneNumber: phone } : {}) }),
      }) as EngineStatus;
      await session.refetch();
      if (method === "pairing_code" && result.pairingCode) {
        toast.success("Código de emparelhamento gerado.");
      } else if (method === "qr") {
        toast.success("A preparar o QR Code…");
      } else {
        toast.info("A preparar o código de emparelhamento…");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível iniciar a ligação.");
    } finally {
      setRequesting(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      for (const key of Object.keys(labels) as TemplateKey[]) await whatsappService.saveTemplate(key, templates[key]);
      toast.success("Mensagens guardadas no Supabase.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível guardar as mensagens.");
    } finally { setSaving(false); }
  };

  const current = session.data;
  const qrSrc = current?.qrCodeDataUrl ?? null;
  const pairingCode = current?.pairingCode ?? null;
  const statusLabel = current?.status === "conectado" ? "Conectado"
    : current?.status === "aguardando_qr" ? "A aguardar emparelhamento"
    : current?.status === "conectando" ? "A iniciar"
    : current?.status === "erro" ? "Erro" : "Desconectado";

  const copyPairingCode = async () => {
    if (!pairingCode) return;
    try { await navigator.clipboard.writeText(pairingCode.replace(/-/g, "")); toast.success("Código copiado."); }
    catch { toast.error("Não foi possível copiar o código."); }
  };

  const disconnect = async () => {
    if (!company?.id) return;
    setRequesting(true);
    try {
      await engineRequest(company.id, "/disconnect", { method: "POST", body: JSON.stringify({ clearCredentials: false }) });
      await session.refetch();
      toast.success("WhatsApp desconectado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao desconectar.");
    } finally { setRequesting(false); }
  };

  return <>
    <PageHeader title="Conexão WhatsApp" subtitle="Ligue o número oficial da empresa através de QR Code ou código de emparelhamento." />
    <Panel>
      <PanelHeader title="Estado da sessão" description="O Kuvika comunica diretamente com o motor Baileys e apresenta os dados reais de emparelhamento." actions={<Button size="sm" variant="outline" onClick={() => void session.refetch()}><RefreshCw className="mr-2 size-4"/>Atualizar estado</Button>} />
      <div className="grid gap-5 p-5 lg:grid-cols-2">
        <div className="rounded-xl border bg-muted/20 p-5">
          <div className="flex items-center justify-between"><div className="flex items-center gap-2"><MessageCircle className="size-5"/><span className="font-semibold">WhatsApp da empresa</span></div><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${current?.status === "conectado" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>{session.isLoading ? "A consultar" : session.isError ? "Motor indisponível" : statusLabel}</span></div>
          <p className="mt-5 text-2xl font-semibold tabular-nums">{current?.phoneNumber || connection.phoneNumber || "Número ainda não ligado"}</p>
          <p className="mt-2 text-sm text-muted-foreground">Última atividade: {current?.lastActivityAt ? new Date(current.lastActivityAt).toLocaleString("pt-AO") : "Sem registo"}</p>
          {session.isError && <p className="mt-3 text-sm text-destructive">{session.error instanceof Error ? session.error.message : "Falha de comunicação com o motor."}</p>}
          <Button className="mt-5 w-full" variant="outline" disabled={!company?.id || requesting || (current?.status === "desconectado" && !session.isLoading && !session.isError)} onClick={() => void disconnect()}>Desconectar WhatsApp</Button>
        </div>
        <div className="rounded-xl border p-5">
          <h3 className="font-semibold">Escolha o método de conexão</h3>
          <p className="mt-1 text-sm text-muted-foreground">Emparelhe através do QR Code ou do código de oito dígitos fornecido pelo WhatsApp.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Button disabled={requesting || !company?.id || current?.status === "conectado"} onClick={() => void requestConnection("qr")}><QrCode className="mr-2 size-4"/>Gerar QR Code</Button>
            <Button variant="outline" disabled={requesting || !company?.id || current?.status === "conectado"} onClick={() => void requestConnection("pairing_code")}><Smartphone className="mr-2 size-4"/>Gerar código</Button>
          </div>
          <div className="mt-4 space-y-2"><Label htmlFor="pairing-phone">Número WhatsApp (para código)</Label><Input id="pairing-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+244 923 000 000"/></div>
          <div className="mt-5 flex min-h-48 flex-col items-center justify-center rounded-xl border border-dashed bg-slate-50 p-4 text-center">
            {qrSrc ? <><img src={qrSrc} alt="QR Code de emparelhamento WhatsApp" className="size-48 object-contain"/><p className="mt-2 text-xs text-muted-foreground">WhatsApp → Dispositivos associados → Associar dispositivo.</p></>
              : pairingCode ? <><p className="text-xs text-muted-foreground">Código de emparelhamento</p><p className="mt-2 text-3xl font-bold tracking-[0.3em]">{pairingCode}</p><Button className="mt-3" size="sm" variant="outline" onClick={() => void copyPairingCode()}><Copy className="mr-2 size-4"/>Copiar código</Button><p className="mt-2 text-xs text-muted-foreground">No WhatsApp, escolha associar através de número de telefone.</p></>
              : <><QrCode className="size-9 text-slate-400"/><p className="mt-2 text-sm font-medium">{requesting ? "A solicitar ao motor…" : "O QR Code ou código aparecerá aqui"}</p><p className="mt-1 max-w-xs text-xs text-muted-foreground">Depois de solicitar, esta área atualiza automaticamente com a resposta real do Baileys.</p></>}
          </div>
          {current?.lastError && <p className="mt-2 text-sm text-destructive">{current.lastError}</p>}
          <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4 text-emerald-600"/>A sessão e as credenciais ficam protegidas no backend.</div>
        </div>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="Mensagens automáticas" description="As alterações são guardadas nas configurações da empresa no Supabase." />
      <div className="space-y-5 p-5">{(Object.keys(labels) as TemplateKey[]).map((key) => <div key={key} className="space-y-2"><Label htmlFor={key}>{labels[key]}</Label><Textarea id={key} rows={3} value={templates[key]} onChange={(e) => setTemplates((old) => ({ ...old, [key]: e.target.value }))}/></div>)}<Button onClick={() => void save()} disabled={saving}>{saving ? "A guardar…" : "Guardar mensagens"}</Button></div>
    </Panel>
  </>;
}
