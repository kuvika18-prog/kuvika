import type { ActivityItem, BalcaoEvent } from "@/types";

/** Indicadores ilustrativos do painel. Dados de demonstração. */
export const DASHBOARD_SUMMARY = {
  confirmedToday: 1_450_000,
  confirmedTrend: "+12,4%",
  validated24h: 48,
  fraudsBlocked: 3,
  suspiciousReceipts: 0,
  pendingStatement: 2,
};

export const WEEKLY_RECEIPTS = [
  { dia: "Sáb", confirmado: 820_000, pendente: 60_000 },
  { dia: "Dom", confirmado: 410_000, pendente: 25_000 },
  { dia: "Seg", confirmado: 1_120_000, pendente: 95_000 },
  { dia: "Ter", confirmado: 980_000, pendente: 40_000 },
  { dia: "Qua", confirmado: 1_290_000, pendente: 110_000 },
  { dia: "Qui", confirmado: 1_210_000, pendente: 70_000 },
  { dia: "Sex", confirmado: 1_450_000, pendente: 50_000 },
];

export function buildActivity(now: number): ActivityItem[] {
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  return [
    {
      id: "act-1",
      kind: "whatsapp",
      title: "Comprovativo recebido via WhatsApp",
      detail: "João Manuel · 923 xxx 101",
      at: at(6),
    },
    {
      id: "act-2",
      kind: "pdf",
      title: "PDF analisado em 2,4 s",
      detail: "comprovativo_mcx-749281.pdf",
      at: at(6),
    },
    {
      id: "act-3",
      kind: "validado",
      title: "Comprovativo validado",
      detail: "Marta Santos · BAI-902184",
      at: at(21),
    },
    {
      id: "act-4",
      kind: "fraude",
      title: "Tentativa de fraude detetada",
      detail: "Carlos Neto · BFA-110293",
      at: at(38),
    },
    {
      id: "act-5",
      kind: "conciliado",
      title: "Movimento bancário conciliado",
      detail: "Distribuidora Luanda · MCX-382910",
      at: at(64),
    },
    {
      id: "act-6",
      kind: "whatsapp",
      title: "Comprovativo recebido via WhatsApp",
      detail: "Ana Silva · 931 xxx 105",
      at: at(97),
    },
  ];
}

export const NOTIFICATIONS = [
  { id: "n1", title: "Tentativa de fraude detetada", detail: "Carlos Neto · BFA-110293", tone: "fraude" },
  { id: "n2", title: "2 movimentos pendentes de extrato", detail: "Importe o extrato para conciliar", tone: "aviso" },
  { id: "n3", title: "Comprovativo validado", detail: "Marta Santos · 120.000,00 Kz", tone: "sucesso" },
] as const;

const BALCAO_TEMPLATES: Omit<BalcaoEvent, "id" | "at">[] = [
  { tone: "sucesso", title: "Pagamento confirmado", detail: "Maria dos Santos · Multicaixa Express", amount: 18500 },
  { tone: "sucesso", title: "Pagamento confirmado", detail: "Pedro António · BAI Directo", amount: 47500 },
  { tone: "aviso", title: "Comprovativo pendente de extrato", detail: "Marta Francisco · BFA Net", amount: 32000 },
  { tone: "sucesso", title: "Pagamento confirmado", detail: "João Manuel · Multicaixa Express", amount: 12000 },
  { tone: "fraude", title: "Comprovativo suspeito — não entregar", detail: "Remetente desconhecido · BIC Net", amount: 75000 },
  { tone: "sucesso", title: "Pagamento confirmado", detail: "Ana Silva · Banco Atlântico", amount: 8500 },
];

export function balcaoTemplate(index: number): Omit<BalcaoEvent, "id" | "at"> {
  const t = BALCAO_TEMPLATES[index % BALCAO_TEMPLATES.length];
  if (!t) throw new Error("Sem modelos de evento");
  return t;
}
