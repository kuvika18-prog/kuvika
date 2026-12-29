import type {
  Accountant,
  AccountantCompany,
  AuditFeedback,
  BankCode,
  ActivityItem,
  BankAccount,
  BankStatement,
  Company,
  MonthlyClose,
  Receipt,
  ReceiptStatus,
  Reconciliation,
  Referral,
  TemplateKey,
  User,
} from "@/types";
import type {
  AccountantService,
  AuthService,
  CompanyService,
  DashboardService,
  ExportService,
  ReceiptService,
  ReconciliationService,
  WhatsAppService,
} from "./api/contracts";
import { appStore } from "@/state/app-store";
import { supabase } from "@/lib/supabase";
import type { DashboardSummary } from "./api/contracts";

type ProfileRow = {
  id: string; full_name: string; email: string; phone: string | null;
  role: "empresa" | "contabilista" | "super_admin"; professional_name: string | null;
  office: string | null; referral_code: string | null;
};
type CompanyRow = {
  id: string; trade_name: string; nif: string; email: string | null; phone: string | null;
  province: string; municipality: string | null; address: string | null; sector: string;
};

function mapProfile(row: ProfileRow): User {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone ?? "",
    roles: [row.role],
    professionalName: row.professional_name ?? undefined,
    office: row.office ?? undefined,
    referralCode: row.referral_code ?? undefined,
  };
}

function mapCompany(row: CompanyRow): Company {
  return {
    id: row.id,
    tradeName: row.trade_name,
    nif: row.nif,
    email: row.email ?? "",
    phone: row.phone ?? "",
    province: row.province,
    municipality: row.municipality ?? "",
    address: row.address ?? "",
    sector: row.sector,
  };
}

async function loadUserContext(authUser: { id: string }): Promise<User> {
  const { data: profile, error: profileError } = await supabase
    .from("profiles").select("*").eq("id", authUser.id).single();
  if (profileError) throw profileError;

  const profileRow = profile as ProfileRow & { is_active?: boolean };
  if (profileRow.is_active === false) throw new Error("Esta conta está desativada. Contacte o suporte Kuvika.");
  const user = mapProfile(profileRow);
  const { data: memberships, error: membershipError } = await supabase
    .from("company_members")
    .select("role, companies!company_members_company_id_fkey(*)")
    .eq("user_id", authUser.id)
    .eq("link_status", "ativo");
  if (membershipError) throw membershipError;

  let companyRow = (memberships ?? [])
    .map((membership: any) => membership.companies as CompanyRow | null)
    .find((company: CompanyRow | null) => Boolean(company));

  // A empresa é a fonte canónica da propriedade. Não depender exclusivamente
  // de company_members para carregar o contexto do proprietário autenticado.
  if (profileRow.role === "empresa") {
    const { data: ownedCompanies, error: ownerError } = await supabase
      .from("companies")
      .select("*")
      .eq("owner_user_id", authUser.id)
      .limit(2);
    if (ownerError) throw ownerError;
    if ((ownedCompanies ?? []).length > 1) {
      throw new Error("Esta conta é proprietária de várias empresas. É necessário seleccionar a empresa antes de continuar.");
    }
    if (ownedCompanies?.length === 1) {
      companyRow = ownedCompanies[0] as CompanyRow;
    }
  }

  const [whatsappResult, bankAccountsResult, settingsResult] = companyRow
    ? await Promise.all([
        supabase.from("whatsapp_connections").select("company_id,phone_number,status,last_connected_at,messages_received,receipts_processed").eq("company_id", companyRow.id).maybeSingle(),
        supabase.from("bank_accounts").select("*").eq("company_id", companyRow.id).order("created_at"),
        supabase.from("company_settings").select("whatsapp_templates").eq("company_id", companyRow.id).maybeSingle(),
      ])
    : [{ data: null }, { data: [] }, { data: null }];
  const connection = whatsappResult.data as any;
  const bankAccounts: BankAccount[] = (bankAccountsResult.data ?? []).map((row: any) => ({
    id: row.id, bank: row.bank_code as BankCode, holder: row.holder_name,
    iban: String(row.iban ?? "").replace(/[\\s.-]/g, "").toUpperCase(),
    accountType: row.account_type === "multicaixa_phone" ? "multicaixa_phone" : "iban",
    phoneNumber: row.phone_number ?? undefined,
    status: row.is_active ? "ativa" : "inativa",
  }));
  const templates = {
    ...appStore.getState().templates,
    ...((settingsResult.data as any)?.whatsapp_templates ?? {}),
  };

  appStore.setState({
    registeredUsers: [user],
    companies: companyRow ? { [user.id]: mapCompany(companyRow) } : {},
    bankAccounts,
    templates,
    whatsapp: connection ? {
      status: connection.status,
      phoneNumber: connection.phone_number ?? "",
      lastConnectedAt: connection.last_connected_at,
      messagesReceived: connection.messages_received ?? 0,
      receiptsProcessed: connection.receipts_processed ?? 0,
    } : {
      status: "desconectado", phoneNumber: "", lastConnectedAt: null,
      messagesReceived: 0, receiptsProcessed: 0,
    },
    session: { userId: user.id, activeRole: user.roles[0] ?? "empresa" },
    hydrated: true,
  });
  return user;
}

function currentCompanyId(): string | undefined {
  const state = appStore.getState();
  const userId = state.session?.userId;
  return userId ? state.companies[userId]?.id : undefined;
}

function toReceipt(row: any): Receipt {
  const metadata = row.metadata_analysis ?? {};
  const certificate = row.certificado_auditoria ?? {};
  const extracted = certificate.extracted ?? {};
  const findings: string[] = Array.isArray(certificate.findings) ? certificate.findings : [];
  const warnings: string[] = Array.isArray(certificate.warnings) ? certificate.warnings : [];
  const auditSignals = Array.isArray(row.sinais_auditoria) ? row.sinais_auditoria
    : Array.isArray(certificate.signals) ? certificate.signals : [];
  const auditStatus = ["aprovado", "fraude", "rejeitado", "revisao_manual", "talao_antigo"].includes(certificate.status)
    ? certificate.status as Receipt["auditStatus"] : null;
  // Keep the dashboard vocabulary stable while the database stores the forensic decision as `aprovado`.
  const status: ReceiptStatus = row.status === "aprovado" ? "confirmado"
    : row.status === "em_analise" ? "pendente"
      : row.status === "duplicate" ? "duplicate" : row.status;
  const checks: Receipt["analysis"]["checks"] = [
    ...findings.map((value: string, index: number) => ({
      id: `finding-${index}`, label: "Verificação", value, state: "ok" as const,
    })),
    ...warnings.map((value: string, index: number) => ({
      id: `warning-${index}`, label: "Atenção", value, state: "atencao" as const,
    })),
  ];
  if (certificate.status === "fraude") {
    checks.unshift({ id: "audit-status", label: "Parecer automático", value: "Revisão necessária", state: "alerta" as const });
  }
  const metadataSummary = [
    metadata.producer ? `Producer: ${metadata.producer}` : null,
    metadata.creator ? `Creator: ${metadata.creator}` : null,
    metadata.author ? `Author: ${metadata.author}` : null,
  ].filter(Boolean).join(" · ");
  const duplicate = findings.some((value) => /já consta no histórico|já foi recebido anteriormente/i.test(value));
  const bankMatched = findings.some((value) => /IBAN beneficiário conferido/i.test(value));
  return {
    id: row.id,
    receivedAt: row.received_at,
    customerName: row.customer_name ?? "Cliente não identificado",
    customerPhone: row.customer_phone ?? "",
    beneficiaryName: row.beneficiary_name ?? extracted.beneficiary_name ?? null,
    receiptPayerName: row.receipt_payer_name ?? row.originator_name ?? extracted.originator_name ?? null,
    whatsappSenderName: row.whatsapp_sender_name ?? row.sender_push_name ?? null,
    bank: (row.bank_code ?? "OUTRO") as BankCode,
    channel: certificate.bank ?? row.payment_method ?? row.bank_code ?? "Não identificado",
    method: row.payment_method ?? "outro",
    reference: row.reference ?? extracted.reference ?? "Sem referência",
    amount: row.amount == null ? 0 : Number(row.amount),
    status,
    auditStatus,
    auditSignals,
    auditFeedback: row.feedback_humano ?? null,
    reconciliationStatus: row.reconciliation_status ?? "por_conciliar",
    categoryId: row.category_id ?? null,
    paymentNature: row.categoria_pagamento ?? null,
    isOrganization: row.is_organizacao === true,
    awaitingClassification: row.aguardando_classificacao === true,
    sourceBankCode: row.source_bank_code ?? null,
    destinationBankCode: row.destination_bank_code ?? row.bank_code ?? null,
    compensationStatus: row.compensation_status ?? "unknown",
    estimatedSettlementFrom: row.estimated_settlement_from ?? null,
    estimatedSettlementUntil: row.estimated_settlement_until ?? null,
    fileName: row.file_name ?? "Comprovativo",
    fileSizeKb: Math.round(Number(row.file_size_bytes ?? 0) / 1024),
    filePath: row.file_path ?? null,
    mimeType: row.mime_type ?? null,
    analysis: {
      riskScore: row.score_autenticidade ?? certificate.score ?? row.fraud_score ?? null,
      signals: auditSignals,
      feedbackHumano: row.feedback_humano ?? null,
      sha256: row.file_sha256 ?? "Ainda não calculado",
      pdfProducer: metadata.producer ?? "Não identificado",
      pdfMetadata: metadataSummary || "Metadados não disponíveis",
      createdAt: metadata.creation_date ?? "",
      modifiedAt: metadata.modification_date ?? "",
      destinationIban: row.destination_iban ?? extracted.destination_iban ?? "",
      destinationBank: certificate.bank ?? row.bank_code ?? "",
      duplicateCheck: duplicate ? "Duplicado identificado" : "Sem duplicado encontrado",
      bankMatch: bankMatched ? "IBAN conferido" : "Pendente de confirmação",
      checks,
      stages: [
        { label: "Filtro documental", at: certificate.checked_at ?? row.received_at, state: "concluido" as const },
        { label: "Extração e auditoria", at: certificate.checked_at ?? row.received_at, state: "concluido" as const },
      ],
    },
  };
}

function requireCompany(): string {
  const id = currentCompanyId();
  if (!id) throw new Error("Esta conta ainda não tem uma empresa associada.");
  return id;
}

export const supabaseAuthService: AuthService & {
  restoreSession(): Promise<void>;
  resetPasswordForEmail(email: string): Promise<void>;
} = {
  async restoreSession() {
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (data.session?.user) {
        await loadUserContext(data.session.user);
      } else {
        appStore.setState({
        session: null, registeredUsers: [], companies: {}, bankAccounts: [],
        accountantLink: null, statement: null, receiptStatus: {}, manualMatches: {},
        reconciliationRun: false, whatsapp: {
          status: "desconectado", phoneNumber: "", lastConnectedAt: null,
          messagesReceived: 0, receiptsProcessed: 0,
        }, hydrated: true,
      });
      }
    } catch (error) {
      appStore.setState({
        session: null, registeredUsers: [], companies: {}, bankAccounts: [],
        accountantLink: null, statement: null, receiptStatus: {}, manualMatches: {},
        reconciliationRun: false, whatsapp: {
          status: "desconectado", phoneNumber: "", lastConnectedAt: null,
          messagesReceived: 0, receiptsProcessed: 0,
        }, hydrated: true,
      });
      throw error;
    }
  },

  async login({ email, password }) {
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(error.message);
    if (!data.user) throw new Error("O Supabase não devolveu um utilizador autenticado.");
    return loadUserContext(data.user);
  },

  async register(input) {
    const metadata = {
      full_name: input.fullName.trim(),
      phone: input.phone.trim(),
      role: input.role,
      ...(input.company ? {
        company_name: input.company.tradeName.trim(),
        nif: input.company.nif.trim(),
        province: input.company.province,
        sector: input.company.sector,
      } : {}),
      ...(input.accountant ? {
        professional_name: input.accountant.professionalName.trim(),
        professional_phone: input.accountant.phone.trim(),
        office: input.accountant.office.trim(),
      } : {}),
    };
    const { data, error } = await supabase.auth.signUp({
      email: input.email.trim().toLowerCase(),
      password: input.password,
      options: { data: metadata, emailRedirectTo: window.location.origin + "/login" },
    });
    if (error) throw new Error(error.message);
    if (!data.user) throw new Error("Não foi possível criar o utilizador.");
    if (data.session) return loadUserContext(data.user);

    // With email confirmation enabled, Auth creates the account but no session yet.
    appStore.setState({ session: null, hydrated: true });
    return {
      id: data.user.id,
      fullName: input.fullName,
      email: input.email.trim().toLowerCase(),
      phone: input.phone,
      roles: [input.role],
      professionalName: input.accountant?.professionalName,
      office: input.accountant?.office,
    };
  },

  async logout() {
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(error.message);
    appStore.setState({
      session: null, registeredUsers: [], companies: {}, bankAccounts: [],
      accountantLink: null, statement: null, receiptStatus: {}, manualMatches: {},
      reconciliationRun: false,
      whatsapp: { status: "desconectado", phoneNumber: "", lastConnectedAt: null, messagesReceived: 0, receiptsProcessed: 0 },
      balcaoMode: false, balcaoEvents: [],
    });
  },

  switchRole(role) {
    const session = appStore.getState().session;
    const user = appStore.getState().registeredUsers[0];
    if (session && user?.roles.includes(role)) {
      appStore.setState({ session: { ...session, activeRole: role } });
    }
  },

  findUser(userId) {
    return appStore.getState().registeredUsers.find((user) => user.id === userId);
  },

  async resetPasswordForEmail(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: window.location.origin + "/login",
    });
    if (error) throw new Error(error.message);
  },
};

export const supabaseDashboardService: DashboardService = {
  async getSummary(): Promise<DashboardSummary> {
    const companyId = currentCompanyId();
    if (!companyId) return { confirmedToday: 0, confirmedTrend: "—", validated24h: 0, fraudsBlocked: 0, suspiciousReceipts: 0, pendingStatement: 0 };
    const now = new Date();
    const luandaDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Luanda",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
    // Angola uses UTC+1 year-round; build exact local-day boundaries for the "Hoje" KPI.
    const todayStart = new Date(`${luandaDate}T00:00:00+01:00`).toISOString();
    const tomorrowDate = new Date(new Date(`${luandaDate}T12:00:00+01:00`).getTime() + 24 * 60 * 60 * 1000);
    const tomorrowLuandaDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Luanda",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(tomorrowDate);
    const tomorrowStart = new Date(`${tomorrowLuandaDate}T00:00:00+01:00`).toISOString();
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [
      { data: receipts, error: receiptsError },
      { data: confirmedReceipts, error: confirmedReceiptsError },
      { count, error: statementsError },
    ] = await Promise.all([
      supabase.from("receipts").select("amount,status,received_at").eq("company_id", companyId).gte("received_at", since),
      // Filtrar na base de dados evita truncagem por limite de linhas e usa a data efectiva de aprovação.
      // Só usar received_at para registos antigos sem verified_at.
      supabase.from("receipts").select("amount").eq("company_id", companyId)
        .eq("status", "confirmado")
        .or(`and(verified_at.gte.${todayStart},verified_at.lt.${tomorrowStart}),and(verified_at.is.null,received_at.gte.${todayStart},received_at.lt.${tomorrowStart})`),
      supabase.from("bank_statements").select("id", { count: "exact", head: true }).eq("company_id", companyId).neq("status", "processed"),
    ]);
    if (receiptsError) throw receiptsError;
    if (confirmedReceiptsError) throw confirmedReceiptsError;
    if (statementsError) throw statementsError;
    const rows = receipts ?? [];
    // A consulta já filtrou o estado e a janela de aprovação; somar todas as linhas devolvidas.
    const confirmedToday = (confirmedReceipts ?? []).reduce(
      (sum: number, receipt: { amount: number | null }) => sum + Number(receipt.amount ?? 0),
      0,
    );
    return {
      confirmedToday,
      confirmedTrend: "Comprovativos aprovados · hoje",
      validated24h: rows.filter((r: any) => r.status === "confirmado" || r.status === "aprovado").length,
      fraudsBlocked: rows.filter((r: any) => ["fraude", "rejeitado"].includes(r.status)).length,
      suspiciousReceipts: rows.filter((r: any) => ["suspeito", "em_analise", "revisao_manual", "talao_antigo"].includes(r.status)).length,
      pendingStatement: count ?? 0,
    };
  },

  async getActivity(): Promise<ActivityItem[]> {
    const companyId = currentCompanyId();
    if (!companyId) return [];
    const { data, error } = await supabase.from("audit_logs")
      .select("id,event_type,description,created_at,metadata")
      .eq("company_id", companyId).order("created_at", { ascending: false }).limit(8);
    if (error) throw error;
    return (data ?? []).map((row: any) => ({
      id: row.id,
      kind: row.event_type?.includes("fraud") || row.event_type?.includes("receipt_rejected") ? "fraude"
        : row.event_type?.includes("receipt") ? "whatsapp"
        : row.event_type?.includes("reconcil") ? "conciliado" : "validado",
      title: row.event_type ?? "Atividade",
      detail: row.description ?? "",
      at: row.created_at,
    }));
  },

  async getWeekly() {
    const companyId = currentCompanyId();
    if (!companyId) return [];
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await supabase.from("receipts")
      .select("amount,status,received_at").eq("company_id", companyId).gte("received_at", since);
    if (error) throw error;
    const days = new Map<string, { dia: string; confirmado: number; pendente: number }>();
    for (const row of data ?? []) {
      const date = new Date(row.received_at);
      const key = new Intl.DateTimeFormat("pt-AO", { timeZone: "Africa/Luanda", weekday: "short" }).format(date);
      const entry = days.get(key) ?? { dia: key, confirmado: 0, pendente: 0 };
      if (row.status === "confirmado" || row.status === "aprovado") entry.confirmado += Number(row.amount);
      else entry.pendente += Number(row.amount);
      days.set(key, entry);
    }
    return [...days.values()];
  },
};

export const supabaseReceiptService: ReceiptService = {
  async getSignedUrl(path: string) {
    const { data, error } = await supabase.storage.from("kuvika-receipts").createSignedUrl(path, 60);
    if (error) throw error;
    return data.signedUrl;
  },
  async list() {
    const companyId = currentCompanyId();
    if (!companyId) return [];
    const { data, error } = await supabase.from("receipts").select("*")
      .eq("company_id", companyId).order("received_at", { ascending: false }).limit(100);
    if (error) throw error;
    return (data ?? []).map(toReceipt);
  },
  async setAuditFeedback(id, feedback: AuditFeedback) {
    const companyId = requireCompany();
    const { error } = await supabase.from("receipts")
      .update({ feedback_humano: feedback })
      .eq("id", id).eq("company_id", companyId);
    if (error) throw error;
  },
  async setStatus(id, status) {
    const { data: auth } = await supabase.auth.getUser();
    const update: Record<string, unknown> = { status };
    if (status === "confirmado") {
      update.verified_at = new Date().toISOString();
      update.verified_by = auth.user?.id ?? null;
    }
    const { error } = await supabase.from("receipts").update(update).eq("id", id);
    if (error) throw error;
  },
};

export const supabaseReconciliationService: ReconciliationService = {
  async list(): Promise<Reconciliation[]> {
    const companyId = currentCompanyId();
    if (!companyId) return [];
    const [{ data: tx, error: txError }, { data: receipts, error: receiptError }, { data: matches, error: matchError }] = await Promise.all([
      supabase.from("bank_transactions").select("*").eq("company_id", companyId).order("transaction_at", { ascending: false }),
      supabase.from("receipts").select("*").eq("company_id", companyId),
      supabase.from("reconciliations").select("*").eq("company_id", companyId),
    ]);
    if (txError) throw txError;
    if (receiptError) throw receiptError;
    if (matchError) throw matchError;
    const receiptMap = new Map<string, Receipt>((receipts ?? []).map((r: any) => [r.id, toReceipt(r)] as [string, Receipt]));
    const matchMap = new Map<string, any>((matches ?? []).map((m: any) => [m.bank_transaction_id, m] as [string, any]));
    return (tx ?? []).map((row: any): Reconciliation => {
      const match: any = matchMap.get(row.id);
      const receipt = match?.receipt_id ? receiptMap.get(match.receipt_id) ?? null : null;
      return {
        id: match?.id ?? row.id,
        transaction: {
          id: row.id, date: row.transaction_at, bank: row.bank_code as BankCode,
          description: row.description ?? "", senderName: row.sender_name ?? "",
          reference: row.reference ?? "", amount: Number(row.amount),
        },
        receipt,
        status: match?.status ?? "nao_encontrado",
        difference: Number(match?.difference ?? 0),
        matchedBy: match?.matched_by ?? [],
        manual: match?.is_manual ?? false,
      };
    });
  },

  async runAutomatic() {
    throw new Error("A conciliação automática será ativada quando o processador de extratos do backend estiver ligado. Nenhum resultado será inventado.");
  },

  async linkManually(transactionId, receiptId) {
    const companyId = requireCompany();
    const userId = appStore.getState().session?.userId;
    const { data: receipt, error: receiptError } = await supabase.from("receipts")
      .select("amount").eq("id", receiptId).eq("company_id", companyId).single();
    if (receiptError) throw receiptError;
    const { data: transaction, error: transactionError } = await supabase.from("bank_transactions")
      .select("amount").eq("id", transactionId).eq("company_id", companyId).single();
    if (transactionError) throw transactionError;
    const { data: existing } = await supabase.from("reconciliations")
      .select("id").eq("bank_transaction_id", transactionId).maybeSingle();
    const payload = {
      receipt_id: receiptId, bank_transaction_id: transactionId,
      status: Number(receipt.amount) === Number(transaction.amount) ? "conciliado" : "divergencia",
      difference: Number(transaction.amount) - Number(receipt.amount),
      matched_by: ["manual"], is_manual: true, matched_by_user_id: userId,
    };
    const result = existing?.id
      ? await supabase.from("reconciliations").update(payload).eq("id", existing.id)
      : await supabase.from("reconciliations").insert({ ...payload, company_id: companyId });
    if (result.error) throw result.error;
  },

  async unlink(transactionId) {
    const { error } = await supabase.from("reconciliations")
      .update({ receipt_id: null, status: "nao_encontrado", difference: 0, matched_by: [], is_manual: false })
      .eq("bank_transaction_id", transactionId);
    if (error) throw error;
  },

  async importStatement(file: File): Promise<BankStatement> {
    const companyId = requireCompany();
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = companyId + "/" + crypto.randomUUID() + "-" + safeName;
    const { error: uploadError } = await supabase.storage.from("kuvika-statements")
      .upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
    if (uploadError) throw uploadError;
    const userId = appStore.getState().session?.userId;
    const { data, error } = await supabase.from("bank_statements").insert({
      company_id: companyId, uploaded_by: userId, file_path: path,
      file_name: file.name, mime_type: file.type || null, file_size_bytes: file.size,
      status: "uploaded", movements_count: 0,
    }).select("*").single();
    if (error) {
      await supabase.storage.from("kuvika-statements").remove([path]);
      throw error;
    }
    const savedStatement: BankStatement = {
      id: data.id, fileName: data.file_name, sizeBytes: data.file_size_bytes,
      importedAt: data.created_at, movements: 0,
    };
    appStore.setState({ statement: savedStatement });
    return savedStatement;
  },

  async reset() {
    throw new Error("Os extratos reais não podem ser apagados através de uma ação de demonstração.");
  },
};

async function refreshBankAccounts(): Promise<void> {
  const companyId = currentCompanyId();
  if (!companyId) return;
  const { data, error } = await supabase.from("bank_accounts").select("*")
    .eq("company_id", companyId).order("created_at");
  if (error) throw error;
  appStore.setState({
    bankAccounts: (data ?? []).map((row: any) => ({
      id: row.id, bank: row.bank_code as BankCode, holder: row.holder_name,
      iban: String(row.iban ?? "").replace(/[\\s.-]/g, "").toUpperCase(),
      accountType: row.account_type === "multicaixa_phone" ? "multicaixa_phone" : "iban",
      phoneNumber: row.phone_number ?? undefined,
      status: row.is_active ? "ativa" : "inativa",
    })),
  });
}

export const supabaseCompanyService: CompanyService = {
  async update(_userId, company) {
    const { error } = await supabase.from("companies").update({
      trade_name: company.tradeName, nif: company.nif, email: company.email,
      phone: company.phone, province: company.province, municipality: company.municipality,
      address: company.address, sector: company.sector,
    }).eq("id", company.id);
    if (error) throw error;
    const userId = appStore.getState().session?.userId;
    if (userId) appStore.setState((s) => ({ companies: { ...s.companies, [userId]: company } }));
  },
  async addBankAccount(account) {
    const companyId = requireCompany();
    const normalizedIban = account.iban.replace(/[\\s.-]/g, "").toUpperCase();
    const accountType = account.accountType ?? (normalizedIban ? "iban" : "multicaixa_phone");
    const normalizedPhone = account.phoneNumber?.replace(/\\D/g, "") ?? null;
    const { error } = await supabase.from("bank_accounts").insert({
      company_id: companyId,
      bank_code: account.bank,
      holder_name: account.holder,
      account_type: accountType,
      iban: accountType === "iban" ? normalizedIban : null,
      phone_number: accountType === "multicaixa_phone" ? normalizedPhone : null,
      is_active: account.status === "ativa",
    });
    if (error) throw error;
    await refreshBankAccounts();
  },
  async removeBankAccount(id) {
    const { error } = await supabase.from("bank_accounts").delete().eq("id", id);
    if (error) throw error;
    await refreshBankAccounts();
  },
  async linkAccountant(_code) {
    throw new Error("A aceitação segura de convites será ligada através de uma função backend; o código não será validado no navegador.");
  },
  async unlinkAccountant() {
    throw new Error("A gestão de vínculos contabilísticos será ligada através do fluxo seguro de convites.");
  },
};

export const supabaseWhatsAppService: WhatsAppService = {
  async simulateConnection() {
    throw new Error("O motor WhatsApp Baileys ainda não está ligado. Nenhuma sessão ou QR Code será simulada.");
  },
  async disconnect() {
    throw new Error("O backend WhatsApp ainda não está configurado.");
  },
  async refresh() {
    throw new Error("O backend WhatsApp ainda não está configurado.");
  },
  async saveTemplate(key: TemplateKey, text: string) {
    const companyId = requireCompany();
    const { data, error } = await supabase.from("company_settings")
      .select("whatsapp_templates").eq("company_id", companyId).single();
    if (error) throw error;
    const templates = { ...(data.whatsapp_templates ?? {}), [key]: text };
    const { error: updateError } = await supabase.from("company_settings")
      .update({ whatsapp_templates: templates }).eq("company_id", companyId);
    if (updateError) throw updateError;
  },
};

export const supabaseAccountantService: AccountantService = {
  getProfile(user): Accountant {
    return {
      id: user.id, professionalName: user.professionalName ?? user.fullName,
      phone: user.phone, office: user.office ?? "", referralCode: user.referralCode ?? "",
    };
  },
  async listCompanies(): Promise<AccountantCompany[]> {
    const userId = appStore.getState().session?.userId;
    if (!userId) return [];
    const { data, error } = await supabase.from("company_members")
      .select("role, companies!company_members_company_id_fkey!inner(id,trade_name,nif,sector,province)")
      .eq("user_id", userId).eq("role", "accountant");
    if (error) throw error;
    return (data ?? []).map((item: any): AccountantCompany => ({
      id: item.companies.id, name: item.companies.trade_name, nif: item.companies.nif,
      sector: item.companies.sector, province: item.companies.province,
      movements: 0, progress: 0, status: "pendente", authorized: true,
    }));
  },
  async getMonthlyClose(companyId, year, month): Promise<MonthlyClose> {
    const company = (await this.listCompanies()).find((item) => item.id === companyId);
    if (!company) throw new Error("Empresa não autorizada.");
    const from = new Date(year, month - 1, 1).toISOString();
    const to = new Date(year, month, 1).toISOString();
    const [{ data: receipts, error: receiptsError }, { data: matches, error: matchesError }] = await Promise.all([
      supabase.from("receipts").select("*").eq("company_id", companyId)
        .gte("received_at", from).lt("received_at", to).order("received_at", { ascending: true }),
      supabase.from("reconciliations").select("receipt_id,status,difference")
        .eq("company_id", companyId).not("receipt_id", "is", null),
    ]);
    if (receiptsError) throw receiptsError;
    if (matchesError) throw matchesError;
    const matchByReceipt = new Map<string, any>((matches ?? []).map((match: any) => [match.receipt_id, match] as [string, any]));
    const transactions: MonthlyClose["transactions"] = (receipts ?? []).map((row: any) => {
      const match = matchByReceipt.get(row.id);
      return {
        id: row.id, date: row.received_at, company: company.name,
        customer: row.customer_name ?? "Cliente não identificado",
        bank: (row.bank_code ?? "OUTRO") as BankCode, reference: row.reference ?? "",
        amount: Number(row.amount),
        status: match?.status === "conciliado" ? "conciliado"
          : match?.status === "divergencia" ? "divergencia" : "pendente",
      };
    });
    return {
      companyId, year, month, transactions,
      totalReceived: transactions.filter((t) => {
        const source = (receipts ?? []).find((row: any) => row.id === t.id);
        return source?.status === "confirmado" || source?.status === "aprovado";
      }).reduce((sum, t) => sum + t.amount, 0),
      totalReconciled: transactions.filter((t) => t.status === "conciliado").reduce((sum, t) => sum + t.amount, 0),
      pendingCount: transactions.filter((t) => t.status === "pendente").length,
      differencesCount: transactions.filter((t) => t.status === "divergencia").length,
      daily: [],
    };
  },
  async listReferrals(): Promise<Referral[]> {
    const userId = appStore.getState().session?.userId;
    if (!userId) return [];
    const { data, error } = await supabase.from("accountant_referrals")
      .select("*, referred_company:companies!accountant_referrals_referred_company_id_fkey(trade_name)").eq("accountant_user_id", userId).order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []).map((row: any) => ({
      id: row.id, company: row.referred_company?.trade_name ?? "Convite pendente",
      joinedAt: row.created_at, status: row.status === "active" ? "ativa" : row.status === "paid" ? "ativa" : "em_avaliacao",
      commission: Number(row.commission_amount), paidAt: row.paid_at,
    }));
  },
};

export const supabaseExportService: ExportService = {
  downloadAccountingPackage() {
    throw new Error("A exportação contabilística será ativada após validação dos dados conciliados reais.");
  },
  downloadReceiptPdf() {
    throw new Error("O Kuvika não gera talões fictícios. O comprovativo original será disponibilizado pelo Storage.");
  },
};
