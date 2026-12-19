import type { BankTransaction, MatchCriterion, Receipt, Reconciliation } from "@/types";
import { formatDate } from "./format";

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function sameSender(a: string, b: string): boolean {
  const x = normalize(a);
  const y = normalize(b);
  return x.length > 0 && y.length > 0 && (x === y || x.includes(y) || y.includes(x));
}

/**
 * Cruza movimentos de extrato com comprovativos (lógica de demonstração).
 * - Mesma referência e mesmo valor: Conciliado.
 * - Mesma referência e valor diferente: Divergência.
 * - Sem referência, mas mesmo valor, mesma data e mesmo ordenante: Correspondência Parcial.
 * - Caso contrário: Não Encontrado.
 * Uma associação manual prevalece sobre a automática.
 */
export function matchTransactions(
  transactions: BankTransaction[],
  receipts: Receipt[],
  manualMatches: Record<string, string> = {},
): Reconciliation[] {
  const used = new Set<string>(Object.values(manualMatches));
  const byId = new Map(receipts.map((r) => [r.id, r]));

  return transactions.map((transaction): Reconciliation => {
    const manualId = manualMatches[transaction.id];
    const manual = manualId ? byId.get(manualId) : undefined;
    if (manual) {
      const difference = transaction.amount - manual.amount;
      return {
        id: transaction.id,
        transaction,
        receipt: manual,
        status: difference === 0 ? "conciliado" : "divergencia",
        difference,
        matchedBy: [],
        manual: true,
      };
    }

    const byReference =
      transaction.reference !== ""
        ? receipts.find((r) => r.reference === transaction.reference && !used.has(r.id))
        : undefined;
    if (byReference) {
      used.add(byReference.id);
      const difference = transaction.amount - byReference.amount;
      const matchedBy: MatchCriterion[] = ["referencia"];
      if (difference === 0) matchedBy.push("valor");
      if (formatDate(byReference.receivedAt) === formatDate(transaction.date)) matchedBy.push("data");
      if (sameSender(byReference.customerName, transaction.senderName)) matchedBy.push("ordenante");
      return {
        id: transaction.id,
        transaction,
        receipt: byReference,
        status: difference === 0 ? "conciliado" : "divergencia",
        difference,
        matchedBy,
        manual: false,
      };
    }

    const partial = receipts.find(
      (r) =>
        !used.has(r.id) &&
        r.amount === transaction.amount &&
        formatDate(r.receivedAt) === formatDate(transaction.date) &&
        sameSender(r.customerName, transaction.senderName),
    );
    if (partial) {
      used.add(partial.id);
      return {
        id: transaction.id,
        transaction,
        receipt: partial,
        status: "parcial",
        difference: 0,
        matchedBy: ["valor", "data", "ordenante"],
        manual: false,
      };
    }

    return {
      id: transaction.id,
      transaction,
      receipt: null,
      status: "nao_encontrado",
      difference: transaction.amount,
      matchedBy: [],
      manual: false,
    };
  });
}

/** Estado antes de a conciliação automática ser executada. */
export function unmatched(transactions: BankTransaction[]): Reconciliation[] {
  return transactions.map((transaction) => ({
    id: transaction.id,
    transaction,
    receipt: null,
    status: "por_conciliar",
    difference: 0,
    matchedBy: [],
    manual: false,
  }));
}

export function riskLevel(score: number): "baixo" | "medio" | "alto" {
  if (score < 35) return "baixo";
  if (score < 70) return "medio";
  return "alto";
}
