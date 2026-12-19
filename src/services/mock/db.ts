import type { BankTransaction, Receipt } from "@/types";
import { buildMockReceipts } from "@/data/mock/receipts";
import { buildMockBankTransactions } from "@/data/mock/bank-transactions";

/** Repositório em memória, criado no navegador na primeira utilização. */
let receipts: Receipt[] | null = null;
let transactions: BankTransaction[] | null = null;

export function receiptRepository(): Receipt[] {
  receipts ??= buildMockReceipts(Date.now());
  return receipts;
}

export function transactionRepository(): BankTransaction[] {
  transactions ??= buildMockBankTransactions(receiptRepository());
  return transactions;
}
