import type { BalcaoTone } from "@/types";

let context: AudioContext | null = null;

/** Só deve ser chamado depois de o utilizador ativar o som. */
export function playTone(tone: BalcaoTone): void {
  if (typeof window === "undefined") return;
  try {
    context ??= new AudioContext();
    const ctx = context;
    const notes: Record<BalcaoTone, number[]> = {
      sucesso: [660, 880],
      aviso: [520, 520],
      fraude: [300, 220, 300],
    };
    notes[tone].forEach((frequency, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tone === "fraude" ? "square" : "sine";
      osc.frequency.value = frequency;
      const start = ctx.currentTime + i * 0.16;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.15);
    });
  } catch {
    // Áudio indisponível neste navegador.
  }
}
