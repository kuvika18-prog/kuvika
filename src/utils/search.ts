/** Utilitários para o estado guardado no endereço (filtros, pesquisa, página). */
export function readString(search: Record<string, unknown>, key: string): string | undefined {
  const value = search[key];
  if (typeof value === "string" && value !== "") return value;
  if (typeof value === "number") return String(value);
  return undefined;
}

export function readNumber(search: Record<string, unknown>, key: string): number | undefined {
  const value = Number(search[key]);
  return Number.isFinite(value) && search[key] !== undefined && search[key] !== "" ? value : undefined;
}

/** Aplica alterações e remove as chaves vazias. */
export function patchSearch<T extends object>(
  prev: T,
  patch: { [K in keyof T]?: T[K] | undefined },
): T {
  const next = { ...prev };
  for (const key of Object.keys(patch) as (keyof T)[]) {
    const value = patch[key];
    if (value === undefined || value === "") delete next[key];
    else next[key] = value as T[keyof T];
  }
  return next;
}
