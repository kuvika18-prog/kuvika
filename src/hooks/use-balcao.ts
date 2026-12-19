import { useEffect } from "react";
import { toast } from "sonner";
import { balcaoTemplate } from "@/data/mock/dashboard";
import { appStore, useAppStore } from "@/state/app-store";
import type { BalcaoEvent } from "@/types";
import { formatKz } from "@/utils/format";
import { playTone } from "@/utils/sound";

/** Enquanto o Modo Balcão está ativo, gera eventos de pagamento SIMULADOS. */
export function useBalcaoSimulation(): void {
  const active = useAppStore((s) => s.balcaoMode);

  useEffect(() => {
    if (!active) return;
    let index = 0;
    const push = () => {
      const event: BalcaoEvent = {
        ...balcaoTemplate(index),
        id: `evt-${Date.now()}`,
        at: new Date().toISOString(),
      };
      index += 1;
      appStore.setState((s) => ({ balcaoEvents: [event, ...s.balcaoEvents].slice(0, 8) }));
      const message = `${event.title} · ${formatKz(event.amount)}`;
      const options = { description: `${event.detail} (simulado)` };
      if (event.tone === "sucesso") toast.success(message, options);
      else if (event.tone === "aviso") toast.warning(message, options);
      else toast.error(message, options);
      if (appStore.getState().balcaoSound) playTone(event.tone);
    };
    const first = window.setTimeout(push, 1200);
    const timer = window.setInterval(push, 9000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [active]);
}
