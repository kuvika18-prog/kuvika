export type TriageClassification = "PAYMENT_PROOF" | "NON_FINANCIAL_DOCUMENT" | "INCONCLUSIVE_DOCUMENT";
export type TriageResult = {
  classification: TriageClassification;
  reason: string;
  anchors: string[];
};

function normalizeDocumentText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/([A-Z])([0-9])/g, "$1 $2")
    .replace(/([0-9])([A-Z])/g, "$1 $2")
    .trim().replace(/\s+/g, " ");
}

const PAYMENT_ANCHORS: Array<[string, RegExp]> = [
  ["BAI", /(?:^|\s)BAI(?:$|\s)/],
  ["BFA", /(?:^|\s)BFA(?:$|\s)/],
  ["ATLANTICO", /(?:^|\s)ATLANTICO(?:$|\s)/],
  ["BIC", /(?:^|\s)BIC(?:$|\s)/],
  ["SOL", /(?:^|\s)SOL(?:$|\s)/],
  ["MULTICAIXA", /(?:^|\s)MULTICAIXA(?:$|\s)/],
  ["EXPRESS", /(?:^|\s)EXPRESS(?:$|\s)/],
  ["EMIS", /(?:^|\s)EMIS(?:$|\s)/],
  ["IBAN", /(?:^|\s)IBAN(?:$|\s)/],
  ["AO06", /(?:^|\s)AO\s*06(?:$|\s)/],
  ["COMPROVATIVO", /(?:^|\s)COMPROVATIVOS?(?:$|\s)/],
  ["TRANSFERENCIA", /(?:^|\s)TRANSFERENCIAS?(?:$|\s)/],
  ["OPERACAO", /(?:^|\s)OPERAC(?:AO|OES)(?:$|\s)/],
  ["KZ", /(?:^|\s)KZ(?:$|\s)/],
  ["AKZ", /(?:^|\s)AKZ(?:$|\s)/],
];

export function classifyExtractedPdfText(
  textValue: string,
  fileName = "",
  subject = "",
): TriageResult {
  const extractedText = String(textValue ?? "");
  if (extractedText.trim().length < 15) {
    return {
      classification: "INCONCLUSIVE_DOCUMENT",
      reason: "PDF sem camada de texto suficiente; requer revisão manual.",
      anchors: [],
    };
  }

  const normalized = normalizeDocumentText(
    [extractedText, fileName, subject].filter(Boolean).join(" "),
  );
  const anchors = PAYMENT_ANCHORS
    .filter(([, pattern]) => pattern.test(normalized))
    .map(([name]) => name);

  if (anchors.length > 0) {
    return {
      classification: "PAYMENT_PROOF",
      reason: "Foram encontradas âncoras de pagamento; encaminhado obrigatoriamente para o Motor Forense.",
      anchors,
    };
  }

  return {
    classification: "NON_FINANCIAL_DOCUMENT",
    reason: "Não foram encontradas âncoras de pagamento no conteúdo, nome do ficheiro ou assunto.",
    anchors: [],
  };
}
