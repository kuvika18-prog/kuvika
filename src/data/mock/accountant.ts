import type { AccountantCompany, MonthlyClose, MonthlyTransaction, Referral } from "@/types";
import { createRng, hashString, pick } from "@/utils/random";
import { BANK_CODES } from "./banks";

export const ACCOUNTANT_COMPANIES: AccountantCompany[] = [
  { id: "emp-kamba", name: "Restaurante Kamba", nif: "5417089234", sector: "Restauração", province: "Luanda", movements: 312, progress: 92, status: "em_curso", authorized: true },
  { id: "emp-vida", name: "Clínica Vida", nif: "5401227810", sector: "Saúde", province: "Luanda", movements: 184, progress: 78, status: "em_curso", authorized: true },
  { id: "emp-distluanda", name: "Distribuidora Luanda", nif: "5480093341", sector: "Distribuição", province: "Luanda", movements: 506, progress: 100, status: "em_dia", authorized: true },
  { id: "emp-kiala", name: "Loja Kiala", nif: "5412660975", sector: "Comércio a retalho", province: "Benguela", movements: 97, progress: 64, status: "pendente", authorized: true },
  { id: "emp-horizonte", name: "Construtora Horizonte", nif: "5433108852", sector: "Construção", province: "Huambo", movements: 141, progress: 85, status: "em_curso", authorized: true },
  // Empresa sem autorização: nunca deve aparecer no portal do contabilista.
  { id: "emp-semacesso", name: "Padaria Mutamba", nif: "5409911276", sector: "Restauração", province: "Luanda", movements: 73, progress: 12, status: "pendente", authorized: false },
];

const CUSTOMERS = [
  "João Manuel",
  "Maria dos Santos",
  "Pedro António",
  "Ana Silva",
  "Carlos Neto",
  "Marta Francisco",
  "Domingos Cardoso",
  "Esperança Tavares",
  "Helena Gaspar",
  "Adilson Sebastião",
];

const AMOUNTS = [9500, 14000, 22000, 35000, 48000, 64000, 90000, 135000, 220000, 380000];

/** Movimentos mensais SIMULADOS de uma empresa. Estáveis por empresa, mês e ano. */
export function buildMonthlyClose(
  company: AccountantCompany,
  year: number,
  month: number,
  now: Date,
): MonthlyClose {
  const isFuture =
    year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth() + 1);
  const empty: MonthlyClose = {
    companyId: company.id,
    year,
    month,
    transactions: [],
    totalReceived: 0,
    totalReconciled: 0,
    pendingCount: 0,
    differencesCount: 0,
    daily: [],
  };
  if (isFuture) return empty;

  const rng = createRng(hashString(`${company.id}-${year}-${month}`));
  const isCurrent = year === now.getFullYear() && month === now.getMonth() + 1;
  const lastDay = isCurrent ? now.getDate() : new Date(year, month, 0).getDate();
  const count = 22 + Math.floor(rng() * 14);
  const reconciledShare = isCurrent ? company.progress / 100 : 0.97;
  const transactions: MonthlyTransaction[] = [];

  for (let i = 0; i < count; i++) {
    const day = 1 + Math.floor(rng() * lastDay);
    const bank = pick(rng, BANK_CODES);
    const roll = rng();
    const status: MonthlyTransaction["status"] =
      roll < reconciledShare ? "conciliado" : roll < reconciledShare + 0.6 * (1 - reconciledShare) ? "pendente" : "divergencia";
    const date = new Date(Date.UTC(year, month - 1, day, 8 + Math.floor(rng() * 9), Math.floor(rng() * 60)));
    transactions.push({
      id: `${company.id}-${year}-${month}-${i}`,
      date: date.toISOString(),
      company: company.name,
      customer: pick(rng, CUSTOMERS),
      bank,
      reference: `${bank}-${100000 + Math.floor(rng() * 900000)}`,
      amount: pick(rng, AMOUNTS),
      status,
    });
  }
  transactions.sort((a, b) => a.date.localeCompare(b.date));

  const byDay = new Map<number, { recebido: number; conciliado: number }>();
  for (const t of transactions) {
    const d = new Date(t.date).getUTCDate();
    const entry = byDay.get(d) ?? { recebido: 0, conciliado: 0 };
    entry.recebido += t.amount;
    if (t.status === "conciliado") entry.conciliado += t.amount;
    byDay.set(d, entry);
  }
  const daily = [...byDay.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([d, v]) => ({ day: String(d).padStart(2, "0"), ...v }));

  return {
    companyId: company.id,
    year,
    month,
    transactions,
    totalReceived: transactions.reduce((s, t) => s + t.amount, 0),
    totalReconciled: transactions.filter((t) => t.status === "conciliado").reduce((s, t) => s + t.amount, 0),
    pendingCount: transactions.filter((t) => t.status === "pendente").length,
    differencesCount: transactions.filter((t) => t.status === "divergencia").length,
    daily,
  };
}

/** Valores de comissão meramente ilustrativos. Não representam uma política comercial. */
export const REFERRALS: Referral[] = [
  { id: "ind-1", company: "Restaurante Kamba", joinedAt: "2026-06-12T09:00:00Z", status: "ativa", commission: 15000, paidAt: "2026-11-30T09:00:00Z" },
  { id: "ind-2", company: "Clínica Vida", joinedAt: "2026-07-03T09:00:00Z", status: "ativa", commission: 15000, paidAt: "2026-11-30T09:00:00Z" },
  { id: "ind-3", company: "Distribuidora Luanda", joinedAt: "2026-08-21T09:00:00Z", status: "ativa", commission: 22500, paidAt: "2026-11-30T09:00:00Z" },
  { id: "ind-4", company: "Loja Kiala", joinedAt: "2026-10-09T09:00:00Z", status: "ativa", commission: 9000, paidAt: null },
  { id: "ind-5", company: "Construtora Horizonte", joinedAt: "2026-11-14T09:00:00Z", status: "ativa", commission: 18000, paidAt: null },
  { id: "ind-6", company: "Farmácia Esperança", joinedAt: "2026-12-02T09:00:00Z", status: "em_avaliacao", commission: 0, paidAt: null },
  { id: "ind-7", company: "Oficina Cazenga", joinedAt: "2026-05-18T09:00:00Z", status: "inativa", commission: 0, paidAt: null },
];
