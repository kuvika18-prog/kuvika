import type {
  AuditCheck,
  BankCode,
  FraudAnalysis,
  Receipt,
  ReceiptStatus,
  VerificationStage,
} from "@/types";
import { createRng, pick } from "@/utils/random";
import { BANKS, BANK_CODES } from "./banks";

const CUSTOMERS: readonly (readonly [string, string])[] = [
  ["João Manuel", "+244 923 000 101"],
  ["Marta Santos", "+244 924 000 102"],
  ["Carlos Neto", "+244 912 000 103"],
  ["Distribuidora Luanda", "+244 222 000 104"],
  ["Ana Silva", "+244 931 000 105"],
  ["Maria dos Santos", "+244 925 000 106"],
  ["Pedro António", "+244 926 000 107"],
  ["Marta Francisco", "+244 913 000 108"],
  ["Loja Kiala", "+244 222 000 109"],
  ["Clínica Vida", "+244 222 000 110"],
  ["Domingos Cardoso", "+244 927 000 111"],
  ["Esperança Tavares", "+244 933 000 112"],
  ["Construtora Horizonte", "+244 222 000 113"],
  ["Adilson Sebastião", "+244 928 000 114"],
  ["Helena Gaspar", "+244 914 000 115"],
];

const AMOUNTS = [
  8500, 12000, 15000, 18500, 25000, 32000, 35000, 47500, 60000, 75000, 96000, 120000, 150000,
  210000, 285000, 450000,
];

interface Fixed {
  customer: number;
  bank: BankCode;
  amount: number;
  reference: string;
  status: ReceiptStatus;
  minutesAgo: number;
}

/** Os cinco primeiros registos seguem o painel de referência. */
const FIXED: Fixed[] = [
  { customer: 0, bank: "MCX", amount: 25000, reference: "MCX-749281", status: "confirmado", minutesAgo: 6 },
  { customer: 1, bank: "BAI", amount: 120000, reference: "BAI-902184", status: "confirmado", minutesAgo: 21 },
  { customer: 2, bank: "BFA", amount: 15000, reference: "BFA-110293", status: "fraude", minutesAgo: 38 },
  { customer: 3, bank: "MCX", amount: 450000, reference: "MCX-382910", status: "confirmado", minutesAgo: 64 },
  { customer: 4, bank: "ATL", amount: 35000, reference: "ATL-552912", status: "confirmado", minutesAgo: 97 },
];

function hex(rng: () => number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += Math.floor(rng() * 16).toString(16);
  return out;
}

function maskedIban(rng: () => number): string {
  const tail = String(1000 + Math.floor(rng() * 9000));
  return `AO06 0040 0000 •••• •••• ${tail} 0`;
}

function buildAnalysis(
  status: ReceiptStatus,
  receivedAt: number,
  rng: () => number,
): FraudAnalysis {
  const created = new Date(receivedAt - (2 + Math.floor(rng() * 8)) * 60_000).toISOString();
  const tampered = status === "suspeito" || status === "fraude";
  const modified = tampered
    ? new Date(receivedAt - 60_000).toISOString()
    : created;
  const ranges: Record<ReceiptStatus, [number, number]> = {
    confirmado: [4, 22],
    pendente: [24, 44],
    suspeito: [52, 70],
    fraude: [78, 96],
    rejeitado: [78, 96],
  };
  const [min, max] = ranges[status];
  const riskScore = min + Math.floor(rng() * (max - min + 1));
  const duplicate = status === "fraude" && rng() > 0.4;

  const checks: AuditCheck[] = [
    {
      id: "integridade",
      label: "Integridade do PDF",
      value:
        status === "pendente"
          ? "A verificar"
          : tampered
            ? "Alterações simuladas após a emissão"
            : "Sem alterações simuladas",
      state: status === "pendente" ? "pendente" : tampered ? "atencao" : "ok",
    },
    {
      id: "metadados",
      label: "Metadados",
      value: tampered ? "Data de modificação posterior à criação" : "Sem anomalias simuladas",
      state: tampered ? "atencao" : "ok",
    },
    {
      id: "iban",
      label: "IBAN de destino",
      value: status === "fraude" && !duplicate ? "Não correspondente" : "Correspondente",
      state: status === "fraude" && !duplicate ? "alerta" : "ok",
    },
    {
      id: "referencia",
      label: "Referência",
      value: duplicate ? "Duplicada (já utilizada)" : "Não duplicada",
      state: duplicate ? "alerta" : "ok",
    },
    {
      id: "banco",
      label: "Correspondência bancária",
      value:
        status === "confirmado"
          ? "Movimento encontrado no extrato importado"
          : status === "fraude"
            ? "Sem movimento no extrato importado"
            : "Pendente",
      state: status === "confirmado" ? "ok" : status === "fraude" ? "alerta" : "pendente",
    },
  ];

  const at = (m: number) => new Date(receivedAt + m * 1000).toISOString();
  const done = status !== "pendente";
  const stages: VerificationStage[] = [
    { label: "Comprovativo recebido via WhatsApp", at: at(0), state: "concluido" },
    { label: "Leitura e extração de dados do ficheiro", at: at(2), state: "concluido" },
    { label: "Análise de metadados e integridade", at: at(4), state: done ? "concluido" : "em_curso" },
    { label: "Verificação de duplicados", at: done ? at(5) : null, state: done ? "concluido" : "pendente" },
    {
      label: "Cruzamento com extrato bancário",
      at: status === "confirmado" || status === "fraude" ? at(9) : null,
      state: status === "confirmado" || status === "fraude" ? "concluido" : "pendente",
    },
  ];

  return {
    riskScore,
    sha256: hex(rng, 64),
    pdfProducer: tampered ? "Editor de PDF genérico 4.2" : "Sistema de emissão do banco",
    pdfMetadata: tampered ? "Inconsistência entre datas" : "Sem anomalias simuladas",
    createdAt: created,
    modifiedAt: modified,
    destinationIban: maskedIban(rng),
    destinationBank: "Banco Angolano de Investimentos (BAI)",
    duplicateCheck: duplicate ? "Referência já utilizada noutro comprovativo" : "Sem duplicados",
    bankMatch:
      status === "confirmado"
        ? "Correspondente no extrato importado"
        : status === "fraude"
          ? "Sem correspondência"
          : "Pendente",
    checks,
    stages,
  };
}

function statusFor(roll: number): ReceiptStatus {
  if (roll < 0.66) return "confirmado";
  if (roll < 0.82) return "pendente";
  if (roll < 0.92) return "suspeito";
  return "fraude";
}

/** Gera a lista de comprovativos de demonstração, relativa ao momento actual. */
export function buildMockReceipts(now: number): Receipt[] {
  const rng = createRng(20261218);
  const receipts: Receipt[] = [];
  const total = 42;

  for (let i = 0; i < total; i++) {
    const fixed = FIXED[i];
    const customerIndex = fixed ? fixed.customer : Math.floor(rng() * CUSTOMERS.length);
    const customer = CUSTOMERS[customerIndex] ?? CUSTOMERS[0];
    if (!customer) continue;
    const bank = fixed ? fixed.bank : pick(rng, BANK_CODES);
    const amount = fixed ? fixed.amount : pick(rng, AMOUNTS);
    const status = fixed ? fixed.status : statusFor(rng());
    const minutesAgo = fixed ? fixed.minutesAgo : 120 + (i - 4) * 170 + Math.floor(rng() * 90);
    const receivedAt = now - minutesAgo * 60_000;
    const reference = fixed
      ? fixed.reference
      : `${bank}-${100000 + Math.floor(rng() * 900000)}`;
    const info = BANKS[bank];

    receipts.push({
      id: `cmp-${String(i + 1).padStart(4, "0")}`,
      receivedAt: new Date(receivedAt).toISOString(),
      customerName: customer[0],
      customerPhone: customer[1],
      bank,
      channel: info.channel,
      method: info.method,
      reference,
      amount,
      status,
      fileName: `comprovativo_${reference.toLowerCase()}.pdf`,
      fileSizeKb: 84 + Math.floor(rng() * 260),
      filePath: null,
      mimeType: "application/pdf",
      beneficiaryName: null,
      receiptPayerName: customer[0],
      whatsappSenderName: customer[0],
      analysis: buildAnalysis(status, receivedAt, rng),
    });
  }
  return receipts;
}
