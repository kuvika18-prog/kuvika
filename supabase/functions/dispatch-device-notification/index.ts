import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const base64url = (input: Uint8Array | string) => {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
};

async function createGoogleAccessToken(serviceAccount: {
  client_email: string;
  private_key: string;
  token_uri?: string;
}) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: serviceAccount.token_uri || "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${claim}`;
  const pem = serviceAccount.private_key
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s/g, "");
  const der = Uint8Array.from(atob(pem), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned),
  ));
  const assertion = `${unsigned}.${base64url(signature)}`;
  const response = await fetch(serviceAccount.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) throw new Error(`Google OAuth falhou: HTTP ${response.status}`);
  const data = await response.json();
  return String(data.access_token);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: cors });

  const webhookSecret = Deno.env.get("NOTIFICATION_WEBHOOK_SECRET");
  if (!webhookSecret || req.headers.get("x-notification-secret") !== webhookSecret) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: cors });
  }

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const rawAccount = Deno.env.get("FCM_SERVICE_ACCOUNT_JSON");
    if (!url || !serviceKey || !rawAccount) throw new Error("Faltam SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY ou FCM_SERVICE_ACCOUNT_JSON.");

    const event = await req.json();
    const notificationId = String(event.record?.id ?? event.id ?? "");
    if (!notificationId) return Response.json({ error: "notification id is required" }, { status: 400, headers: cors });

    const account = JSON.parse(rawAccount);
    const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: notification, error } = await supabase
      .from("device_notifications")
      .select("id,company_id,user_id,receipt_id,type,title,message,amount,currency_code,sound,delivery_status,delivery_attempts")
      .eq("id", notificationId)
      .single();
    if (error || !notification) throw new Error("Notificação não encontrada.");

    if (notification.delivery_status === "sent") {
      return Response.json({ ok: true, skipped: "already_sent" }, { headers: cors });
    }

    const { data: devices, error: deviceError } = await supabase
      .from("kuvika_devices")
      .select("id,fcm_token")
      .eq("company_id", notification.company_id)
      .eq("user_id", notification.user_id)
      .eq("is_active", true)
      .eq("notification_permission", true)
      .not("fcm_token", "is", null);
    if (deviceError) throw deviceError;

    const tokens = [...new Set((devices ?? []).map((device) => String(device.fcm_token ?? "").trim()).filter(Boolean))];
    if (!tokens.length) {
      await supabase.from("device_notifications").update({
        delivery_status: "no_device",
        delivery_attempts: Number(notification.delivery_attempts ?? 0) + 1,
        delivery_error: "Nenhum dispositivo activo com token FCM e permissão de notificações.",
      }).eq("id", notification.id);
      return Response.json({ ok: true, delivery_status: "no_device" }, { headers: cors });
    }

    await supabase.from("device_notifications").update({
      delivery_status: "processing",
      delivery_attempts: Number(notification.delivery_attempts ?? 0) + 1,
      delivery_error: null,
    }).eq("id", notification.id);

    const accessToken = await createGoogleAccessToken(account);
    const projectId = String(account.project_id ?? "");
    if (!projectId) throw new Error("O JSON da conta de serviço Firebase não contém project_id.");

    const channelId = notification.type === "approved" ? "receipt-approved" : "receipt-rejected";
    const sound = notification.type === "approved" ? "cash_register" : "alert";
    const data = {
      type: String(notification.type),
      receipt_id: String(notification.receipt_id),
      amount: String(notification.amount ?? 0),
      currency_code: String(notification.currency_code ?? "AOA"),
      sound,
    };

    const results = await Promise.all(tokens.map(async (token) => {
      const response = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: notification.title, body: notification.message },
            data,
            android: {
              priority: "HIGH",
              notification: { channel_id: channelId, sound, default_vibrate_timings: true },
            },
            apns: {
              payload: { aps: { sound: `${sound}.caf`, contentAvailable: true } },
            },
          },
        }),
      });
      const responseBody = await response.text();
      return { ok: response.ok, error: response.ok ? null : responseBody.slice(0, 500) };
    }));

    const failures = results.filter((result) => !result.ok);
    const deliveryStatus = failures.length === results.length ? "failed" : "sent";
    const deliveryError = failures.length ? failures.map((failure) => failure.error).join(" | ").slice(0, 1500) : null;
    const { error: saveError } = await supabase.from("device_notifications").update({
      delivery_status: deliveryStatus,
      delivery_error: deliveryError,
      sent_at: deliveryStatus === "sent" ? new Date().toISOString() : null,
    }).eq("id", notification.id);
    if (saveError) throw saveError;

    return Response.json({
      ok: deliveryStatus === "sent",
      delivery_status: deliveryStatus,
      devices: tokens.length,
      accepted: results.length - failures.length,
      failed: failures.length,
    }, { headers: cors });
  } catch (error) {
    console.error("[dispatch-device-notification]", error);
    return Response.json({ error: error instanceof Error ? error.message : "FCM delivery failed" }, { status: 500, headers: cors });
  }
});
