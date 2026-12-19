import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { MessageCircle, QrCode, Smartphone, ShieldCheck, RefreshCw } from "lucide-react";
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

function WhatsAppPage() {
  const company = useCurrentCompany();
  const connection = useAppStore((s) => s.whatsapp);
  const savedTemplates = useAppStore((s) => s.templates);
  const [templates, setTemplates] = useState(savedTemplates);
  const [saving, setSaving] = useState(false);
  const [phone, setPhone] = useState("");
  const [requesting, setRequesting] = useState(false);
  const session = useQuery({
    queryKey: ["whatsapp-session", company?.id],
    enabled: Boolean(company?.id),
    queryFn: async () => {
      const { data, error } = await supabase.from("whatsapp_connections")
        .select("id,status,phone_number,qr_code_data,pairing_code,pairing_code_expires_at,last_connected_at,last_activity_at,messages_received,receipts_processed")
        .eq("company_id", company!.id).maybeSingle();
      if (error) throw error;
      return data;
    },
    refetchInterval: (query) => query.state.data?.status === "aguardando_qr" ? 1500 : 5000,
  });

  const requestConnection = async (method: "qr" | "pairing_code") => {
    if (!company?.id || !session.data?.id) return toast.error("Não foi encontrada uma sessão WhatsApp para esta empresa.");
    if (method === "pairing_code" && phone.replace(/\\D/g, "").length < 9) return toast.error("Indique o número completo com indicativo do país.");
    setRequesting(true);
    try {
      const { error } = await supabase.from("whatsapp_connections").update({
        connection_method: method,
        requested_phone_number: method === "pairing_code" ? phone.replace(/\\s/g, "") : null,
        requested_action: method === "qr" ? "connect_qr" : "connect_pairing_code",
        action_requested_at: new Date().toISOString(),
      }).eq("id", session.data.id);
      if (error) throw error;
      await session.refetch();
      toast.success(method === "qr" ? "Pedido de QR Code enviado ao motor WhatsApp." : "Pedido de código de emparelhamento enviado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível solicitar a ligação.");
    } finally { setRequesting(false); }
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
  const qr = current?.qr_code_data ?? null;
  const qrSrc = qr ? (qr.startsWith("data:") ? qr : `data:image/png;base64,${qr}`) : null;
  return <>
    <PageHeader title="Conexão WhatsApp" subtitle="Ligue o número oficial da empresa através de QR Code ou código de emparelhamento." />
    <Panel>
      <PanelHeader title="Estado da sessão" description="O pedido é enviado ao worker Baileys. O QR Code e o código só aparecem quando o backend os devolver." actions={<Button size="sm" variant="outline" onClick={() => void session.refetch()}><RefreshCw className="mr-2 size-4"/>Atualizar estado</Button>} />
      <div className="grid gap-5 p-5 lg:grid-cols-2">
        <div className="rounded-xl border bg-muted/20 p-5">
          <div className="flex items-center justify-between"><div className="flex items-center gap-2"><MessageCircle className="size-5"/><span className="font-semibold">WhatsApp da empresa</span></div><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${current?.status === "conectado" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>{current?.status ?? "A carregar"}</span></div>
          <p className="mt-5 text-2xl font-semibold tabular-nums">{current?.phone_number || connection.phoneNumber || "Número ainda não ligado"}</p>
          <p className="mt-2 text-sm text-muted-foreground">Última ligação: {current?.last_connected_at ? new Date(current.last_connected_at).toLocaleString("pt-AO") : "Sem registo"}</p>
          <div className="mt-5 grid grid-cols-2 gap-3"><div className="rounded-lg bg-white p-3"><p className="text-xs text-muted-foreground">Mensagens recebidas</p><p className="mt-1 text-lg font-semibold">{current?.messages_received ?? 0}</p></div><div className="rounded-lg bg-white p-3"><p className="text-xs text-muted-foreground">Comprovativos processados</p><p className="mt-1 text-lg font-semibold">{current?.receipts_processed ?? 0}</p></div></div>
          <Button className="mt-5 w-full" variant="outline" disabled={!current?.id || requesting} onClick={async()=>{try{const {error}=await supabase.from("whatsapp_connections").update({requested_action:"disconnect",action_requested_at:new Date().toISOString()}).eq("id",current!.id);if(error)throw error;toast.success("Pedido de desconexão enviado ao worker.");}catch(e){toast.error(e instanceof Error?e.message:"Falha ao pedir desconexão.");}}}>Desconectar sessão</Button>
        </div>
        <div className="rounded-xl border p-5">
          <h3 className="font-semibold">Escolha o método de conexão</h3>
          <p className="mt-1 text-sm text-muted-foreground">Pode emparelhar a conta por QR Code ou por código de oito dígitos.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Button disabled={requesting || !current?.id || current?.status === "conectado"} onClick={()=>void requestConnection("qr")}><QrCode className="mr-2 size-4"/>Gerar QR Code</Button>
            <Button variant="outline" disabled={requesting || !current?.id || current?.status === "conectado"} onClick={()=>void requestConnection("pairing_code")}><Smartphone className="mr-2 size-4"/>Gerar código</Button>
          </div>
          <div className="mt-4 space-y-2"><Label htmlFor="pairing-phone">Número WhatsApp (para código)</Label><Input id="pairing-phone" value={phone} onChange={(e)=>setPhone(e.target.value)} placeholder="+244 923 000 000"/></div>
          <div className="mt-5 flex min-h-44 flex-col items-center justify-center rounded-xl border border-dashed bg-slate-50 p-4 text-center">
            {qrSrc ? <><img src={qrSrc} alt="QR Code de emparelhamento WhatsApp" className="size-44 object-contain"/><p className="mt-2 text-xs text-muted-foreground">Abra WhatsApp / Dispositivos associados e leia o QR Code.</p></> : current?.pairing_code ? <><p className="text-xs text-muted-foreground">Código de emparelhamento</p><p className="mt-2 text-3xl font-bold tracking-[0.3em]">{current.pairing_code}</p><p className="mt-2 text-xs text-muted-foreground">Expira: {current.pairing_code_expires_at ? new Date(current.pairing_code_expires_at).toLocaleTimeString("pt-AO") : "Conforme o WhatsApp"}</p></> : <><QrCode className="size-9 text-slate-400"/><p className="mt-2 text-sm font-medium">À espera do motor Baileys</p><p className="mt-1 max-w-xs text-xs text-muted-foreground">O código real será apresentado aqui assim que o serviço Railway responder.</p></>}
          </div>
          <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4 text-emerald-600"/>Credenciais e chaves da sessão permanecem no backend, nunca no navegador.</div>
        </div>
      </div>
    </Panel>
    <Panel>
      <PanelHeader title="Mensagens automáticas" description="As alterações são guardadas nas configurações da empresa no Supabase." />
      <div className="space-y-5 p-5">{(Object.keys(labels) as TemplateKey[]).map((key) => <div key={key} className="space-y-2"><Label htmlFor={key}>{labels[key]}</Label><Textarea id={key} rows={3} value={templates[key]} onChange={(e) => setTemplates((old) => ({ ...old, [key]: e.target.value }))} /></div>)}<Button onClick={() => void save()} disabled={saving}>{saving ? "A guardar…" : "Guardar mensagens"}</Button></div>
    </Panel>
  </>;
}
