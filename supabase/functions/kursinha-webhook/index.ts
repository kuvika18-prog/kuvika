import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

const encoder = new TextEncoder();
const APP_URL = "https://kuvika.online";

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, "0")).join("");
}
function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}
async function verifySignature(rawBody: string, header: string | null, secret: string): Promise<boolean> {
  if (!header?.startsWith("sha256=")) return false;
  const received = header.slice(7).trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(received)) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return constantTimeEqual(toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody))), received);
}
function getPlanCode(data: Record<string, any>): string {
  const raw = String(data.plan_slug ?? data.product?.slug ?? data.product?.code ?? "").toLowerCase().trim().replaceAll(" ", "_");
  const aliases: Record<string, string> = {
    basico: "empresa_basico", basic: "empresa_basico", empresa_basico: "empresa_basico",
    pro: data.buyer?.role === "contabilista" ? "accountant_pro" : "empresa_pro",
    empresa_pro: "empresa_pro", premium: "empresa_premium", empresa_premium: "empresa_premium",
    gabinete_pro: "accountant_pro", accountant_pro: "accountant_pro",
  };
  return aliases[raw] ?? raw;
}
function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
function planEmailHtml(name: string, planCode: string, planName: string, amount: string, actionUrl: string, needsSetup: boolean): string {
  const firstName = escapeHtml(name.trim().split(/\s+/)[0] || "Cliente");
  const safePlanName = escapeHtml(planName);
  const safeAmount = escapeHtml(amount);
  const safeActionUrl = escapeHtml(actionUrl);
  const cta = needsSetup ? "Confirmar e-mail, criar senha e aceder ao Painel Kuvika" : "Aceder ao Painel Kuvika";
  const highlights: Record<string, string[]> = {
    empresa_basico: ["Até 150 comprovativos por mês", "Auditoria forense de PDFs e alertas de compensação", "Um número de WhatsApp e categorias padrão"],
    empresa_pro: ["Até 500 comprovativos por mês e dois números de WhatsApp", "Categorias personalizadas e planilha viva", "Exportação CSV/PGC e retenção provisória"],
    empresa_premium: ["Comprovativos ilimitados e múltiplas filiais", "Múltiplos WhatsApps e IBANs", "Integração e exportação Primavera/Sage"],
    accountant_pro: ["Até 20 empresas vinculadas", "Exportação ERP Primavera/Sage e Excel avançado", "Fecho fiscal, mapeamento PGC e alertas de pendências"],
  };
  const items = (highlights[planCode] ?? []).map((item) => "<li style='margin:8px 0'>" + item + "</li>").join("");
  return `<!doctype html><html lang="pt"><body style="margin:0;background:#f3f7f6;font-family:Arial,sans-serif;color:#102a43">
  <div style="max-width:620px;margin:32px auto;background:#fff;border-radius:20px;overflow:hidden">
    <div style="padding:30px 36px;background:linear-gradient(120deg,#075e54,#1267a5);color:#fff">
      <div style="font-size:13px;letter-spacing:2px;font-weight:bold">KUVIKA</div>
      <h1 style="margin:18px 0 6px;font-size:27px">Pagamento confirmado!</h1>
      <p style="margin:0;color:#e4f5f2">A sua operação está pronta para avançar.</p>
    </div>
    <div style="padding:34px 36px">
      <p>Olá, ${firstName},</p>
      <p>Confirmámos o pagamento do seu plano <strong>${safePlanName}</strong> no valor de <strong>${safeAmount} Kz/mês</strong>.</p>
      <div style="margin:24px 0;padding:18px;background:#eef8f5;border:1px solid #d2eee5;border-radius:12px">
        <div style="font-size:12px;color:#47736b">PLANO ACTIVADO</div><div style="font-size:22px;font-weight:bold;color:#075e54;margin-top:5px">${safePlanName}</div>
      </div>
      <p>${needsSetup ? "Para proteger a sua conta, confirme o seu e-mail e defina uma palavra-passe pessoal antes de entrar no painel." : "O seu plano já está activo. Pode continuar directamente para o seu painel."}</p>
      <ul style="padding-left:20px;color:#365b55">${items}</ul>
      <p style="margin:30px 0"><a href="${safeActionUrl}" style="display:inline-block;background:#087f5b;color:#fff;text-decoration:none;padding:15px 22px;border-radius:10px;font-weight:bold">${cta}</a></p>
      <p style="font-size:12px;color:#64748b">Se não reconhece esta compra, contacte o suporte Kuvika. Por segurança, não partilhe este link.</p>
    </div>
    <div style="padding:18px 36px;background:#f8fafc;color:#64748b;font-size:12px">Kuvika · Fintech &amp; Conciliação · <a href="https://kuvika.online" style="color:#087f5b">kuvika.online</a></div>
  </div></body></html>`;
}
async function sendPlanEmail(to: string, name: string, planCode: string, planName: string, amount: string, actionUrl: string, needsSetup: boolean) {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("EMAIL_FROM");
  if (!apiKey || !from) {
    console.warn("[kursinha-webhook] Email provider is not configured; activation email was not sent.");
    return false;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from, to: [to],
      subject: `Kuvika | Plano ${planName} confirmado`,
      html: planEmailHtml(name, planCode, planName, amount, actionUrl, needsSetup),
    }),
  });
  if (!response.ok) {
    console.error("[kursinha-webhook] Transactional email provider returned an error", { status: response.status });
    return false;
  }
  return true;
}

async function sendWhatsAppNotification(companyId: string, phoneNumber: string, message: string): Promise<boolean> {
  const baseUrl = Deno.env.get("KUVIKA_WHATSAPP_API_URL")?.replace(/\/$/, "");
  const token = Deno.env.get("KUVIKA_INTERNAL_API_TOKEN");
  if (!baseUrl || !token || !phoneNumber) return false;
  try {
    const response = await fetch(baseUrl + "/api/internal/whatsapp/send", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-kuvika-internal-token": token },
      body: JSON.stringify({ companyId, phoneNumber, message }),
    });
    if (!response.ok) {
      console.warn("[kursinha-webhook] WhatsApp notification could not be delivered", { status: response.status, companyId });
      return false;
    }
    return true;
  } catch {
    console.warn("[kursinha-webhook] WhatsApp API unavailable; payment activation remains successful.", { companyId });
    return false;
  }
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
  const secret = Deno.env.get("KURSINHA_WEBHOOK_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !supabaseUrl || !serviceRoleKey) {
    console.error("[kursinha-webhook] Required server secrets are not configured.");
    return new Response("Webhook is not configured", { status: 503 });
  }

  const rawBody = await request.text();
  if (!(await verifySignature(rawBody, request.headers.get("X-Webhook-Signature"), secret))) return new Response("Invalid signature", { status: 401 });

  let payload: Record<string, any>;
  try { payload = JSON.parse(rawBody); } catch { return new Response("Invalid JSON", { status: 400 }); }
  const data = payload.data ?? {};
  const event = String(payload.event ?? "");
  const email = String(data.buyer?.email ?? data.email ?? "").trim().toLowerCase();
  const saleId = String(data.saleId ?? "");
  if (!["sale.pending", "sale.approved", "sale.cancelled"].includes(event) || !saleId) return new Response("Invalid Kursinha event", { status: 400 });
  if (event === "sale.approved" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return new Response("Buyer email is required", { status: 400 });

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let createdUser = false;
  let userId: string | null = null;
  let magicLink: string | null = null;
  let needsSetup = false;
  const buyerName = String(data.buyer?.name ?? data.name ?? "").trim() || "Cliente Kuvika";
  const phone = String(data.buyer?.phone ?? data.phone ?? "").trim();
  const planCode = getPlanCode(data);\n  if (planCode) data.plan_slug = planCode;

  if (event === "sale.approved") {
    // Resolve the commercial plan before creating an Auth account. An unknown product
    // is recorded as unmatched by the SQL processor without leaving an orphaned user.
    const productId = String(data.product?.id ?? data.product_id ?? "");
    let resolvedPlan: { code: string; audience: string } | null = null;
    if (productId) {
      const { data: mappedPlan, error: mapError } = await admin.from("planos")
        .select("code,audience").eq("kursinha_product_id", productId).eq("is_active", true).maybeSingle();
      if (mapError) return new Response("Could not resolve product", { status: 500 });
      resolvedPlan = mappedPlan;
    } else if (planCode) {
      const { data: slugPlan, error: slugError } = await admin.from("planos")
        .select("code,audience").eq("code", planCode).eq("is_active", true).maybeSingle();
      if (slugError) return new Response("Could not resolve plan", { status: 500 });
      resolvedPlan = slugPlan;
    } else if (data.product?.price != null || data.amount != null) {
      const amountValue = Number(data.product?.price ?? data.amount);
      if (Number.isFinite(amountValue)) {
        const { data: amountPlans, error: amountError } = await admin.from("planos")
          .select("code,audience").in("audience", ["empresa", "contabilista"])
          .eq("is_active", true).eq("preco_mensal", amountValue).not("checkout_url", "is", null);
        if (amountError) return new Response("Could not resolve plan price", { status: 500 });
        if (amountPlans?.length === 1) resolvedPlan = amountPlans[0];
      }
    }
    if (!resolvedPlan) {
      const { data: unmatchedResult, error: unmatchedError } = await admin.rpc("kuvika_process_kursinha_event", { p_payload: payload });
      if (unmatchedError) return new Response("Could not record unmatched payment", { status: 500 });
      return Response.json({ received: true, result: unmatchedResult });
    }

    data.plan_slug = resolvedPlan.code;
    const { data: existingProfile, error: profileError } = await admin.from("profiles").select("id,role,needs_password_setup,full_name").eq("email", email).maybeSingle();
    if (profileError) {
      console.error("[kursinha-webhook] Profile lookup failed", { message: profileError.message });
      return new Response("Could not resolve buyer", { status: 500 });
    }
    if (existingProfile) {
      if (resolvedPlan.audience === "contabilista" && existingProfile.role !== "contabilista") {
        return new Response("Buyer profile does not match the accountant plan audience", { status: 409 });
      }
      if (resolvedPlan.audience === "empresa" && existingProfile.role === "contabilista") {
        return new Response("Accountant profiles cannot be activated as company owners", { status: 409 });
      }
    }
    userId = existingProfile?.id ?? null;
    needsSetup = Boolean(existingProfile?.needs_password_setup);

    if (!userId) {
      const isAccountant = resolvedPlan.audience === "contabilista";
      const metadata = isAccountant
        ? { full_name: buyerName, phone, role: "contabilista", professional_name: buyerName, professional_phone: phone, office: "" }
        : { full_name: buyerName, phone, role: "empresa", company_name: `Empresa de ${buyerName}`, nif: "PENDENTE", province: "Por definir", sector: "Por definir" };
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email, email_confirm: true, user_metadata: metadata,
      });
      if (createError || !created.user) {
        console.error("[kursinha-webhook] Auth user creation failed", { message: createError?.message ?? "No user returned" });
        return new Response("Could not create buyer account", { status: 500 });
      }
      userId = created.user.id;
      createdUser = true;
      needsSetup = true;
      const { error: flagError } = await admin.from("profiles").update({ needs_password_setup: true }).eq("id", userId);
      if (flagError) {
        console.error("[kursinha-webhook] Could not set password setup flag", { message: flagError.message });
        return new Response("Could not prepare buyer account", { status: 500 });
      }
    }

    if (needsSetup) {
      const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
        type: "magiclink", email,
        options: { redirectTo: `${APP_URL}/definir-senha` },
      });
      if (linkError || !linkData.properties?.action_link) {
        console.error("[kursinha-webhook] Could not generate activation link", { message: linkError?.message ?? "No action link returned" });
        return new Response("Could not generate activation link", { status: 500 });
      }
      magicLink = linkData.properties.action_link;
    }

    payload._kuvika = { ...(payload._kuvika ?? {}), user_id: userId, created_user: createdUser };
  }

  const { data: result, error } = await admin.rpc("kuvika_process_kursinha_event", { p_payload: payload });
  if (error) {
    console.error("[kursinha-webhook] Database processing failed", { event, saleId, message: error.message });
    return new Response("Could not process webhook", { status: 500 });
  }

  if (event === "sale.approved" && result?.activated) {
    const { data: plan } = await admin.from("planos").select("nome,preco_mensal").eq("code", result.plan_code).maybeSingle();
    const planName = plan?.nome ?? result.plan_code;
    const amount = String(plan?.preco_mensal ?? data.product?.price ?? "");
    const { error: profileUpdateError } = await admin.from("profiles").update({
      full_name: buyerName, phone: phone || undefined,
    }).eq("id", userId!);
    if (profileUpdateError) console.warn("[kursinha-webhook] Profile details were not fully synchronized.");
    if (needsSetup && magicLink) {
      const emailSent = await sendPlanEmail(email, buyerName, result.plan_code, planName, amount, magicLink, true);
      result.email_sent = emailSent;
    } else {
      const emailSent = await sendPlanEmail(email, existingNameFallback(buyerName), result.plan_code, planName, amount, `${APP_URL}/login`, false);
      result.email_sent = emailSent;
    }
    if (result.subject_type === "company" && result.company_id && phone) {
      result.whatsapp_notified = await sendWhatsAppNotification(
        result.company_id,
        phone,
        "Olá, " + buyerName + "! O pagamento do plano " + planName + " foi confirmado. O teu plano Kuvika está activo.",
      );
    }
  }
  return Response.json({ received: true, result });
});

function existingNameFallback(value: string): string { return value || "Cliente Kuvika"; }
