import type { BankTransaction, Receipt } from "@/types";

/**
 * Movimentos de extrato SIMULADOS, derivados dos comprovativos de demonstração:
 * a maioria coincide, alguns divergem no valor, alguns não trazem referência
 * e outros não têm comprovativo associado.
 */
export function buildMockBankTransactions(receipts: Receipt[]): BankTransaction[] {
  const source = receipts.filter((r) => r.status === "confirmado" || r.status === "pendente");
  const transactions: BankTransaction[] = source.slice(0, 18).map((r, i) => {
    const diverges = i % 7 === 3;
    const noReference = i % 6 === 4;
    return {
      id: `mov-${String(i + 1).padStart(4, "0")}`,
      date: r.receivedAt,
      bank: r.bank,
      description: noReference ? "TRF RECEBIDA" : `TRF ${r.reference}`,
      senderName: r.customerName,
      reference: noReference ? "" : r.reference,
      amount: diverges ? r.amount - 2500 : r.amount,
    };
  });

  const base = source[2]?.receivedAt ?? new Date().toISOString();
  const extra: BankTransaction[] = [
    {
      id: "mov-0901",
      date: base,
      bank: "BIC",
      description: "DEPÓSITO EM NUMERÁRIO",
      senderName: "Depósito ao balcão",
      reference: "BIC-771204",
      amount: 54000,
    },
    {
      id: "mov-0902",
      date: source[5]?.receivedAt ?? base,
      bank: "BAI",
      description: "TRF BAI-640118",
      senderName: "Pedro António",
      reference: "BAI-640118",
      amount: 18000,
    },
    {
      id: "mov-0903",
      date: source[9]?.receivedAt ?? base,
      bank: "MCX",
      description: "PAG MCX-205577",
      senderName: "Esperança Tavares",
      reference: "MCX-205577",
      amount: 9500,
    },
  ];

  return [...transactions, ...extra].sort((a, b) => b.date.localeCompare(a.date));
}
