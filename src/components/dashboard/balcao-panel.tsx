import { AlertTriangle, CheckCircle2, Radio, ShieldAlert, Volume2, VolumeX } from "lucide-react";
import { TONE_ICON_CLASS, type Tone } from "@/components/shared/status-badge";
import { Panel } from "@/components/shared/ui-blocks";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { appStore, useAppStore } from "@/state/app-store";
import type { BalcaoTone } from "@/types";
import { formatKz, formatTime } from "@/utils/format";
import { playTone } from "@/utils/sound";

const TONE: Record<BalcaoTone, { tone: Tone; icon: typeof Radio; border: string }> = {
  sucesso: { tone: "success", icon: CheckCircle2, border: "border-l-success" },
  aviso: { tone: "warning", icon: AlertTriangle, border: "border-l-warning" },
  fraude: { tone: "danger", icon: ShieldAlert, border: "border-l-danger" },
};

export function BalcaoPanel() {
  const active = useAppStore((s) => s.balcaoMode);
  const sound = useAppStore((s) => s.balcaoSound);
  const events = useAppStore((s) => s.balcaoEvents);
  if (!active) return null;
  const latest = events[0];

  return (
    <Panel className="border-success/40">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="relative grid size-8 place-items-center rounded-lg bg-success-soft text-success">
            <Radio className="size-4" aria-hidden />
          </span>
          <div>
            <h2 className="text-base font-semibold">Painel operacional — Modo Balcão</h2>
            <p className="text-sm text-muted-foreground">
              Eventos simulados. Confirme sempre o pagamento antes de entregar.
            </p>
          </div>
        </div>
        <Button
          variant={sound ? "default" : "outline"}
          size="sm"
          onClick={() => {
            const next = !sound;
            appStore.setState({ balcaoSound: next });
            if (next) playTone("sucesso");
          }}
        >
          {sound ? <Volume2 className="size-4" aria-hidden /> : <VolumeX className="size-4" aria-hidden />}
          {sound ? "Som ativo" : "Ativar som"}
        </Button>
      </div>

      {!latest ? (
        <p className="px-5 py-8 text-center text-sm text-muted-foreground">A aguardar novos comprovativos…</p>
      ) : (
        <div className="grid gap-4 p-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className={cn("rounded-lg border border-l-4 bg-background p-5", TONE[latest.tone].border)} aria-live="polite">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">
              Último evento · {formatTime(latest.at)}
            </p>
            <p className="mt-2 text-xl font-semibold text-foreground">{latest.title}</p>
            <p className="tnum mt-1 text-3xl font-semibold tracking-tight text-foreground">
              {formatKz(latest.amount)}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">{latest.detail}</p>
          </div>
          <ul className="space-y-2">
            {events.slice(1, 5).map((e) => {
              const t = TONE[e.tone];
              return (
                <li key={e.id} className="flex items-center gap-3 rounded-lg border bg-background px-3 py-2 text-sm">
                  <span className={cn("grid size-7 shrink-0 place-items-center rounded-full", TONE_ICON_CLASS[t.tone])}>
                    <t.icon className="size-3.5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{e.title}</span>
                  <span className="tnum shrink-0 font-medium">{formatKz(e.amount)}</span>
                </li>
              );
            })}
            {events.length < 2 && (
              <li className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                O histórico aparece aqui.
              </li>
            )}
          </ul>
        </div>
      )}
    </Panel>
  );
}
