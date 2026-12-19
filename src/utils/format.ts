/** Formatação centralizada para o mercado angolano (pt-AO, Africa/Luanda, Kz). */
const TIME_ZONE = "Africa/Luanda";

function groupThousands(int: string): string {
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** 150000 -> "150.000,00 Kz" */
export function formatKz(value: number, withSymbol = true): string {
  const fixed = Math.abs(value).toFixed(2);
  const int = fixed.slice(0, -3);
  const dec = fixed.slice(-2);
  const sign = value < 0 ? "-" : "";
  return `${sign}${groupThousands(int)},${dec}${withSymbol ? " Kz" : ""}`;
}

/** 1450000 -> "1,45 M Kz" (para eixos de gráficos) */
export function formatKzCompact(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(".", ",")} M`;
  if (Math.abs(value) >= 1_000) return `${Math.round(value / 1_000)} mil`;
  return String(Math.round(value));
}

export function formatInt(value: number): string {
  return groupThousands(String(Math.round(value)));
}

function parts(iso: string): Record<string, string> {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const out: Record<string, string> = {};
  for (const p of fmt.formatToParts(new Date(iso))) out[p.type] = p.value;
  return out;
}

/** DD/MM/YYYY */
export function formatDate(iso: string): string {
  const p = parts(iso);
  return `${p["day"] ?? ""}/${p["month"] ?? ""}/${p["year"] ?? ""}`;
}

/** HH:mm */
export function formatTime(iso: string): string {
  const p = parts(iso);
  return `${p["hour"] ?? ""}:${p["minute"] ?? ""}`;
}

/** DD/MM/YYYY HH:mm */
export function formatDateTime(iso: string): string {
  return `${formatDate(iso)} ${formatTime(iso)}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1).replace(".", ",")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

export const MONTHS_PT = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
] as const;

export function monthName(month: number): string {
  return MONTHS_PT[month - 1] ?? "";
}

/** YYYY-MM-DD no fuso de Luanda, para comparar com filtros de data. */
export function isoDay(iso: string): string {
  const p = parts(iso);
  return `${p["year"] ?? ""}-${p["month"] ?? ""}-${p["day"] ?? ""}`;
}
