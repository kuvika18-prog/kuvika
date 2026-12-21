import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-processing-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Extraction = {
  payer_name?: string | null;
  beneficiary_name?: string | null;
  destination_iban?: string | null;
  destination_phone?: string | null;
  amount?: number | string | null;
  reference?: string | null;
  confidence?: number | null;
  legible?: boolean;
  tampering_detected?: boolean;
  whatsapp_sender_name?: string | null;
};

const clean = (value: unknown) => String(value ?? "").trim();
const normalize = (value: unknown) => clean(value).replace(/[\s.-]/g, "").toUpperCase();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: cors });

  const secret = Deno.env.get("PROCESS_RECEIPT_WEBHOOK_SECRET");
  if (!secret || req.headers.get("x-processing-secret") !== secret) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: cors });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return Response.json({ error: "Supabase server configuration is incomplete" }, { status: 500, headers: cors });
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const body = await req.json();
    const receiptId = clean(body.receipt_id);
    const extraction = (body.extraction ?? {}) as Extraction;
    if (!receiptId) return Response.json({ error: "receipt_id is required" }, { status: 400, headers: cors });

    const { data: receipt, error: receiptError } = await supabase
      .from("receipts")
      .select("id,company_id,amount,reference,status,currency_code,whatsapp_remote_jid,customer_phone,originator_phone,sender_push_name")
      .eq("id", receiptId)
      .single();
    if (receiptError || !receipt) throw new Error("Comprovativo não encontrado.");

    // Only the trusted OCR/AI pipeline may supply this extraction payload.
    const amount = Number(extraction.amount);
    const reference = clean(extraction.reference);
    const destinationIban = clean(extraction.destination_iban);
    const destinationPhone = clean(extraction.destination_phone);
    const confidence = Number(extraction.confidence ?? 0);
    const legible = extraction.legible === true;
    const tamperingDetected = extraction.tampering_detected === true;

    const reasons: string[] = [];
    if (!legible) reasons.push("Documento ilegível ou campos essenciais não reconhecidos.");
    if (tamperingDetected) reasons.push("Foram detectados sinais de possível adulteração.");
    if (!Number.isFinite(confidence) || confidence < 0.92) reasons.push("Confiança de leitura insuficiente.");
    if (!Number.isFinite(amount) || amount <= 0) reasons.push("Valor da transferência ausente ou inválido.");
    if (!reference) reasons.push("Referência da operação não identificada.");

    let destinationMatches = false;
    const { data: bankAccounts, error: bankError } = await supabase
      .from("bank_accounts")
      .select("iban,phone_number,account_type,holder_name")
      .eq("company_id", receipt.company_id)
      .eq("is_active", true);
    if (bankError) throw bankError;

    const targetIban = normalize(destinationIban);
    const targetPhone = normalize(destinationPhone);
    destinationMatches = (bankAccounts ?? []).some((account) => {
      const accountIban = normalize(account.iban);
      const accountPhone = normalize(account.phone_number);
      const targetName = normalizeName(extraction.beneficiary_name);
      const accountName = normalizeName(account.holder_name);
      if (targetIban && accountIban && targetIban === accountIban) return true;
      if (targetPhone && accountPhone && targetPhone === accountPhone) return true;
      if (!targetIban && !targetPhone && targetName && accountName && targetName === accountName) return true;
      return false;
    });
    if (!destinationMatches) reasons.push("Destinatário/IBAN ou número Multicaixa não corresponde a uma conta activa da empresa.");

    let duplicate = false;
    if (reference) {
      const { data: existing, error: duplicateError } = await supabase
        .from("receipts")
        .select("id")
        .eq("company_id", receipt.company_id)
        .eq("reference", reference)
        .neq("id", receipt.id)
        .limit(1);
      if (duplicateError) throw duplicateError;
      duplicate = (existing ?? []).length > 0;
    }
    if (duplicate) reasons.push("Referência de transferência duplicada.");

    const approved = reasons.length === 0;
    const status = approved ? "approved" : "rejected";
    const rejectionReason = approved ? null : reasons.join(" ");

    const updatePayload = {
      status,
      auto_approved: approved,
      rejection_reason: rejectionReason,
      amount,
      reference: reference || receipt.reference,
      receipt_payer_name: clean(extraction.payer_name) || null,
      whatsapp_sender_name: clean(extraction.whatsapp_sender_name) || clean(receipt.sender_push_name) || null,
      beneficiary_name: clean(extraction.beneficiary_name) || null,
      destination_iban: destinationIban || null,
      destination_phone: destinationPhone || null,
      verified_at: new Date().toISOString(),
    };

    const { error: updateError } = await supabase.from("receipts").update(updatePayload).eq("id", receipt.id);
    if (updateError) throw updateError;

    const recipient = clean(receipt.whatsapp_remote_jid || receipt.customer_phone || receipt.originator_phone);
    const sendUrl = Deno.env.get("WHATSAPP_SEND_URL");
    const apiToken = Deno.env.get("WHATSAPP_API_TOKEN");
    let whatsappStatus = "failed";
    let whatsappError: string | null = null;
    let whatsappSentAt: string | null = null;

    const amountLabel = Number.isFinite(amount)
      ? new Intl.NumberFormat("pt-AO", { maximumFractionDigits: 2 }).format(amount) + " Kz"
      : "valor não identificado";
    const text = approved
      ? `Kuvika: o seu comprovativo de ${amountLabel} foi aprovado pela empresa. Obrigado.`
      : `Kuvika: o seu comprovativo de ${amountLabel} foi recusado. Motivo: ${rejectionReason}`;

    if (!recipient) {
      whatsappError = "Não existe número/JID do remetente associado ao comprovativo.";
    } else if (!sendUrl || !apiToken) {
      whatsappError = "WHATSAPP_SEND_URL/WHATSAPP_API_TOKEN não configurados.";
    } else {
      try {
        const response = await fetch(sendUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiToken}` },
          body: JSON.stringify({ to: recipient, text, receipt_id: receipt.id }),
        });
        if (!response.ok) throw new Error(`WhatsApp API respondeu HTTP ${response.status}: ${(await response.text()).slice(0, 500)}`);
        whatsappStatus = "sent";
        whatsappSentAt = new Date().toISOString();
      } catch (error) {
        whatsappError = error instanceof Error ? error.message : "Falha desconhecida no envio WhatsApp.";
      }
    }

    const { error: replyUpdateError } = await supabase.from("receipts").update({
      whatsapp_reply_status: whatsappStatus,
      whatsapp_reply_error: whatsappError,
      whatsapp_replied_at: whatsappSentAt,
    }).eq("id", receipt.id);
    if (replyUpdateError) throw replyUpdateError;

    return Response.json({
      receipt_id: receipt.id,
      status,
      auto_approved: approved,
      rejection_reason: rejectionReason,
      receipt_payer_name: updatePayload.receipt_payer_name,
      whatsapp_sender_name: updatePayload.whatsapp_sender_name,
      whatsapp_status: whatsappStatus,
      whatsapp_error: whatsappError,
    }, { headers: cors });
  } catch (error) {
    console.error("[process-receipt]", error);
    return Response.json({ error: error instanceof Error ? error.message : "Processing failed" }, { status: 500, headers: cors });
  }
});
