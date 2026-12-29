import { strToU8, zipSync } from "fflate";
import { Download, FileSpreadsheet } from "lucide-react";

export type SpreadsheetReceipt = {
  id: string;
  company_id: string;
  bank_code: string | null;
  source_bank_code?: string | null;
  destination_bank_code?: string | null;
  amount: number | null;
  transaction_at: string | null;
  received_at: string;
  status: string;
  reconciliation_status: string;
  compensation_status?: string | null;
  category_id?: string | null;
  categoria_pagamento?: "produto" | "servico" | "outro" | null;
  is_organizacao?: boolean;
  originator_name: string | null;
  receipt_payer_name: string | null;
  whatsapp_sender_name: string | null;
  source?: string | null;
  sender_email?: string | null;
};

export type SpreadsheetCategory = {
  id: string;
  company_id: string;
  name: string;
  pgc_root_code: string;
  retention_enabled: boolean;
  retention_rate: number;
};

type Row = {
  id: string;
  date: string;
  time: string;
  customer: string;
  bank: string;
  category: string;
  amount: number;
  retention: number;
  net: number;
  status: string;
  companyId: string;
  categoryId: string | null;
  paymentNature: "produto" | "servico" | "outro" | null;
  isOrganization: boolean;
  source: string;
};

function safeName(value: string) {
  return value.normalize("NFKD").replace(/[^\p{L}\p{N}-]+/gu, "-").replace(/^-+|-+$/g, "").toLowerCase() || "kuvika";
}
function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function csvCell(value: unknown) {
  return '"' + String(value ?? "").replaceAll('"', '""') + '"';
}
function xmlEscape(value: unknown) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}
function excelColumn(index: number) {
  let n = index + 1, out = "";
  while (n > 0) { const remainder = (n - 1) % 26; out = String.fromCharCode(65 + remainder) + out; n = Math.floor((n - 1) / 26); }
  return out;
}
function makeXlsx(rows: Row[], headers: string[]) {
  const values = [headers, ...rows.map((row) => [
    row.date, row.time, row.customer, row.bank, row.paymentNature, row.isOrganization ? "Sim" : "Não", row.category, row.amount, row.retention, row.net, row.status, row.source,
  ])];
  const sheetRows = values.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      const ref = excelColumn(columnIndex) + (rowIndex + 1);
      return typeof value === "number" && Number.isFinite(value)
        ? '<c r="' + ref + '"><v>' + value + '</v></c>'
        : '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(value) + '</t></is></c>';
    }).join("");
    return '<row r="' + (rowIndex + 1) + '">' + cells + '</row>';
  }).join("");
  return zipSync({
    "[Content_Types].xml": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    "_rels/.rels": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    "xl/workbook.xml": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Comprovativos" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    "xl/worksheets/sheet1.xml": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + sheetRows + '</sheetData></worksheet>'),
  }, { level: 6 });
}

export function ReceiptsSpreadsheet({
  receipts, categories, month, companyName, editable = false, saving = false,
  onCategoryChange, onPaymentNatureChange = async () => undefined, onOrganizationChange = async () => undefined, onAuthorizeExport,
}: {
  receipts: SpreadsheetReceipt[];
  categories: SpreadsheetCategory[];
  month: string;
  companyName: string;
  editable?: boolean;
  saving?: boolean;
  onCategoryChange: (receiptId: string, categoryId: string | null) => Promise<void>;
  onPaymentNatureChange?: (receiptId: string, nature: "produto" | "servico" | "outro" | null) => Promise<void>;
  onOrganizationChange?: (receiptId: string, isOrganization: boolean) => Promise<void>;
  onAuthorizeExport: () => Promise<boolean>;
}) {
  const categoryMap = new Map(categories.map((category) => [category.id, category]));
  const rows: Row[] = receipts
    .filter((receipt) => receipt.status === "confirmado" || receipt.status === "aprovado")
    .map((receipt) => {
      const at = new Date(receipt.transaction_at ?? receipt.received_at);
      const category = receipt.category_id ? categoryMap.get(receipt.category_id) : undefined;
      const amount = Number(receipt.amount ?? 0);
      const paymentNature = receipt.categoria_pagamento ?? null;
      const isOrganization = receipt.is_organizacao === true;
      const retentionEligible = paymentNature === "servico" && amount > 20000 && isOrganization;
      const retention = retentionEligible ? Math.round(amount * 0.065 * 100) / 100 : 0;
      const status = receipt.reconciliation_status === "conciliado" ? "Conciliado com Extrato"
        : receipt.compensation_status === "pending_compensation" ? "Em Compensação"
          : "Confirmado";
      return {
        id: receipt.id,
        date: new Intl.DateTimeFormat("pt-AO", { timeZone: "Africa/Luanda", dateStyle: "short" }).format(at),
        time: new Intl.DateTimeFormat("pt-AO", { timeZone: "Africa/Luanda", hour: "2-digit", minute: "2-digit" }).format(at),
        customer: receipt.receipt_payer_name || receipt.originator_name || (receipt.source === "email" ? receipt.sender_email : receipt.whatsapp_sender_name) || "Não identificado",
        bank: (receipt.source_bank_code || "Origem não identificada") + " → " + (receipt.destination_bank_code || receipt.bank_code || "Destino não identificado"),
        category: category ? category.name + " / PGC " + category.pgc_root_code : "Sem categoria atribuída",
        amount, retention, net: Math.round((amount - retention) * 100) / 100, status,
        companyId: receipt.company_id, categoryId: receipt.category_id ?? null,
        paymentNature, isOrganization,
        source: receipt.source === "email" ? "E-mail" + (receipt.sender_email ? " · " + receipt.sender_email : "")
          : receipt.source === "whatsapp" ? "WhatsApp" + (receipt.whatsapp_sender_name ? " · " + receipt.whatsapp_sender_name : "")
            : "Origem não identificada",
      };
    });
  const totals = rows.reduce((sum, row) => ({
    gross: sum.gross + row.amount, retention: sum.retention + row.retention, net: sum.net + row.net,
  }), { gross: 0, retention: 0, net: 0 });
  const headers = ["Data", "Hora", "Nome do Ordenante/Cliente", "Banco Identificado (Origem → Destino)", "Natureza / Conta PGC", "Pagador é organização?", "Categoria / Conta PGC", "Valor Transferido (Kz)", "Retenção 6,5% potencial (Kz)", "Valor Líquido estimado (Kz)", "Status", "Origem / Remetente"];
  const fmt = (value: number) => new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);

  const exportCsv = async () => {
    if (!(await onAuthorizeExport())) return;
    const body = rows.map((row) => [
      row.date, row.time, row.customer, row.bank,
      row.paymentNature === "produto" ? "Produto · PGC 71" : row.paymentNature === "servico" ? "Serviço · PGC 72" : row.paymentNature === "outro" ? "Outro" : "Não classificado",
      row.isOrganization ? "Sim" : "Não", row.category, fmt(row.amount), fmt(row.retention), fmt(row.net), row.status, row.source,
    ]);
    const csv = "\uFEFF" + [headers.map(csvCell).join(";"), ...body.map((row) => row.map(csvCell).join(";"))].join("\r\n");
    download(new Blob([csv], { type: "text/csv;charset=utf-8" }), "kuvika-comprovativos-" + safeName(companyName) + "-" + month + ".csv");
  };
  const exportXlsx = async () => {
    if (!(await onAuthorizeExport())) return;
    const bytes = makeXlsx(rows, headers);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    download(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "kuvika-comprovativos-" + safeName(companyName) + "-" + month + ".xlsx");
  };

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
        <div><h2 className="font-semibold">Planilha de comprovativos validados</h2><p className="mt-1 text-xs text-slate-500">Fonte directa: comprovativos confirmados, sem depender da importação de extracto bancário.</p></div>
        <div className="flex flex-wrap gap-2">
          <button onClick={exportCsv} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold"><Download className="size-4"/> CSV</button>
          <button onClick={exportXlsx} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white"><FileSpreadsheet className="size-4"/> XLSX</button>
        </div>
      </div>
      <div className="grid gap-2 border-b bg-slate-50 p-3 sm:grid-cols-3">
        <div><p className="text-xs text-slate-500">Total bruto</p><p className="font-semibold tabular-nums">{fmt(totals.gross)} Kz</p></div>
        <div><p className="text-xs text-slate-500">Retenções / descontos estimados</p><p className="font-semibold tabular-nums">{fmt(totals.retention)} Kz</p></div>
        <div><p className="text-xs text-slate-500">Total líquido estimado</p><p className="font-semibold tabular-nums">{fmt(totals.net)} Kz</p></div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1750px] border-collapse text-xs">
          <thead className="bg-slate-100 text-left text-slate-700"><tr>{headers.map((header) => <th key={header} className="border border-slate-200 px-3 py-3 font-semibold">{header}</th>)}</tr></thead>
          <tbody>
            {rows.map((row, index) => <tr key={row.id} className={index % 2 ? "bg-slate-50" : "bg-white"}>
              <td className="border border-slate-200 px-3 py-2 tabular-nums">{row.date}</td>
              <td className="border border-slate-200 px-3 py-2 tabular-nums">{row.time}</td>
              <td className="border border-slate-200 px-3 py-2">{row.customer}</td>
              <td className="border border-slate-200 px-3 py-2">{row.bank}</td>
              <td className="border border-slate-200 px-3 py-2">{editable ? <select aria-label={"Natureza do pagamento " + row.id} disabled={saving} value={row.paymentNature ?? ""} onChange={event => void onPaymentNatureChange(row.id, (event.target.value || null) as "produto" | "servico" | "outro" | null)} className="rounded-md border border-slate-200 bg-white px-2 py-1.5"><option value="">Não classificado</option><option value="produto">Produto · PGC 71</option><option value="servico">Serviço · PGC 72</option><option value="outro">Outro</option></select> : row.paymentNature === "produto" ? "Produto · PGC 71" : row.paymentNature === "servico" ? "Serviço · PGC 72" : row.paymentNature === "outro" ? "Outro" : "Não classificado"}</td>
              <td className="border border-slate-200 px-3 py-2 text-center">{editable ? <input aria-label={"Pagador organização " + row.id} type="checkbox" disabled={saving} checked={row.isOrganization} onChange={event => void onOrganizationChange(row.id, event.target.checked)} /> : row.isOrganization ? "Sim" : "Não"}</td>
              <td className="border border-slate-200 px-3 py-2">{editable ? <select aria-label={"Categoria do comprovativo " + row.id} disabled={saving} value={row.categoryId ?? ""} onChange={event => void onCategoryChange(row.id, event.target.value || null)} className="max-w-[240px] rounded-md border border-slate-200 bg-white px-2 py-1.5"><option value="">Sem categoria atribuída</option>{categories.filter(category => category.company_id === row.companyId).map(category => <option key={category.id} value={category.id}>{category.name} / PGC {category.pgc_root_code}</option>)}</select> : row.category}</td>
              <td className="border border-slate-200 px-3 py-2 text-right tabular-nums">{fmt(row.amount)}</td>
              <td className="border border-slate-200 px-3 py-2 text-right tabular-nums">{fmt(row.retention)}</td>
              <td className="border border-slate-200 px-3 py-2 text-right tabular-nums">{fmt(row.net)}</td>
              <td className="border border-slate-200 px-3 py-2">{row.status}</td>
              <td className="border border-slate-200 px-3 py-2">{row.source}</td>
            </tr>)}
            {!rows.length && <tr><td colSpan={12} className="border border-slate-200 px-4 py-10 text-center text-slate-500">Ainda não existem comprovativos validados neste período.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="border-t px-4 py-3 text-[11px] text-slate-500">A retenção potencial de 6,5% só é estimada para pagamentos classificados como Serviço, superiores a 20.000 Kz e com ordenante marcado como organização. Não representa imposto apurado nem substitui a validação fiscal do contabilista e das exclusões legais aplicáveis.</p>
    </section>
  );
}
