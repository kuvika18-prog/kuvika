import { classifyExtractedPdfText } from "../_shared/document-triage.ts";

function assertEqual(actual: unknown, expected: unknown, label: string) {
  if (actual !== expected) throw new Error(`${label}: expected ${String(expected)}, got ${String(actual)}`);
}

Deno.test("comprovativo_bai.pdf with few fields is sent to forensic engine", () => {
  const result = classifyExtractedPdfText("Documento bancário recebido.", "comprovativo_bai.pdf");
  assertEqual(result.classification, "PAYMENT_PROOF", "classification");
  assertEqual(result.anchors.includes("BAI"), true, "BAI anchor");
  assertEqual(result.anchors.includes("COMPROVATIVO"), true, "COMPROVATIVO anchor");
});

Deno.test("curriculum without payment anchors is non-financial", () => {
  const result = classifyExtractedPdfText("Curriculum vitae e experiência profissional.");
  assertEqual(result.classification, "NON_FINANCIAL_DOCUMENT", "classification");
});

Deno.test("image-only PDF text extraction is inconclusive", () => {
  const result = classifyExtractedPdfText("   ");
  assertEqual(result.classification, "INCONCLUSIVE_DOCUMENT", "classification");
});

Deno.test("normalization matches accents and punctuation but not glued words", () => {
  const positive = classifyExtractedPdfText("Transferência bancária no valor de 5.000,00Kz.");
  assertEqual(positive.classification, "PAYMENT_PROOF", "punctuation and Kz");
  assertEqual(positive.anchors.includes("KZ"), true, "KZ attached to amount");
  const negative = classifyExtractedPdfText("Solução de bairro residencial.");
  assertEqual(negative.classification, "NON_FINANCIAL_DOCUMENT", "SOL and BAI must not match glued words");
});

Deno.test("operation plural is recognized as an anchor", () => {
  const result = classifyExtractedPdfText("Registo de operações bancárias pendentes.");
  assertEqual(result.classification, "PAYMENT_PROOF", "OPERACOES anchor");
});

Deno.test("AO 06 is recognized as an IBAN anchor", () => {
  const result = classifyExtractedPdfText("Dados bancários AO 06 para transferência.");
  assertEqual(result.anchors.includes("AO06"), true, "AO06 anchor");
});
