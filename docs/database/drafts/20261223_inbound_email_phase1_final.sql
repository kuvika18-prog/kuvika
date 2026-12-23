-- Kuvika inbound email foundation — final reviewed draft
-- Audited against the live production schema on 2026-12-23.
-- Direct-production rollout: apply transactionally, verify immediately, keep the email worker disabled.
-- The existing WhatsApp queue/RPC contract and notification behaviour are preserved.

begin;

-- ---------------------------------------------------------------------------
-- 1. Independent email quota: separate from WhatsApp receipt_usage/credits.
-- ---------------------------------------------------------------------------
alter table public.planos
  add column if not exists max_email_receipts integer;

update public.planos
   set max_email_receipts = case
     when code='empresa_free_trial' then 20
     when code='empresa_basico' then 150
     when code='empresa_pro' then 1000
     when code='empresa_premium' then null
     when code in ('empresa_arranque','empresa_enterprise') then 0
     else null
   end;

alter table public.planos
  add constraint planos_max_email_receipts_check
  check (max_email_receipts is null or max_email_receipts >= 0);

alter table public.subscriptions
  add column if not exists email_receipt_usage integer not null default 0,
  add column if not exists email_usage_period_start timestamptz not null default date_trunc('month', now());

alter table public.subscriptions
  add constraint subscriptions_email_receipt_usage_check
  check (email_receipt_usage >= 0);

create table if not exists private.email_validation_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  email_id text not null,
  attachment_id text not null,
  state text not null,
  usage_period_start timestamptz,
  receipt_id uuid references public.receipts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint email_validation_events_state_check
    check (state in ('consumed','quota_exceeded','duplicate','failed')),
  constraint email_validation_events_identity_key
    unique (company_id, email_id, attachment_id)
);

alter table private.email_validation_events enable row level security;
revoke all on private.email_validation_events from public, anon, authenticated;
grant all on private.email_validation_events to service_role;

-- ---------------------------------------------------------------------------
-- 2. Per-company inbound address configuration.
-- ---------------------------------------------------------------------------
create table if not exists public.company_email_integrations (
  company_id uuid primary key references public.companies(id) on delete cascade,
  inbound_email_address text,
  default_email_category_id uuid,
  integration_status text not null default 'disabled',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_email_integrations_status_check
    check (integration_status in ('disabled','pending','active','paused')),
  constraint company_email_integrations_active_address_check
    check (integration_status <> 'active' or inbound_email_address is not null),
  constraint company_email_integrations_address_lower_check
    check (inbound_email_address is null or inbound_email_address=lower(btrim(inbound_email_address))),
  constraint company_email_integrations_category_company_fkey
    foreign key (default_email_category_id, company_id)
    references public.receipt_categories(id, company_id)
    on delete set null (default_email_category_id)
);

create unique index if not exists company_email_integrations_address_uidx
  on public.company_email_integrations (lower(inbound_email_address))
  where inbound_email_address is not null;

alter table public.company_email_integrations enable row level security;
drop policy if exists company_email_integrations_select_company_users
  on public.company_email_integrations;
create policy company_email_integrations_select_company_users
  on public.company_email_integrations
  for select to authenticated
  using (
    exists (
      select 1 from public.companies c
      where c.id = company_id and c.owner_user_id = (select auth.uid())
    )
    or private.has_company_role(company_id, array['owner','manager','operator']::text[])
    or (select private.is_super_admin())
  );

revoke all on public.company_email_integrations from public, anon, authenticated;
grant select on public.company_email_integrations to authenticated;
grant all on public.company_email_integrations to service_role;

-- ---------------------------------------------------------------------------
-- 3. Inbound event and per-attachment audit records.
-- ---------------------------------------------------------------------------
create table if not exists public.inbound_email_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete cascade,
  email_id text not null unique,
  svix_id text,
  recipient_address text,
  sender_email text,
  email_subject text,
  processing_status text not null default 'received',
  pdf_found_count integer not null default 0,
  approved_count integer not null default 0,
  rejected_count integer not null default 0,
  duplicate_count integer not null default 0,
  quota_exceeded_count integer not null default 0,
  review_required_count integer not null default 0,
  failed_count integer not null default 0,
  last_error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inbound_email_logs_status_check
    check (processing_status in ('received','processing','processed','partial_failed','failed','no_pdf','rejected')),
  constraint inbound_email_logs_counts_check
    check (
      pdf_found_count >= 0 and approved_count >= 0 and rejected_count >= 0
      and duplicate_count >= 0 and quota_exceeded_count >= 0
      and review_required_count >= 0 and failed_count >= 0
    )
);

create index if not exists inbound_email_logs_company_received_idx
  on public.inbound_email_logs(company_id, received_at desc);

alter table public.inbound_email_logs enable row level security;
drop policy if exists inbound_email_logs_select_company_users on public.inbound_email_logs;
create policy inbound_email_logs_select_company_users
  on public.inbound_email_logs
  for select to authenticated
  using (
    company_id is not null and (
      exists (
        select 1 from public.companies c
        where c.id = inbound_email_logs.company_id
          and c.owner_user_id = (select auth.uid())
      )
      or private.has_company_role(company_id, array['owner','manager','operator']::text[])
      or (select private.is_super_admin())
    )
  );

revoke all on public.inbound_email_logs from public, anon, authenticated;
grant select on public.inbound_email_logs to authenticated;
grant all on public.inbound_email_logs to service_role;

create table if not exists public.inbound_email_attachments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  email_id text not null references public.inbound_email_logs(email_id) on delete cascade,
  attachment_id text not null,
  attachment_index integer not null,
  file_name text not null,
  content_type text not null,
  file_path text,
  receipt_id uuid references public.receipts(id) on delete set null,
  processing_status text not null default 'queued',
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inbound_email_attachments_status_check
    check (processing_status in ('ingesting','queued','processing','approved','rejected','duplicate','quota_exceeded','review_required','failed')),
  constraint inbound_email_attachments_index_check check (attachment_index > 0),
  constraint inbound_email_attachments_attempts_check check (attempts >= 0),
  constraint inbound_email_attachments_email_attachment_key unique(email_id, attachment_id)
);

create index if not exists inbound_email_attachments_company_status_idx
  on public.inbound_email_attachments(company_id, processing_status, created_at desc);

alter table public.inbound_email_attachments enable row level security;
drop policy if exists inbound_email_attachments_select_authorized on public.inbound_email_attachments;
create policy inbound_email_attachments_select_authorized
  on public.inbound_email_attachments
  for select to authenticated
  using (
    exists (
      select 1 from public.companies c
      where c.id=inbound_email_attachments.company_id
        and c.owner_user_id=(select auth.uid())
    )
    or private.has_company_role(company_id,array['owner','manager','operator']::text[])
    or (select private.is_super_admin())
    or exists (
      select 1
      from public.receipts r
      join public.accountant_clients ac on ac.company_id=r.company_id
      where r.id=inbound_email_attachments.receipt_id
        and r.company_id=inbound_email_attachments.company_id
        and r.source='email'
        and r.status in ('confirmado','aprovado','approved')
        and ac.accountant_user_id=(select auth.uid())
        and ac.status='active'
    )
  );
revoke all on public.inbound_email_attachments from public, anon, authenticated;
grant select on public.inbound_email_attachments to authenticated;
grant all on public.inbound_email_attachments to service_role;

-- ---------------------------------------------------------------------------
-- 4. Add email provenance to receipts without altering WhatsApp columns.
-- ---------------------------------------------------------------------------
alter table public.receipts
  add column if not exists email_message_id text,
  add column if not exists email_attachment_id text,
  add column if not exists sender_email text,
  add column if not exists email_subject text,
  add column if not exists source_channel text generated always as (source) stored;

alter table public.receipts drop constraint if exists receipts_source_check;
alter table public.receipts
  add constraint receipts_source_check
  check (source = any (array['whatsapp','manual_upload','email']::text[]));

alter table public.receipts drop constraint if exists receipts_status_check;
alter table public.receipts
  add constraint receipts_status_check
  check (status = any (array[
    'pendente','em_analise','confirmado','suspeito','fraude','rejeitado',
    'duplicate','quota_exceeded'
  ]::text[]));

create unique index if not exists receipts_company_email_attachment_uidx
  on public.receipts(company_id, email_message_id, email_attachment_id)
  where email_message_id is not null and email_attachment_id is not null;

create index if not exists receipts_file_sha256_lookup_idx
  on public.receipts(file_sha256)
  where file_sha256 is not null;

create index if not exists receipts_bank_reference_lookup_idx
  on public.receipts(bank_code, upper(btrim(reference)))
  where reference is not null;

create index if not exists receipts_email_sender_idx
  on public.receipts(company_id, received_at desc)
  where source = 'email';

-- ---------------------------------------------------------------------------
-- 5. Dedicated email queue. Existing WhatsApp queue and its RPCs stay intact.
-- ---------------------------------------------------------------------------
create table if not exists private.email_receipt_processing_jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  email_id text not null,
  attachment_id text not null,
  sender_email text,
  email_subject text,
  file_name text not null,
  received_at timestamptz not null,
  storage_path text not null,
  status text not null default 'queued',
  attempts integer not null default 0,
  max_attempts integer not null default 8,
  available_at timestamptz not null default now(),
  locked_by text,
  locked_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint email_receipt_jobs_status_check
    check (status in ('queued','processing','completed','dead')),
  constraint email_receipt_jobs_attempts_check
    check (attempts >= 0 and max_attempts > 0),
  constraint email_receipt_jobs_identity_key
    unique(company_id, email_id, attachment_id)
);

create index if not exists email_receipt_jobs_ready_idx
  on private.email_receipt_processing_jobs(available_at, created_at)
  where status in ('queued','processing');

alter table private.email_receipt_processing_jobs enable row level security;
revoke all on private.email_receipt_processing_jobs from public, anon, authenticated;
grant all on private.email_receipt_processing_jobs to service_role;

create or replace function public.enqueue_email_receipt_processing_job(
  p_company_id uuid,
  p_email_id text,
  p_attachment_id text,
  p_sender_email text,
  p_email_subject text,
  p_file_name text,
  p_received_at timestamptz,
  p_storage_path text
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_job_id uuid;
begin
  if p_company_id is null
     or nullif(btrim(p_email_id),'') is null
     or nullif(btrim(p_attachment_id),'') is null
     or nullif(btrim(p_storage_path),'') is null then
    raise exception 'INVALID_EMAIL_RECEIPT_JOB';
  end if;

  if not exists (
    select 1 from public.company_email_integrations cei
    where cei.company_id = p_company_id
      and cei.integration_status = 'active'
  ) then
    raise exception 'EMAIL_INTEGRATION_NOT_ACTIVE';
  end if;

  insert into private.email_receipt_processing_jobs(
    company_id,email_id,attachment_id,sender_email,email_subject,
    file_name,received_at,storage_path
  ) values (
    p_company_id,p_email_id,p_attachment_id,lower(nullif(btrim(p_sender_email),'')),
    left(p_email_subject,998),left(coalesce(p_file_name,'comprovativo.pdf'),255),
    coalesce(p_received_at,now()),p_storage_path
  )
  on conflict(company_id,email_id,attachment_id) do update
    set status=case when private.email_receipt_processing_jobs.status='dead' then 'queued'
                    else private.email_receipt_processing_jobs.status end,
        attempts=case when private.email_receipt_processing_jobs.status='dead' then 0
                      else private.email_receipt_processing_jobs.attempts end,
        available_at=case when private.email_receipt_processing_jobs.status='dead' then now()
                          else private.email_receipt_processing_jobs.available_at end,
        last_error=case when private.email_receipt_processing_jobs.status='dead' then null
                        else private.email_receipt_processing_jobs.last_error end
  returning id into v_job_id;

  if v_job_id is null then
    select id into v_job_id
    from private.email_receipt_processing_jobs
    where company_id=p_company_id and email_id=p_email_id and attachment_id=p_attachment_id;
  end if;

  update public.inbound_email_attachments
  set file_path=p_storage_path,processing_status='queued',last_error=null,updated_at=now()
  where company_id=p_company_id and email_id=p_email_id and attachment_id=p_attachment_id;

  return v_job_id;
end;
$function$;

revoke all on function public.enqueue_email_receipt_processing_job(
  uuid,text,text,text,text,text,timestamptz,text
) from public, anon, authenticated;
grant execute on function public.enqueue_email_receipt_processing_job(
  uuid,text,text,text,text,text,timestamptz,text
) to service_role;

create or replace function public.claim_email_receipt_processing_job(
  p_worker_id text,
  p_lease_seconds integer default 180
) returns setof private.email_receipt_processing_jobs
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if p_worker_id is null or length(p_worker_id) < 8
     or p_lease_seconds < 15 or p_lease_seconds > 900 then
    raise exception 'INVALID_WORKER_LEASE_PARAMETERS';
  end if;

  return query
  with candidate as (
    select j.id
    from private.email_receipt_processing_jobs j
    where (j.status='queued' and j.available_at <= clock_timestamp())
       or (j.status='processing' and j.locked_until <= clock_timestamp())
    order by j.available_at,j.created_at
    for update skip locked
    limit 1
  )
  update private.email_receipt_processing_jobs j
  set status='processing',
      locked_by=p_worker_id,
      locked_until=clock_timestamp()+make_interval(secs=>p_lease_seconds),
      attempts=j.attempts+1,
      last_error=null
  from candidate c
  where j.id=c.id
  returning j.*;
end;
$function$;

create or replace function public.complete_email_receipt_processing_job(
  p_job_id uuid,
  p_worker_id text
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $function$
declare v_count integer;
begin
  update private.email_receipt_processing_jobs
  set status='completed',completed_at=now(),locked_by=null,locked_until=null,last_error=null
  where id=p_job_id and status='processing' and locked_by=p_worker_id;
  get diagnostics v_count = row_count;
  return v_count=1;
end;
$function$;

create or replace function public.fail_email_receipt_processing_job(
  p_job_id uuid,
  p_worker_id text,
  p_error text
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $function$
declare v_count integer;
begin
  update private.email_receipt_processing_jobs
  set status=case when attempts>=max_attempts then 'dead' else 'queued' end,
      available_at=clock_timestamp()+make_interval(secs=>least(900,(5*power(2,least(attempts,8)))::integer)),
      locked_by=null,locked_until=null,last_error=left(coalesce(p_error,'processing failed'),1000)
  where id=p_job_id and status='processing' and locked_by=p_worker_id;
  get diagnostics v_count = row_count;
  return v_count=1;
end;
$function$;

revoke all on function public.claim_email_receipt_processing_job(text,integer) from public,anon,authenticated;
revoke all on function public.complete_email_receipt_processing_job(uuid,text) from public,anon,authenticated;
revoke all on function public.fail_email_receipt_processing_job(uuid,text,text) from public,anon,authenticated;
grant execute on function public.claim_email_receipt_processing_job(text,integer) to service_role;
grant execute on function public.complete_email_receipt_processing_job(uuid,text) to service_role;
grant execute on function public.fail_email_receipt_processing_job(uuid,text,text) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Atomic persistence, duplicate detection and independent quota consumption.
-- ---------------------------------------------------------------------------
create or replace function public.persist_email_receipt(
  p_company_id uuid,
  p_email_id text,
  p_attachment_id text,
  p_sender_email text,
  p_email_subject text,
  p_file_path text,
  p_file_name text,
  p_file_size_bytes bigint,
  p_received_at timestamptz,
  p_parsed jsonb,
  p_audit jsonb,
  p_keyword_count integer
) returns table(receipt_id uuid, final_status text, quota_exceeded boolean, duplicate boolean)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_existing public.receipts%rowtype;
  v_sub public.subscriptions%rowtype;
  v_plan public.planos%rowtype;
  v_bank text;
  v_reference text;
  v_sha text;
  v_forensic_status text;
  v_final_status text;
  v_cap integer;
  v_used integer;
  v_quota_exceeded boolean := false;
  v_duplicate boolean := false;
  v_period_start timestamptz;
  v_category_id uuid;
  v_amount numeric;
  v_certificate jsonb;
  v_metadata jsonb;
  v_receipt_id uuid;
  v_subscription_id uuid;
  v_quota_reason text;
begin
  if p_company_id is null or nullif(btrim(p_email_id),'') is null
     or nullif(btrim(p_attachment_id),'') is null
     or nullif(btrim(p_file_path),'') is null then
    raise exception 'INVALID_EMAIL_RECEIPT_PERSISTENCE_PAYLOAD';
  end if;

  select r.* into v_existing
  from public.receipts r
  where r.company_id=p_company_id
    and r.email_message_id=p_email_id
    and r.email_attachment_id=p_attachment_id
  limit 1;

  if v_existing.id is not null then
    return query select v_existing.id,v_existing.status,
      v_existing.status='quota_exceeded',v_existing.status='duplicate';
    return;
  end if;

  v_bank := case
    when p_parsed->>'bank_code' in ('BAI','BFA','ATL','BIC','MCX','OUTRO') then p_parsed->>'bank_code'
    else 'OUTRO'
  end;
  v_reference := nullif(btrim(p_parsed->>'reference'),'');
  v_sha := nullif(p_audit->>'sha256','');
  v_forensic_status := coalesce(p_audit->>'status','rejeitado');
  v_amount := case
    when nullif(p_parsed->>'amount','') is not null
      and (p_parsed->>'amount')::numeric > 0 then (p_parsed->>'amount')::numeric
    else null
  end;

  -- Serialize identical hashes and bank/reference pairs to close concurrent races.
  if v_sha is not null then
    perform pg_advisory_xact_lock(hashtextextended('kuvika-email-sha:'||p_company_id::text||':'||v_sha,0));
  end if;
  if v_reference is not null then
    perform pg_advisory_xact_lock(hashtextextended('kuvika-email-ref:'||p_company_id::text||':'||v_bank||':'||upper(v_reference),0));
  end if;

  -- Duplicate detection is tenant-scoped.
  select exists(
    select 1 from public.receipts r
    where r.company_id=p_company_id
      and (
        (v_sha is not null and r.file_sha256=v_sha)
        or (v_reference is not null and r.bank_code=v_bank
            and upper(btrim(r.reference))=upper(v_reference))
      )
  ) into v_duplicate;

  select cei.default_email_category_id into v_category_id
  from public.company_email_integrations cei
  where cei.company_id=p_company_id and cei.integration_status='active';

  if not v_duplicate then
    select s.* into v_sub
    from public.subscriptions s
    where s.subject_type='company' and s.company_id=p_company_id
    for update;

    if v_sub.id is null then
      v_quota_exceeded := true;
      v_quota_reason := 'SUBSCRIPTION_NOT_FOUND';
    else
      v_subscription_id := v_sub.id;
    end if;

    if v_sub.id is not null and (v_sub.status not in ('trial','active')
       or (v_sub.expires_at is not null and now()>v_sub.expires_at)) then
      v_quota_exceeded := true;
      v_quota_reason := 'SUBSCRIPTION_INACTIVE_OR_EXPIRED';
    elsif v_sub.id is not null then
      select p.* into v_plan from public.planos p where p.id=v_sub.plan_id;
      if v_sub.status <> 'trial' and v_plan.code <> 'empresa_free_trial'
     and v_sub.email_usage_period_start + make_interval(days=>v_sub.billing_period_days) <= now() then
        update public.subscriptions
        set email_receipt_usage=0,email_usage_period_start=now(),updated_at=now()
        where id=v_sub.id;
        v_sub.email_receipt_usage := 0;
        v_sub.email_usage_period_start := now();
      end if;

      if v_sub.status='trial' or v_plan.code='empresa_free_trial' then
        if v_sub.credits_expires_at is not null and now()>v_sub.credits_expires_at then
          v_quota_exceeded := true;
          v_quota_reason := 'FREE_TRIAL_EXPIRED';
        end if;
        v_cap := coalesce(v_plan.max_email_receipts,20);
      else
        v_cap := coalesce(v_plan.max_email_receipts,v_plan.max_receipts);
      end if;
      v_used := v_sub.email_receipt_usage;

      if not v_quota_exceeded and v_cap is not null and v_used >= v_cap then
        v_quota_exceeded := true;
        v_quota_reason := case
          when v_sub.status='trial' or v_plan.code='empresa_free_trial' then 'FREE_EMAIL_CREDITS_EXHAUSTED'
          else 'EMAIL_MONTHLY_LIMIT_REACHED'
        end;
      end if;

      if not v_quota_exceeded then
        update public.subscriptions
        set email_receipt_usage=email_receipt_usage+1,updated_at=now()
        where id=v_sub.id;
        v_period_start := v_sub.email_usage_period_start;
      end if;
    end if;
  end if;

  v_final_status := case
    when v_duplicate then 'duplicate'
    when v_quota_exceeded then 'quota_exceeded'
    when v_forensic_status='aprovado' then 'confirmado'
    when v_forensic_status='fraude' then 'fraude'
    when v_forensic_status='rejeitado' then 'rejeitado'
    when v_forensic_status='verificacao_bancaria' then 'em_analise'
    else 'suspeito'
  end;

  v_certificate := coalesce(p_audit->'certificate','{}'::jsonb);
  if v_duplicate then
    v_certificate := jsonb_set(
      v_certificate,'{warnings}',
      coalesce(v_certificate->'warnings','[]'::jsonb) || jsonb_build_array('Duplicidade bancária ou documental detectada no momento da gravação.'),
      true
    );
  elsif v_quota_exceeded then
    v_certificate := jsonb_set(
      v_certificate,'{warnings}',
      coalesce(v_certificate->'warnings','[]'::jsonb) || jsonb_build_array('Auditoria preservada; validação pendente por limite ou estado da subscrição de e-mail.'),
      true
    );
  end if;

  v_metadata := jsonb_build_object(
    'producer',p_audit#>>'{metadata,producer}',
    'creator',p_audit#>>'{metadata,creator}',
    'author',p_audit#>>'{metadata,author}',
    'creation_date',p_audit#>>'{metadata,creationDate}',
    'modification_date',p_audit#>>'{metadata,modificationDate}',
    'keyword_count',coalesce(p_keyword_count,0),
    'email_sender',lower(nullif(btrim(p_sender_email),'')),
    'email_subject',left(p_email_subject,998),
    'email_id',p_email_id,
    'email_attachment_id',p_attachment_id,
    'forensic_status',v_forensic_status,
    'quota_reason',v_quota_reason,
    'automatic_decision',jsonb_build_object(
      'status',v_final_status,
      'forensic_status',v_forensic_status,
      'score',nullif(p_audit->>'score','')::integer,
      'decided_at',now()
    )
  );

  insert into public.receipts(
    company_id,source,customer_name,bank_code,source_bank_code,destination_bank_code,
    payment_method,reference,amount,currency_code,transaction_at,received_at,
    status,reconciliation_status,file_path,file_name,mime_type,file_sha256,
    fraud_score,score_autenticidade,sinais_auditoria,template_banco,
    certificado_auditoria,metadata_analysis,parser_name,category_id,
    email_message_id,email_attachment_id,sender_email,email_subject,file_size_bytes,
    destination_iban,destination_phone,beneficiary_name,receipt_payer_name,
    originator_name,originator_phone,auto_approved,rejection_reason
  ) values (
    p_company_id,'email',
    coalesce(nullif(p_parsed->>'receipt_payer_name',''),lower(nullif(btrim(p_sender_email),''))),
    v_bank,
    nullif(p_parsed->>'source_bank_code',''),
    nullif(p_parsed->>'destination_bank_code',''),
    case when p_parsed->>'payment_method' in ('transferencia','multicaixa_express','deposito','outro')
      then p_parsed->>'payment_method' else 'outro' end,
    v_reference,v_amount,'AOA',nullif(p_parsed->>'transaction_at','')::timestamptz,
    coalesce(p_received_at,now()),v_final_status,
    case when v_final_status in ('confirmado','em_analise') then 'awaiting_statement' else 'por_conciliar' end,
    p_file_path,left(coalesce(p_file_name,'comprovativo.pdf'),255),'application/pdf',
    v_sha,nullif(p_audit->>'score','')::integer,nullif(p_audit->>'score','')::integer,
    coalesce(v_certificate->'signals','[]'::jsonb),v_bank,v_certificate,v_metadata,
    'kuvika-angola-bank-parser-v3',v_category_id,
    p_email_id,p_attachment_id,lower(nullif(btrim(p_sender_email),'')),left(p_email_subject,998),
    p_file_size_bytes,
    nullif(p_parsed->>'destination_iban',''),
    nullif(p_parsed->>'destination_phone',''),
    nullif(p_parsed->>'beneficiary_name',''),
    nullif(p_parsed->>'receipt_payer_name',''),
    nullif(p_parsed->>'originator_name',''),
    nullif(p_parsed->>'originator_phone',''),
    v_final_status='confirmado',
    case when v_duplicate then 'Referência bancária ou documento já registado.'
      when v_quota_exceeded then 'PDF preservado; validação aguarda disponibilidade de quota ou subscrição activa.'
      when v_final_status in ('fraude','rejeitado') then left(coalesce(v_certificate->'warnings'->>0,'Reprovado pelo motor forense.'),1000)
      else null end
  )
  returning id into v_receipt_id;

  insert into private.email_validation_events(
    company_id,subscription_id,email_id,attachment_id,state,usage_period_start,receipt_id
  ) values (
    p_company_id,v_subscription_id,p_email_id,p_attachment_id,
    case when v_duplicate then 'duplicate' when v_quota_exceeded then 'quota_exceeded' else 'consumed' end,
    v_period_start,v_receipt_id
  )
  on conflict(company_id,email_id,attachment_id) do update
    set state=excluded.state,receipt_id=excluded.receipt_id,updated_at=now();

  insert into public.audit_logs(company_id,event_type,entity_type,entity_id,description,metadata)
  values(
    p_company_id,
    case when v_final_status='duplicate' then 'receipt_duplicate'
      when v_final_status='quota_exceeded' then 'receipt_quota_exceeded'
      when v_final_status='confirmado' then 'receipt_approved'
      when v_final_status='fraude' then 'receipt_fraud_detected'
      when v_final_status='rejeitado' then 'receipt_rejected'
      else 'receipt_review_required' end,
    'receipt',v_receipt_id,
    case when v_final_status='duplicate' then 'Comprovativo recebido por e-mail identificado como duplicado.'
      when v_final_status='quota_exceeded' then 'Comprovativo recebido por e-mail preservado; validação aguarda quota/subscrição.'
      when v_final_status='confirmado' then 'Comprovativo recebido por e-mail validado pelo motor forense.'
      when v_final_status='fraude' then 'Comprovativo recebido por e-mail bloqueado por veto forense.'
      when v_final_status='rejeitado' then 'Comprovativo recebido por e-mail rejeitado pelo motor forense.'
      else 'Comprovativo recebido por e-mail encaminhado para revisão.' end,
    jsonb_build_object('source','email','email_id',p_email_id,'attachment_id',p_attachment_id,
      'status',v_final_status,'forensic_status',v_forensic_status,'sha256',v_sha)
  );

  return query select v_receipt_id,v_final_status,v_quota_exceeded,v_duplicate;
end;
$function$;

revoke all on function public.persist_email_receipt(
  uuid,text,text,text,text,text,text,bigint,timestamptz,jsonb,jsonb,integer
) from public,anon,authenticated;
grant execute on function public.persist_email_receipt(
  uuid,text,text,text,text,text,text,bigint,timestamptz,jsonb,jsonb,integer
) to service_role;

-- ---------------------------------------------------------------------------
-- 6b. Release previously quota-blocked PDFs after a plan upgrade.
--     The original forensic result is preserved; no PDF is re-downloaded.
-- ---------------------------------------------------------------------------
create or replace function public.release_quota_exceeded_email_receipts(
  p_company_id uuid,
  p_limit integer default 100
) returns integer
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_sub public.subscriptions%rowtype;
  v_plan public.planos%rowtype;
  v_receipt record;
  v_cap integer;
  v_used integer;
  v_forensic_status text;
  v_new_status text;
  v_released integer := 0;
begin
  if p_company_id is null or p_limit < 1 or p_limit > 500 then
    raise exception 'INVALID_EMAIL_QUOTA_RELEASE_REQUEST';
  end if;

  select s.* into v_sub
  from public.subscriptions s
  where s.subject_type='company' and s.company_id=p_company_id
  for update;

  if v_sub.id is null or v_sub.status not in ('trial','active')
     or (v_sub.expires_at is not null and now()>v_sub.expires_at)
     or (v_sub.status='trial' and v_sub.credits_expires_at is not null and now()>v_sub.credits_expires_at) then
    return 0;
  end if;

  select p.* into v_plan from public.planos p where p.id=v_sub.plan_id;

  if v_sub.status <> 'trial' and v_plan.code <> 'empresa_free_trial'
     and v_sub.email_usage_period_start + make_interval(days=>v_sub.billing_period_days) <= now() then
    update public.subscriptions
    set email_receipt_usage=0,email_usage_period_start=now(),updated_at=now()
    where id=v_sub.id;
    v_sub.email_receipt_usage := 0;
    v_sub.email_usage_period_start := now();
  end if;

  if v_sub.status='trial' or v_plan.code='empresa_free_trial' then
    if v_sub.credits_expires_at is not null and now()>v_sub.credits_expires_at then
      return 0;
    end if;
    v_cap := coalesce(v_plan.max_email_receipts,20);
  else
    v_cap := coalesce(v_plan.max_email_receipts,v_plan.max_receipts);
  end if;
  v_used := v_sub.email_receipt_usage;

  for v_receipt in
    select r.id,r.email_message_id,r.email_attachment_id,r.metadata_analysis,r.certificado_auditoria
    from public.receipts r
    where r.company_id=p_company_id and r.source='email' and r.status='quota_exceeded'
    order by r.received_at,r.id
    for update skip locked
    limit p_limit
  loop
    if v_cap is not null and v_used >= v_cap then
      exit;
    end if;

    v_forensic_status := coalesce(v_receipt.metadata_analysis->>'forensic_status','rejeitado');
    v_new_status := case
      when v_forensic_status='aprovado' then 'confirmado'
      when v_forensic_status='fraude' then 'fraude'
      when v_forensic_status='rejeitado' then 'rejeitado'
      when v_forensic_status='verificacao_bancaria' then 'em_analise'
      else 'suspeito'
    end;

    update public.subscriptions
    set email_receipt_usage=email_receipt_usage+1,updated_at=now()
    where id=v_sub.id;
    v_used := v_used+1;

    update public.receipts
    set status=v_new_status,
        auto_approved=(v_new_status='confirmado'),
        rejection_reason=case
          when v_new_status='confirmado' then null
          when v_new_status in ('fraude','rejeitado') then
            coalesce(v_receipt.certificado_auditoria->'warnings'->>0,'Rejeitado pelo motor forense.')
          else null
        end,
        metadata_analysis=jsonb_set(
          coalesce(v_receipt.metadata_analysis,'{}'::jsonb),
          '{automatic_decision,status}',to_jsonb(v_new_status),true
        ),
        updated_at=now()
    where id=v_receipt.id;

    update private.email_validation_events
    set state='consumed',subscription_id=v_sub.id,
        usage_period_start=v_sub.email_usage_period_start,
        receipt_id=v_receipt.id,updated_at=now()
    where company_id=p_company_id
      and email_id=v_receipt.email_message_id
      and attachment_id=v_receipt.email_attachment_id;

    update public.inbound_email_attachments
    set processing_status=case
          when v_new_status='confirmado' then 'approved'
          when v_new_status in ('fraude','rejeitado') then 'rejected'
          when v_new_status='duplicate' then 'duplicate'
          when v_new_status='quota_exceeded' then 'quota_exceeded'
          when v_new_status='em_analise' or v_new_status='suspeito' then 'review_required'
          else 'review_required'
        end,
        receipt_id=v_receipt.id,last_error=null,updated_at=now()
    where company_id=p_company_id
      and email_id=v_receipt.email_message_id
      and attachment_id=v_receipt.email_attachment_id;

    v_released := v_released+1;
  end loop;

  return v_released;
end;
$function$;

revoke all on function public.release_quota_exceeded_email_receipts(uuid,integer)
  from public,anon,authenticated;
grant execute on function public.release_quota_exceeded_email_receipts(uuid,integer)
  to service_role;

-- ---------------------------------------------------------------------------
-- 7. Ensure email receipts do not increment the WhatsApp/monthly usage counter.
-- ---------------------------------------------------------------------------
create or replace function private.kuvika_increment_receipt_usage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_event private.subscription_validation_events%rowtype;
  v_sub public.subscriptions%rowtype;
  v_plan_code text;
begin
  if new.source='email' then
    return new;
  end if;

  if new.source='whatsapp' and new.whatsapp_message_id is not null then
    select * into v_event
    from private.subscription_validation_events
    where company_id=new.company_id and whatsapp_message_id=new.whatsapp_message_id
    for update;

    if v_event.id is not null and v_event.state='reserved' then
      update private.subscription_validation_events
      set state='consumed',updated_at=now()
      where id=v_event.id;
      return new;
    end if;
  end if;

  select * into v_sub
  from public.subscriptions
  where subject_type='company' and company_id=new.company_id
  for update;

  if v_sub.id is null then return new; end if;
  select code into v_plan_code from public.planos where id=v_sub.plan_id;

  if v_plan_code='empresa_free_trial' or v_sub.status='trial' then
    update public.subscriptions
    set credits_used=credits_used+1,updated_at=now()
    where id=v_sub.id;
  else
    update public.subscriptions
    set receipt_usage=receipt_usage+1,updated_at=now()
    where id=v_sub.id;
  end if;
  return new;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 8. In-app notifications: extend the existing device_notifications pipeline.
--    No outbound email is sent by this trigger or by the inbound worker.
-- ---------------------------------------------------------------------------
create or replace function private.enqueue_receipt_status_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare v_type text; v_title text; v_message text; v_sound text;
begin
  if tg_op='UPDATE' and old.status is not distinct from new.status then return new; end if;
  if new.source='email' then
    v_type := case
      when new.status in ('confirmado','aprovado','approved') then 'approved'
      when new.status='duplicate' then 'duplicate'
      when new.status in ('quota_exceeded','rejeitado','rejected','fraude','suspeito') then 'rejected'
      else null end;
    if v_type is null then return new; end if;
    if new.status in ('confirmado','aprovado','approved') then
      v_title := 'Comprovativo recebido por e-mail aprovado';
      v_message := 'O comprovativo de '||to_char(coalesce(new.amount,0),'FM999G999G999G990D00')||
        ' Kz ('||coalesce(new.bank_code,'banco não identificado')||
        ') foi validado. Consulte os detalhes no painel Kuvika.';
      v_sound := 'cash_register';
    elsif new.status='duplicate' then
      v_title := 'Comprovativo recebido por e-mail duplicado';
      v_message := 'Foi detectado um comprovativo duplicado. Referência: '||
        coalesce(nullif(btrim(new.reference),''),'não identificada')||'. Consulte o painel Kuvika.';
      v_sound := 'alert';
    elsif new.status='quota_exceeded' then
      v_title := 'Limite de comprovativos por e-mail atingido';
      v_message := 'O PDF foi preservado, mas aguarda disponibilidade de quota ou subscrição activa.';
      v_sound := 'alert';
    else
      v_title := 'Comprovativo recebido por e-mail rejeitado ou suspeito';
      v_message := coalesce(nullif(btrim(new.rejection_reason),''),
        'Consulte os detalhes da auditoria no painel Kuvika.');
      v_sound := 'alert';
    end if;
    insert into public.device_notifications(company_id,user_id,receipt_id,type,title,message,amount,currency_code,sound)
    select new.company_id,recipients.user_id,new.id,v_type,v_title,v_message,new.amount,
      coalesce(new.currency_code,'AOA'),v_sound
    from (
      select c.owner_user_id as user_id from public.companies c where c.id=new.company_id
      union
      select cm.user_id from public.company_members cm
      where cm.company_id=new.company_id and cm.link_status='ativo'
        and cm.role in ('owner','manager','operator')
    ) recipients
    where recipients.user_id is not null
    on conflict (receipt_id,user_id,type) do nothing;
    return new;
  end if;

  -- Existing WhatsApp/manual notification behaviour.
  v_type := case
    when new.status in ('confirmado','aprovado','approved') then 'approved'
    when new.status in ('rejeitado','rejected') then 'rejected'
    else null end;
  if v_type is null then return new; end if;
  if v_type='approved' then
    v_title := 'Comprovativo aprovado';
    v_message := 'Pagamento de '||to_char(coalesce(new.amount,0),'FM999G999G999G990D00')||
      ' Kz validado. Referência: '||coalesce(nullif(btrim(new.reference),''),'não identificada')||'.';
    v_sound := 'cash_register';
  else
    v_title := 'Comprovativo recusado';
    v_message := 'Comprovativo recusado: '||
      coalesce(nullif(btrim(new.rejection_reason),''),'verifique os dados e envie novamente.');
    v_sound := 'alert';
  end if;
  insert into public.device_notifications(company_id,user_id,receipt_id,type,title,message,amount,currency_code,sound)
  select new.company_id,recipients.user_id,new.id,v_type,v_title,v_message,new.amount,
    coalesce(new.currency_code,'AOA'),v_sound
  from (
    select c.owner_user_id as user_id from public.companies c where c.id=new.company_id
    union
    select cm.user_id from public.company_members cm
    where cm.company_id=new.company_id and cm.link_status='ativo'
      and cm.role in ('owner','manager','operator')
  ) recipients
  where recipients.user_id is not null
  on conflict (receipt_id,user_id,type) do nothing;
  return new;
end;
$function$;

alter table public.device_notifications
  drop constraint if exists device_notifications_type_check;
alter table public.device_notifications
  add constraint device_notifications_type_check
  check (type = any (array['approved','rejected','duplicate']::text[]));

-- The device_notifications table already has per-user SELECT RLS. service_role bypasses RLS.
drop policy if exists device_notifications_mark_read_own on public.device_notifications;
create policy device_notifications_mark_read_own
on public.device_notifications
for update to authenticated
using (user_id=(select auth.uid()))
with check (user_id=(select auth.uid()));

revoke insert,update,delete on public.device_notifications from anon,authenticated;
grant select on public.device_notifications to authenticated;
grant update(read_at) on public.device_notifications to authenticated;
grant all on public.device_notifications to service_role;
grant all on public.receipts, public.subscriptions, public.audit_logs to service_role;

-- ---------------------------------------------------------------------------
-- 9. Keep accountant Storage access aligned with validated receipt visibility.
--    Company-member policies and archived-history policy remain unchanged.
-- ---------------------------------------------------------------------------
drop policy if exists kuvika_receipts_accountant_active_read on storage.objects;
create policy kuvika_receipts_accountant_active_read
on storage.objects
for select to authenticated
using (
  bucket_id='kuvika-receipts'
  and exists (
    select 1
    from public.receipts r
    join public.accountant_clients ac on ac.company_id=r.company_id
    where r.file_path=objects.name
      and r.status in ('confirmado','aprovado','approved')
      and ac.accountant_user_id=(select auth.uid())
      and ac.status='active'
  )
);

-- Worker uses service_role; no public Storage policy and no public bucket.
-- Signed download URLs must be generated only after the authenticated user's
-- SELECT access to storage.objects is checked by Supabase Storage.

-- ---------------------------------------------------------------------------
-- 10. Realtime for the existing in-app notification feed and inbound log panel.
-- ---------------------------------------------------------------------------
do $publication$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='device_notifications'
  ) then
    alter publication supabase_realtime add table public.device_notifications;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='inbound_email_logs'
  ) then
    alter publication supabase_realtime add table public.inbound_email_logs;
  end if;
end;
$publication$;

-- ---------------------------------------------------------------------------
-- 11. Keep aggregate PDF counts in inbound_email_logs in sync per attachment.
-- ---------------------------------------------------------------------------
create or replace function private.refresh_inbound_email_log_counts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email_id text;
  v_pdf integer;
  v_approved integer;
  v_rejected integer;
  v_duplicate integer;
  v_quota integer;
  v_review integer;
  v_failed integer;
  v_open integer;
  v_status text;
begin
  v_email_id := new.email_id;

  select count(*)::integer,
    count(*) filter(where processing_status='approved')::integer,
    count(*) filter(where processing_status='rejected')::integer,
    count(*) filter(where processing_status='duplicate')::integer,
    count(*) filter(where processing_status='quota_exceeded')::integer,
    count(*) filter(where processing_status='review_required')::integer,
    count(*) filter(where processing_status='failed')::integer,
    count(*) filter(where processing_status in ('ingesting','queued','processing'))::integer
  into v_pdf,v_approved,v_rejected,v_duplicate,v_quota,v_review,v_failed,v_open
  from public.inbound_email_attachments
  where email_id=v_email_id;

  v_status := case
    when v_pdf=0 then 'no_pdf'
    when v_open>0 then 'processing'
    when v_failed>0 and (v_approved+v_rejected+v_duplicate+v_quota+v_review)>0 then 'partial_failed'
    when v_failed>0 then 'failed'
    else 'processed'
  end;

  update public.inbound_email_logs
  set pdf_found_count=v_pdf,approved_count=v_approved,rejected_count=v_rejected,
      duplicate_count=v_duplicate,quota_exceeded_count=v_quota,
      review_required_count=v_review,failed_count=v_failed,
      last_error=(
        select left(string_agg(
          'PDF '||a.attachment_index::text||': '||a.last_error,
          '; ' order by a.attachment_index
        ),1000)
        from public.inbound_email_attachments a
        where a.email_id=v_email_id
          and a.processing_status='failed'
          and a.last_error is not null
      ),
      processing_status=v_status,
      processed_at=case when v_status in ('processed','partial_failed','failed','no_pdf') then now() else null end,
      updated_at=now()
  where email_id=v_email_id;

  return new;
end;
$function$;

drop trigger if exists inbound_email_attachments_refresh_log on public.inbound_email_attachments;
create trigger inbound_email_attachments_refresh_log
after insert or update of processing_status on public.inbound_email_attachments
for each row execute function private.refresh_inbound_email_log_counts();

-- ---------------------------------------------------------------------------
-- 12. RLS on subscriptions is intentionally preserved.
-- Existing subscriptions_owner_read already restricts company subscriptions
-- to the owner, active company members and linked accountants; service_role
-- bypasses RLS. Do not replace this established policy with a broader one.
-- ---------------------------------------------------------------------------

commit;
