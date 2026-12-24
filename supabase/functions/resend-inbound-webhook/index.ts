import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import pdfParse from "npm:pdf-parse@1.1.1";
import { Buffer } from "node:buffer";
import { classifyExtractedPdfText, type TriageResult } from "../_shared/document-triage.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const RESEND_WEBHOOK_SECRET = Deno.env.get("RESEND_WEBHOOK_SECRET") ?? "";
const BUCKET = "kuvika-receipts";
const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;
const MAX_PDF_ATTACHMENTS = 20;

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
const SIGNATURE_TOLERANCE_SECONDS = 300;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !RESEND_API_KEY) {
  throw new Error("Missing required inbound webhook environment variables: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or RESEND_API_KEY.");
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type ResendAttachment = {
  id?: string;
  filename?: string;
  content_type?: string;
  download_url?: string;
  size?: number;
};

type ResendEvent = {
  type?: string;
  created_at?: string;
  data?: {
    email_id?: string;
    created_at?: string;
    from?: string;
    to?: string[] | string;
    subject?: string;
    attachments?: ResendAttachment[];
  };
};

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const output = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) output[i] = binary.charCodeAt(i);
  return output;
}

function encodeBase64(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i += 1) {
    difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return difference === 0;
}

async function verifyResendSignature(request: Request, rawBody: string): Promise<boolean> {
  const messageId = request.headers.get("svix-id");
  const timestamp = request.headers.get("svix-timestamp");
  const signatureHeader = request.headers.get("svix-signature");

  if (!messageId || !timestamp || !signatureHeader) return false;

  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds)) return false;
  if (Math.abs(Date.now() / 1000 - timestampSeconds) > SIGNATURE_TOLERANCE_SECONDS) return false;

  const encodedSecret = RESEND_WEBHOOK_SECRET.startsWith("whsec_")
    ? RESEND_WEBHOOK_SECRET.slice("whsec_".length)
    : RESEND_WEBHOOK_SECRET;

  let secretBytes: Uint8Array;
  try {
    secretBytes = decodeBase64(encodedSecret);
  } catch {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signedPayload = new TextEncoder().encode(`${messageId}.${timestamp}.${rawBody}`);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, signedPayload));
  const expected = encodeBase64(digest);

  return signatureHeader.split(" ").some((part) => {
    const [version, signature] = part.split(",", 2);
    return version === "v1" && !!signature && constantTimeEqual(signature, expected);
  });
}

function extractEmailAddress(value: string): string | null {
  const bracketed = value.match(/<([^<>\s]+@[^<>\s]+)>/);
  const candidate = (bracketed?.[1] ?? value).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) ? candidate : null;
}

function getRecipientAddresses(value: string[] | string | undefined): string[] {
  const entries = Array.isArray(value) ? value : value ? [value] : [];
  return [...new Set(entries.map(extractEmailAddress).filter((item): item is string => !!item))];
}

function isGoogleForwardingSubject(subject: string): boolean {
  return /gmail.{0,160}(?:forward(?:ing)?|encaminhamento|encaminhar)|(?:forward(?:ing)?|encaminhamento|encaminhar).{0,160}gmail|confirma(?:ç|c)ão.{0,80}encaminhamento/i.test(subject);
}

function safeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 100);
}

function isHandledStatus(status: string): boolean {
  return ["queued", "processing", "approved", "rejected", "duplicate", "quota_exceeded", "review_required", "ignored_non_financial", "inconclusive"].includes(status);
}

async function updateAttachmentFailure(
  companyId: string,
  emailId: string,
  attachmentId: string,
  index: number,
  filename: string,
  error: unknown,
  filePath: string | null,
): Promise<void> {
  const message = error instanceof Error ? error.message : "Unknown attachment ingestion error";
  const { error: updateError } = await supabase.from("inbound_email_attachments").upsert({
    company_id: companyId,
    email_id: emailId,
    attachment_id: attachmentId,
    attachment_index: index,
    file_name: filename.slice(0, 255),
    content_type: "application/pdf",
    ...(filePath ? { file_path: filePath } : {}),
    processing_status: "failed",
    last_error: message.slice(0, 1000),
  }, { onConflict: "email_id,attachment_id" });
  if (updateError) throw new Error(`Could not persist attachment failure: ${updateError.message}`);
}


async function classifyPdfBeforeStorage(
  bytes: Uint8Array,
  fileName = "",
  subject = "",
): Promise<TriageResult> {
  if (bytes.length < 5 || new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") {
    return {
      classification: "INCONCLUSIVE_DOCUMENT",
      reason: "O ficheiro não tem uma assinatura PDF válida.",
      anchors: [],
    };
  }
  try {
    const parsed = await pdfParse(Buffer.from(bytes));
    return classifyExtractedPdfText(parsed.text ?? "", fileName, subject);
  } catch (error) {
    const message = error instanceof Error ? error.message : "PDF extraction failed";
    return {
      classification: "INCONCLUSIVE_DOCUMENT",
      reason: /password|encrypted|encryption/i.test(message)
        ? "PDF protegido por palavra-passe."
        : "PDF corrompido ou impossível de extrair.",
      anchors: [],
    };
  }
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&#x3d;/gi, "=")
    .replace(/&#61;/gi, "=")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function findGoogleForwardingConfirmationLink(html: string, text: string): string | null {
  const htmlLinks = [...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1]);
  const textLinks = text.match(/https:\/\/[^\s<>"']+/gi) ?? [];
  for (const candidate of [...htmlLinks, ...textLinks]) {
    try {
      const url = new URL(decodeHtmlEntities(candidate).trim().replace(/[),.;]+$/, ""));
      if (url.protocol === "https:" && ["mail.google.com", "mail-settings.google.com"].includes(url.hostname)) {
        return url.toString();
      }
    } catch {
      // Ignore malformed or non-URL content from the untrusted email.
    }
  }
  return null;
}

async function captureGoogleForwardingConfirmation(
  emailId: string,
  companyId: string,
  recipientAddress: string,
): Promise<boolean> {
  const response = await fetch(
    `https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`,
    { headers: { Authorization: `Bearer ${RESEND_API_KEY}` } },
  );
  if (!response.ok) throw new Error(`Resend received-email retrieval failed with HTTP ${response.status}`);
  const email = await response.json() as {
    from?: string;
    to?: string[];
    subject?: string;
    html?: string | null;
    text?: string | null;
    headers?: Record<string, string | string[]>;
  };
  const sender = email.from ? extractEmailAddress(email.from) : null;
  const subject = email.subject ?? "";
  const authResults = Object.entries(email.headers ?? {})
    .filter(([name]) => name.toLowerCase() === "authentication-results")
    .map(([, value]) => String(value))
    .join(" ");
  const authenticatedGoogleSender = /dkim=pass/i.test(authResults) && /google[.]com/i.test(authResults);
  if (
    !sender ||
    !["forwarding-noreply@google.com", "forwarding-noreply@googlemail.com"].includes(sender) ||
    !isGoogleForwardingSubject(subject) ||
    !authenticatedGoogleSender
  ) return false;

  const recipients = getRecipientAddresses(email.to);
  if (!recipients.includes(recipientAddress)) return false;

  const confirmationUrl = findGoogleForwardingConfirmationLink(email.html ?? "", email.text ?? "");
  if (!confirmationUrl) return false;

  const { error } = await supabase.from("inbound_email_forwarding_verifications").upsert({
    company_id: companyId,
    email_id: emailId,
    provider: "google",
    sender_email: sender,
    email_subject: subject.slice(0, 998),
    confirmation_url: confirmationUrl,
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  }, { onConflict: "email_id" });
  if (error) throw new Error(`Could not store Google forwarding confirmation: ${error.message}`);
  return true;
}

async function handleReceivedEmail(request: Request): Promise<Response> {
  if (!RESEND_WEBHOOK_SECRET) {
    return new Response("Webhook signing secret is not configured", { status: 503 });
  }
  const rawBody = await request.text();
  const verified = await verifyResendSignature(request, rawBody);
  if (!verified) return new Response("Invalid webhook signature", { status: 401 });

  let event: ResendEvent;
  try {
    event = JSON.parse(rawBody) as ResendEvent;
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  if (event.type !== "email.received") return new Response("Ignored", { status: 200 });

  const emailId = event.data?.email_id?.trim();
  if (!emailId) return new Response("Missing email_id", { status: 400 });

  const senderEmail = event.data?.from ? extractEmailAddress(event.data.from) : null;
  const recipients = getRecipientAddresses(event.data?.to);
  if (recipients.length === 0) {
    console.warn("[inbound-email] Event has no parseable recipient", { emailId });
    return new Response("Accepted without a routable recipient", { status: 200 });
  }

  const aliasParts = recipients
    .filter((address) => address.endsWith("@docs.kuvika.online"))
    .map((address) => address.slice(0, address.indexOf("@")).toLowerCase())
    .filter((localPart) => !/^receber-[0-9a-f]{32}$/.test(localPart));

  // Priority 1: resolve the human-readable alias against companies.
  const { data: aliasCompanies, error: aliasError } = aliasParts.length
    ? await supabase.from("companies").select("id,inbound_email_alias").in("inbound_email_alias", aliasParts)
    : { data: [], error: null };
  if (aliasError) throw new Error(`Company alias lookup failed: ${aliasError.message}`);

  const aliasCompanyIds = [...new Set((aliasCompanies ?? []).map((row) => row.id as string))];
  const { data: aliasIntegrations, error: aliasIntegrationError } = aliasCompanyIds.length
    ? await supabase.from("company_email_integrations")
        .select("company_id,inbound_email_address,integration_status")
        .in("company_id", aliasCompanyIds)
    : { data: [], error: null };
  if (aliasIntegrationError) throw new Error(`Company alias integration lookup failed: ${aliasIntegrationError.message}`);

  // Priority 2: keep exact legacy UUID recipient lookup during the compatibility window.
  const legacyCompanyIds = recipients
    .filter((address) => /^receber-[0-9a-f]{32}@docs\.kuvika\.online$/.test(address))
    .map((address) => {
      const hex = address.slice("receber-".length, address.indexOf("@"));
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    });
  const { data: legacyIntegrations, error: legacyError } = legacyCompanyIds.length
    ? await supabase.from("company_email_integrations")
        .select("company_id,inbound_email_address,integration_status")
        .in("company_id", legacyCompanyIds)
    : { data: [], error: null };
  if (legacyError) throw new Error(`Legacy company lookup failed: ${legacyError.message}`);

  const integrations = aliasCompanyIds.length ? (aliasIntegrations ?? []) : (legacyIntegrations ?? []);
  const matchedCompanies = [...new Set(integrations.map((row) => row.company_id as string))];
  const receivedAt = event.data?.created_at ?? event.created_at ?? new Date().toISOString();
  const svixId = request.headers.get("svix-id");

  if (matchedCompanies.length !== 1) {
    const { error: logError } = await supabase.from("inbound_email_logs").upsert({
      company_id: null,
      email_id: emailId,
      svix_id: svixId,
      recipient_address: recipients.join(",").slice(0, 1000),
      sender_email: senderEmail,
      email_subject: (event.data?.subject ?? "").slice(0, 998),
      processing_status: "rejected",
      last_error: matchedCompanies.length === 0
        ? "No Kuvika inbound address matched the recipient."
        : "Ambiguous inbound recipient mapped to more than one company.",
      received_at: receivedAt,
    }, { onConflict: "email_id" });
    if (logError) throw new Error(`Could not log unroutable email: ${logError.message}`);
    return new Response("Accepted; recipient not mapped", { status: 200 });
  }

  const companyId = matchedCompanies[0];
  const matchedIntegration = (integrations ?? []).find((row) => row.company_id === companyId);
  const recipientAddress = recipients.find((address) =>
    (integrations ?? []).some((row) => row.company_id === companyId && row.inbound_email_address === address)
  ) ?? recipients.find((address) => aliasParts.includes(address.split("@")[0])) ?? recipients[0];

  // Google forwarding verification messages must be captured for both active and
  // paused integrations. The capture routine independently validates Google's sender,
  // DKIM authentication, recipient and confirmation URL before storing anything.
  const isGoogleForwardingCandidate = !!senderEmail
    && ["forwarding-noreply@google.com", "forwarding-noreply@googlemail.com"].includes(senderEmail)
    && isGoogleForwardingSubject(event.data?.subject ?? "");

  if (isGoogleForwardingCandidate) {
    const captured = await captureGoogleForwardingConfirmation(emailId, companyId, recipientAddress);
    if (captured) {
      return new Response("Google forwarding confirmation is ready for the company administrator", { status: 200 });
    }
  }

  // Paused addresses still accept only a manually confirmed Google verification link.
  // No attachment processing, storage upload, or automatic link execution occurs.
  if (matchedIntegration?.integration_status !== "active") {
    return new Response("Paused address; non-verification email ignored", { status: 200 });
  }

  const { data: existingLog, error: existingLogError } = await supabase
    .from("inbound_email_logs")
    .select("processing_status")
    .eq("email_id", emailId)
    .maybeSingle();
  if (existingLogError) throw new Error(`Could not check webhook idempotency: ${existingLogError.message}`);
  if (existingLog?.processing_status === "processed" || existingLog?.processing_status === "no_pdf") {
    return new Response("Already processed", { status: 200 });
  }

  const { error: logUpsertError } = await supabase.from("inbound_email_logs").upsert({
    company_id: companyId,
    email_id: emailId,
    svix_id: svixId,
    recipient_address: recipientAddress,
    sender_email: senderEmail,
    email_subject: (event.data?.subject ?? "").slice(0, 998),
    processing_status: "processing",
    received_at: receivedAt,
    updated_at: new Date().toISOString(),
  }, { onConflict: "email_id" });
  if (logUpsertError) throw new Error(`Could not create inbound email log: ${logUpsertError.message}`);

  const attachmentResponse = await fetch(
    `https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}/attachments`,
    { headers: { Authorization: `Bearer ${RESEND_API_KEY}` } },
  );
  if (!attachmentResponse.ok) {
    throw new Error(`Resend attachment listing failed with HTTP ${attachmentResponse.status}`);
  }

  const attachmentPayload = await attachmentResponse.json() as { data?: ResendAttachment[] };
  const pdfs = (attachmentPayload.data ?? []).filter((attachment) =>
    (attachment.content_type ?? "").toLowerCase() === "application/pdf"
  );

  if (pdfs.length === 0) {
    const { error: noPdfError } = await supabase.from("inbound_email_logs").update({
      processing_status: "no_pdf",
      pdf_found_count: 0,
      processed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("email_id", emailId);
    if (noPdfError) throw new Error(`Could not finalize no-PDF email: ${noPdfError.message}`);
    return new Response("No PDF attachments", { status: 200 });
  }

  if (pdfs.length > MAX_PDF_ATTACHMENTS) {
    const { error: limitError } = await supabase.from("inbound_email_logs").update({
      processing_status: "rejected",
      pdf_found_count: pdfs.length,
      last_error: `Email exceeded the maximum of ${MAX_PDF_ATTACHMENTS} PDF attachments.`,
      processed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("email_id", emailId);
    if (limitError) throw new Error(`Could not log attachment-count limit: ${limitError.message}`);
    return new Response("Too many PDF attachments", { status: 200 });
  }

  const { data: existingAttachments, error: existingAttachmentsError } = await supabase
    .from("inbound_email_attachments")
    .select("attachment_id,processing_status")
    .eq("email_id", emailId);
  if (existingAttachmentsError) throw new Error(`Could not inspect attachment idempotency: ${existingAttachmentsError.message}`);

  const known = new Map((existingAttachments ?? []).map((row) => [row.attachment_id, row.processing_status]));
  let queuedCount = 0;
  let failedCount = 0;

  for (const [zeroIndex, attachment] of pdfs.entries()) {
    const index = zeroIndex + 1;
    const attachmentId = attachment.id?.trim() || `missing-${index}`;
    const filename = (attachment.filename || `comprovativo-${index}.pdf`).slice(0, 255);
    const previousStatus = known.get(attachmentId);
    if (previousStatus && isHandledStatus(previousStatus)) {
      queuedCount += 1;
      continue;
    }

    let storedPath: string | null = null;
    try {
      if (!attachment.id || !attachment.download_url) {
        throw new Error("Resend did not provide attachment id or download_url.");
      }

      const downloadUrl = new URL(attachment.download_url);
      if (downloadUrl.protocol !== "https:" || downloadUrl.hostname !== "cdn.resend.app") {
        throw new Error("Attachment download URL host is not an approved Resend CDN host.");
      }

      const downloadResponse = await fetch(downloadUrl.toString());
      if (!downloadResponse.ok) throw new Error(`Attachment download failed with HTTP ${downloadResponse.status}`);

      const advertisedSize = Number(downloadResponse.headers.get("content-length") ?? attachment.size ?? 0);
      if (advertisedSize > MAX_ATTACHMENT_BYTES) throw new Error("PDF exceeds the 3 MB processing limit.");

      const bytes = new Uint8Array(await downloadResponse.arrayBuffer());
      if (bytes.length === 0 || bytes.length > MAX_ATTACHMENT_BYTES) {
        throw new Error("PDF is empty or exceeds the 3 MB processing limit.");
      }

      // Classify from memory before touching permanent Storage.
      const fileSha256 = await sha256Hex(bytes);
      const triage = await classifyPdfBeforeStorage(bytes, filename, event.data?.subject ?? "");
      if (triage.classification !== "PAYMENT_PROOF") {
        const triageStatus = triage.classification === "NON_FINANCIAL_DOCUMENT"
          ? "ignored_non_financial"
          : "inconclusive";
        const { error: triageUpsertError } = await supabase.from("inbound_email_attachments").upsert({
          company_id: companyId,
          email_id: emailId,
          attachment_id: attachment.id,
          attachment_index: index,
          file_name: filename,
          content_type: "application/pdf",
          file_path: null,
          processing_status: triageStatus,
          last_error: triage.classification === "INCONCLUSIVE_DOCUMENT" ? triage.reason.slice(0, 1000) : null,
          triage_classification: triage.classification,
          triage_reason: triage.reason,
          triage_anchors: triage.anchors,
          file_sha256: fileSha256,
          updated_at: new Date().toISOString(),
        }, { onConflict: "email_id,attachment_id" });
        if (triageUpsertError) throw new Error(`Could not persist PDF triage result: ${triageUpsertError.message}`);
        queuedCount += 1;
        console.info("[inbound-email] PDF triaged without permanent Storage upload", {
          emailId, attachmentId, classification: triage.classification, reason: triage.reason,
        });
        continue;
      }

      const timestamp = Number.isFinite(Date.parse(receivedAt)) ? Date.parse(receivedAt) : Date.now();
      const safeEmailId = safeSegment(emailId);
      const safeAttachmentId = safeSegment(attachment.id);
      const storagePath = `${companyId}/email-inbox/${safeEmailId}/${String(index).padStart(2, "0")}_${timestamp}_${safeAttachmentId}.pdf`;
      storedPath = storagePath;

      const { error: attachmentUpsertError } = await supabase.from("inbound_email_attachments").upsert({
        company_id: companyId,
        email_id: emailId,
        attachment_id: attachment.id,
        attachment_index: index,
        file_name: filename,
        content_type: "application/pdf",
        file_path: storagePath,
        processing_status: "ingesting",
        last_error: null,
        triage_classification: triage.classification,
        triage_reason: triage.reason,
        triage_anchors: triage.anchors,
        file_sha256: fileSha256,
        updated_at: new Date().toISOString(),
      }, { onConflict: "email_id,attachment_id" });
      if (attachmentUpsertError) throw new Error(`Could not persist attachment metadata: ${attachmentUpsertError.message}`);

      const { error: uploadError } = await supabase.storage.from(BUCKET).upload(storagePath, bytes, {
        contentType: "application/pdf",
        upsert: true,
        cacheControl: "3600",
      });
      if (uploadError) throw new Error(`Private Storage upload failed: ${uploadError.message}`);

      const { data: jobId, error: enqueueError } = await supabase.rpc("enqueue_email_receipt_processing_job", {
        p_company_id: companyId,
        p_email_id: emailId,
        p_attachment_id: attachment.id,
        p_sender_email: senderEmail,
        p_email_subject: event.data?.subject ?? "",
        p_file_name: filename,
        p_received_at: receivedAt,
        p_storage_path: storagePath,
      });
      if (enqueueError || !jobId) {
        throw new Error(`Could not enqueue PDF worker job: ${enqueueError?.message ?? "job id missing"}`);
      }

      queuedCount += 1;
    } catch (error) {
      failedCount += 1;
      await updateAttachmentFailure(companyId, emailId, attachmentId, index, filename, error, storedPath);
      console.error("[inbound-email] PDF attachment ingestion failed", {
        emailId, attachmentId, index,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const { error: finalizeError } = await supabase.from("inbound_email_logs").update({
    pdf_found_count: pdfs.length,
    updated_at: new Date().toISOString(),
  }).eq("email_id", emailId);
  if (finalizeError) throw new Error(`Could not finalize inbound email log: ${finalizeError.message}`);

  return new Response(JSON.stringify({
    accepted: true,
    email_id: emailId,
    pdf_found: pdfs.length,
    queued: queuedCount,
    failed: failedCount,
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "content-type, svix-id, svix-timestamp, svix-signature",
      },
    });
  }

  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

  try {
    return await handleReceivedEmail(request);
  } catch (error) {
    console.error("[inbound-email] Webhook processing failed", error);
    return new Response("Temporary inbound processing failure", { status: 500 });
  }
});
