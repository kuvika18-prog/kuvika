import type { AccountantService, ExportService } from "../api/contracts";
import type { Cell } from "@/utils/files";
import { ACCOUNTANT_COMPANIES, buildMonthlyClose, REFERRALS } from "@/data/mock/accountant";
import { BANKS } from "@/data/mock/banks";
import { DEMO_ACCOUNTANT } from "@/data/mock/users";
import { buildCsv, buildPdf, buildXlsx, buildZip, downloadBytes, textFile } from "@/utils/files";
import { formatDate, formatDateTime, formatKz, monthName } from "@/utils/format";
import { delay } from "@/utils/random";

export const mockAccountantService: AccountantService = {
  getProfile(user) {
    return {
      ...DEMO_ACCOUNTANT,
      professionalName: user.professionalName ?? user.fullName,
      phone: user.phone,
      office: user.office ?? "",
    };
  },
  async listCompanies() {
    await delay(500);
    // Regra de acesso: apenas empresas que autorizaram este contabilista.
    return ACCOUNTANT_COMPANIES.filter((c) => c.authorized);
  },
  async getMonthlyClose(companyId, year, month) {
    await delay(500);
    const company = ACCOUNTANT_COMPANIES.find((c) => c.id === companyId && c.authorized);
    if (!company) throw new Error("Empresa não autorizada.");
    return buildMonthlyClose(company, year, month, new Date());
  },
  async listReferrals() {
    await delay(450);
    return REFERRALS;
  },
};

const STATUS_LABEL = { conciliado: "Conciliado", pendente: "Pendente", divergencia: "Divergência" };
const DEMO_NOTE = "DADOS DE DEMONSTRAÇÃO — sem validade contabilística ou fiscal";

export const mockExportService: ExportService = {
  downloadAccountingPackage(close, company, options) {
    const period = `${String(close.month).padStart(2, "0")}-${close.year}`;
    const slug = company.name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");
    const rows: Cell[][] = [
      [DEMO_NOTE],
      ["Data", "Empresa", "Cliente", "Banco", "Referência", "Valor (Kz)", "Estado"],
      ...close.transactions.map((t): Cell[] => [
        formatDate(t.date),
        t.company,
        t.customer,
        BANKS[t.bank].short,
        t.reference,
        t.amount,
        STATUS_LABEL[t.status],
      ]),
    ];
    const files: Record<string, Uint8Array> = {};
    if (options.xlsx) files[`movimentos_${period}.xlsx`] = buildXlsx("Movimentos", rows);
    if (options.csv) files[`movimentos_${period}.csv`] = buildCsv(rows);
    if (options.summary) {
      files[`resumo_mensal_${period}.txt`] = textFile(
        [
          DEMO_NOTE,
          "",
          `Empresa: ${company.name} (NIF ${company.nif})`,
          `Período: ${monthName(close.month)} de ${close.year}`,
          `Total recebido: ${formatKz(close.totalReceived)}`,
          `Total conciliado: ${formatKz(close.totalReconciled)}`,
          `Movimentos pendentes: ${close.pendingCount}`,
          `Diferenças identificadas: ${close.differencesCount}`,
        ].join("\r\n"),
      );
    }
    if (options.receiptsZip) {
      for (const t of close.transactions.filter((x) => x.status === "conciliado")) {
        files[`comprovativos/${t.reference}.pdf`] = buildPdf("Comprovativo de demonstração", [
          "DOCUMENTO SIMULADO - sem valor bancário",
          "",
          `Empresa: ${t.company}`,
          `Cliente: ${t.customer}`,
          `Banco: ${BANKS[t.bank].name}`,
          `Referência: ${t.reference}`,
          `Data: ${formatDateTime(t.date)}`,
          `Valor: ${formatKz(t.amount)}`,
        ]);
      }
    }
    const filename = `pacote-contabilistico_${slug}_${period}.zip`;
    downloadBytes(buildZip(files), filename, "application/zip");
    return filename;
  },

  downloadReceiptPdf(receipt) {
    const bytes = buildPdf("Comprovativo de demonstração", [
      "DOCUMENTO SIMULADO - sem valor bancário",
      "",
      `Ordenante: ${receipt.customerName}`,
      `Canal: ${receipt.channel}`,
      `Referência: ${receipt.reference}`,
      `Data: ${formatDateTime(receipt.receivedAt)}`,
      `Valor: ${formatKz(receipt.amount)}`,
      `Banco de destino: ${receipt.analysis.destinationBank}`,
    ]);
    downloadBytes(bytes, receipt.fileName, "application/pdf");
    return receipt.fileName;
  },
};
