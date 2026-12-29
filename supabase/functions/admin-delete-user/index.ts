import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond({ error: "METHOD_NOT_ALLOWED" }, 405);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return respond({ error: "AUTH_REQUIRED" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond({ error: "SERVER_CONFIGURATION_ERROR" }, 500);
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const token = authorization.slice("Bearer ".length);
    const { data: authData, error: authError } = await callerClient.auth.getUser(token);
    if (authError || !authData.user) return respond({ error: "INVALID_SESSION" }, 401);
    const actorId = authData.user.id;

    const { data: actor, error: actorError } = await adminClient
      .from("profiles").select("id,role,is_active").eq("id", actorId).maybeSingle();
    if (actorError) throw actorError;
    if (actor?.role !== "super_admin" || actor.is_active !== true) {
      return respond({ error: "FORBIDDEN" }, 403);
    }

    const payload = await req.json();
    const targetUserId = String(payload?.targetUserId ?? "");
    const confirmation = String(payload?.confirmation ?? "");
    const confirmEmail = String(payload?.confirmEmail ?? "").trim().toLowerCase();
    if (!targetUserId || confirmation !== "DELETE" || !confirmEmail) {
      return respond({ error: "CONFIRMATION_REQUIRED" }, 400);
    }
    if (targetUserId === actorId) return respond({ error: "CANNOT_DELETE_CURRENT_ADMIN" }, 400);

    const { data: target, error: targetError } = await adminClient
      .from("profiles").select("id,email,role").eq("id", targetUserId).maybeSingle();
    if (targetError) throw targetError;
    if (!target) return respond({ error: "USER_NOT_FOUND" }, 404);
    if (target.role === "super_admin") return respond({ error: "CANNOT_DELETE_SUPER_ADMIN" }, 403);
    if (target.email.trim().toLowerCase() !== confirmEmail) {
      return respond({ error: "EMAIL_CONFIRMATION_MISMATCH" }, 400);
    }

    // Protect every profile foreign-key reference, not only the first set of
    // accounting tables. The referenced records must be transferred or explicitly
    // archived before a hard delete can be considered.
    const checks = [
      ["companies_owned", "companies", "owner_user_id", "id"],
      ["accountant_invites_created", "accountant_invites", "created_by", "id"],
      ["accountant_commissions", "comissoes_contabilistas", "contabilista_id", "id"],
      ["company_fiscal_profiles", "company_fiscal_profiles", "contabilista_id", "id"],
      ["accountant_entries", "contabilista_lancamentos", "contabilista_id", "id"],
      ["commission_payouts", "pagamentos_comissoes", "contabilista_id", "id"],
      ["accountant_requests", "solicitacoes_contabilista", "contabilista_id", "id"],
      ["accountant_clients", "accountant_clients", "accountant_user_id", "id"],
      ["accountant_clients_linked_by", "accountant_clients", "linked_by", "id"],
      ["monthly_closings_responsible", "monthly_closings", "accountant_user_id", "id"],
      ["accountant_transfers_recorded", "accountant_client_transfers", "changed_by", "id"],
      ["accountant_referrals", "accountant_referrals", "accountant_user_id", "id"],
      ["accountant_profile", "accountants", "profile_id", "profile_id"],
      ["company_memberships", "company_members", "user_id", "id"],
      ["company_invites_created", "company_members", "invited_by", "id"],
      ["pgc_accounts", "pgc_accounts", "accountant_user_id", "id"],
      ["pgc_classification_rules", "pgc_classification_rules", "contabilista_id", "id"],
      ["subscriptions", "subscriptions", "user_id", "id"],
      ["registered_devices", "kuvika_devices", "user_id", "id"],
      ["bank_statements_uploaded", "bank_statements", "uploaded_by", "id"],
      ["receipts_verified", "receipts", "verified_by", "id"],
      ["reconciliations_matched", "reconciliations", "matched_by_user_id", "id"],
      ["audit_logs", "audit_logs", "actor_user_id", "id"],
      ["admin_audit_logs", "admin_audit_logs", "actor_user_id", "id"],
      ["global_notices_created", "avisos_globais", "created_by", "id"],
      ["fraud_records_created", "blacklist_fraudes", "created_by", "id"],
      ["subscription_payments_reviewed", "pagamentos_assinaturas", "reviewed_by", "id"],
      ["commission_payments_registered", "pagamentos_comissoes", "registado_por", "id"],
      ["system_settings_updated", "system_settings", "updated_by", "key"],
    ] as const;

    const blockers: Record<string, number> = {};
    for (const [key, table, column, primaryKey] of checks) {
      const { count, error } = await adminClient
        .from(table)
        .select(primaryKey, { count: "exact", head: true })
        .eq(column, targetUserId);
      if (error) throw error;
      if ((count ?? 0) > 0) blockers[key] = count ?? 0;
    }
    if (Object.keys(blockers).length) {
      return respond({
        error: "USER_HAS_LINKED_BUSINESS_RECORDS",
        message: "A conta tem registos empresariais/contabilísticos que precisam de ser transferidos ou tratados antes da eliminação.",
        blockers,
      }, 409);
    }

    const { error: deleteError } = await adminClient.auth.admin.deleteUser(targetUserId);
    if (deleteError) throw deleteError;

    const { error: auditError } = await adminClient.from("admin_audit_logs").insert({
      actor_user_id: actorId,
      action: "user_hard_deleted",
      entity_type: "profile",
      entity_id: targetUserId,
      details: { target_user_id: targetUserId, target_role: target.role, confirmation_method: "typed_email_and_DELETE" },
    });
    if (auditError) {
      // The account is already deleted; surface the audit failure so it is not hidden.
      return respond({ ok: true, audit_warning: auditError.message }, 200);
    }
    return respond({ ok: true, deleted_user_id: targetUserId });
  } catch (error) {
    return respond({ error: error instanceof Error ? error.message : "DELETE_FAILED" }, 500);
  }
});
