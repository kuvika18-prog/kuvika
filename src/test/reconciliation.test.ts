import { describe, expect, it } from "vitest";
import type { BankTransaction, Receipt } from "@/types";
import { buildMockReceipts } from "@/data/mock/receipts";
import { ACCOUNTANT_COMPANIES } from "@/data/mock/accountant";
import { mockAccountantService } from "@/services/mock/accountant";
import { matchTransactions, riskLevel } from "@/utils/reconciliation";

const base = buildMockReceipts(Date.UTC(2026, 11, 18, 12))[0] as Receipt;
const receipt = (over: Partial<Receipt>): Receipt => ({ ...base, ...over });
const tx = (over: Partial<BankTransaction>): BankTransaction => ({
  id: "m1",
  date: base.receivedAt,
  bank: "BAI",
  description: "TRF",
  senderName: "João Manuel",
  reference: "REF-1",
  amount: 25000,
  ...over,
});

describe("matchTransactions", () => {
  it("concilia quando a referência e o valor coincidem", () => {
    const [row] = matchTransactions([tx({})], [receipt({ id: "r1", reference: "REF-1", amount: 25000 })]);
    expect(row?.status).toBe("conciliado");
    expect(row?.difference).toBe(0);
  });

  it("assinala divergência quando a referência coincide mas o valor não", () => {
    const [row] = matchTransactions([tx({ amount: 22500 })], [receipt({ id: "r1", reference: "REF-1", amount: 25000 })]);
    expect(row?.status).toBe("divergencia");
    expect(row?.difference).toBe(-2500);
  });

  it("dá correspondência parcial por valor, data e ordenante quando falta a referência", () => {
    const [row] = matchTransactions(
      [tx({ reference: "" })],
      [receipt({ id: "r1", reference: "OUTRA", amount: 25000, customerName: "João Manuel" })],
    );
    expect(row?.status).toBe("parcial");
  });

  it("marca como não encontrado quando nada coincide", () => {
    const [row] = matchTransactions([tx({ reference: "X", amount: 1 })], [receipt({ id: "r1", reference: "REF-1" })]);
    expect(row?.status).toBe("nao_encontrado");
    expect(row?.receipt).toBeNull();
  });

  it("a associação manual prevalece", () => {
    const [row] = matchTransactions(
      [tx({ reference: "X" })],
      [receipt({ id: "r9", reference: "Y", amount: 25000 })],
      { m1: "r9" },
    );
    expect(row?.manual).toBe(true);
    expect(row?.status).toBe("conciliado");
  });
});

describe("riskLevel", () => {
  it("classifica a pontuação de risco", () => {
    expect(riskLevel(10)).toBe("baixo");
    expect(riskLevel(50)).toBe("medio");
    expect(riskLevel(85)).toBe("alto");
  });
});

describe("portal do contabilista", () => {
  it("só lista empresas que autorizaram o contabilista", async () => {
    const list = await mockAccountantService.listCompanies();
    expect(list.every((c) => c.authorized)).toBe(true);
    expect(list.length).toBe(ACCOUNTANT_COMPANIES.filter((c) => c.authorized).length);
    expect(list.some((c) => c.name === "Padaria Mutamba")).toBe(false);
  });
});
