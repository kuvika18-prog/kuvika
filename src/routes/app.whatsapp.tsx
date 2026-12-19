import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { MessageCircle, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel, PanelHeader } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAppStore } from "@/state/app-store";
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
  const connection = useAppStore((s) => s.whatsapp);
  const savedTemplates = useAppStore((s) => s.templates);
  const [templates, setTemplates] = useState(savedTemplates);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      for (const key of Object.keys(labels) as TemplateKey[]) await whatsappService.saveTemplate(key, templates[key]);
      toast.success("Mensagens guardadas no Supabase.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível guardar as mensagens.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader title="Conexão WhatsApp" subtitle="Estado da ligação e mensagens automáticas da empresa." />
      <Panel>
        <PanelHeader title="Estado da ligação" description="A ligação real depende do serviço Node.js + Baileys na Railway." />
        <div className="grid gap-5 p-5 md:grid-cols-[1fr_1fr]">
          <div className="rounded-xl border bg-muted/30 p-5">
            <div className="flex items-center gap-2"><MessageCircle className="size-5 text-muted-foreground" /><span className="font-semibold">WhatsApp</span></div>
            <p className="mt-3 text-lg font-semibold">{connection.status === "conectado" ? "Ligado" : "Desconectado"}</p>
            <p className="mt-1 text-sm text-muted-foreground">{connection.phoneNumber || "Nenhum número associado"}</p>
            <p className="mt-4 text-xs text-muted-foreground">Última ligação: {connection.lastConnectedAt ? new Date(connection.lastConnectedAt).toLocaleString("pt-AO") : "Sem registo"}</p>
          </div>
          <div className="rounded-xl border p-5">
            <ShieldCheck className="size-6 text-success" />
            <p className="mt-3 font-semibold">QR Code seguro</p>
            <p className="mt-1 text-sm text-muted-foreground">O QR Code só será apresentado quando o backend gerar um código de sessão Baileys válido. Não mostramos códigos fictícios.</p>
            <Button className="mt-4" disabled>Conectar WhatsApp — backend pendente</Button>
          </div>
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Mensagens automáticas" description="As alterações são guardadas nas configurações da empresa no Supabase." />
        <div className="space-y-5 p-5">
          {(Object.keys(labels) as TemplateKey[]).map((key) => (
            <div key={key} className="space-y-2">
              <Label htmlFor={key}>{labels[key]}</Label>
              <Textarea id={key} rows={3} value={templates[key]} onChange={(e) => setTemplates((old) => ({ ...old, [key]: e.target.value }))} />
            </div>
          ))}
          <Button onClick={() => void save()} disabled={saving}>{saving ? "A guardar…" : "Guardar mensagens"}</Button>
        </div>
      </Panel>
    </>
  );
}
