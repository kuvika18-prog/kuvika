-- DRAFT ONLY — reviewed against production schema on 2026-12-23.
-- Do not apply until the inbound-email worker and Edge Function are ready to deploy.
-- This migration is additive and preserves the existing WhatsApp RPC contract.

begin;

-- 1) Per-company inbound email configuration.
-- The address and activation state are service-managed; clients can only read
-- their company's configuration and change the default category via RPC.
create table if not exists public.company_email_integrations (
  company_id uuid primary key references public.companies(id) on delete cascade,
  inbound_email_address text,
  default_email_category_id uuid,
  integration_status text not null default 'disabled',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_email_integrations_status_check
    check (integration_status in ('disabled', 'pending', 'active', 'paused')),
  constraint company_email_integrations_active_address_check
    check (integration_status <> 'active' or inbound_email_address is not null),
  constraint company_email_integrations_category_company_fkey
    foreign key (default_email_category_id, company_id)
    references public.receipt_categories(id, company_id)
    on delete set null (default_email_category_id)
);

create unique index if not exists company_email_integrations_address_uidx
  on public.company_email_integrations (lower(inbound_email_address))
  where inbound_email_address is not null;

alter table public.company_email_integrations enable row level security;

drop policy if exists company_email_integrations_select_members
  on public.company_email_integrations;
create policy company_email_integrations_select_members
  on public.company_email_integrations
  for select to authenticated
  using (
    private.is_company_member(company_id)
    or (select private.is_super_admin())
  );

revoke all on public.company_email_integrations from anon, authenticated;
grant select on public.company_email_integrations to authenticated;
grant all on public.company_email_integrations to service_role;

create or replace function public.set_company_email_default_category(
  p_company_id uuid,
  p_category_id uuid
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required';
  end if;

  if not exists (
    select 1
      from public.companies c
     where c.id = p_company_id
       and (
         c.owner_user_id = (select auth.uid())
         or private.has_company_role(p_company_id, array['owner','manager']::text[])
       )
  ) then
    raise exception 'company access denied';
  end if;

  if p_category_id is not null and not exists (
    select 1
      from public.receipt_categories rc
     where rc.id = p_category_id
       and rc.company_id = p_company_id
       and rc.is_active = true
  ) then
    raise exception 'category does not belong to this company or is inactive';
  end if;

  update public.company_email_integrations
     set default_email_category_id = p_category_id,
         updated_at = now()
   where company_id = p_company_id;

  if not found then
    raise exception 'email integration is not configured for this company';
  end if;

  return true;
end;
$function$;

revoke all on function public.set_company_email_default_category(uuid, uuid)
  from public, anon;
grant execute on function public.set_company_email_default_category(uuid, uuid)
  to authenticated, service_role;

-- 2) Extend receipts without renaming or removing the legacy source column.
alter table public.receipts
  add column if not exists email_message_id text,
  add column if not exists sender_email text,
  add column if not exists email_subject text;

alter table public.receipts drop constraint if exists receipts_source_check;
alter table public.receipts
  add constraint receipts_source_check
  check (source = any (array['whatsapp','manual_upload','email']::text[]));

create unique index if not exists receipts_company_email_message_uidx
  on public.receipts (company_id, email_message_id)
  where email_message_id is not null;

-- 3) Extend the durable queue while keeping the legacy WhatsApp identifiers.
alter table private.receipt_processing_jobs
  add column if not exists source_channel text not null default 'whatsapp',
  add column if not exists source_message_id text,
  add column if not exists sender_email text,
  add column if not exists email_subject text;

update private.receipt_processing_jobs
   set source_message_id = whatsapp_message_id
 where source_message_id is null;

alter table private.receipt_processing_jobs
  alter column source_message_id set not null,
  alter column whatsapp_message_id drop not null,
  alter column remote_jid drop not null;

do $constraint$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'private.receipt_processing_jobs'::regclass
       and conname = 'receipt_processing_jobs_source_channel_check'
  ) then
    alter table private.receipt_processing_jobs
      add constraint receipt_processing_jobs_source_channel_check
      check (source_channel in ('whatsapp','email'));
  end if;
end;
$constraint$;

create unique index if not exists receipt_jobs_company_channel_message_uidx
  on private.receipt_processing_jobs (company_id, source_channel, source_message_id);

-- Keep the old RPC signature so the deployed WhatsApp service remains compatible.
create or replace function public.enqueue_receipt_processing_job(
  p_company_id uuid,
  p_message_id text,
  p_remote_jid text,
  p_push_name text,
  p_file_name text,
  p_received_at timestamptz,
  p_storage_path text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_id uuid;
begin
  insert into private.receipt_processing_jobs (
    company_id, whatsapp_message_id, remote_jid, push_name,
    file_name, received_at, storage_path, source_channel, source_message_id
  ) values (
    p_company_id, p_message_id, p_remote_jid, p_push_name,
    p_file_name, p_received_at, p_storage_path, 'whatsapp', p_message_id
  )
  on conflict (company_id, whatsapp_message_id) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id
      from private.receipt_processing_jobs
     where company_id = p_company_id
       and whatsapp_message_id = p_message_id;
  end if;

  return v_id;
end;
$function$;

-- New email enqueue entry point; service_role only.
create or replace function public.enqueue_email_receipt_processing_job(
  p_company_id uuid,
  p_message_id text,
  p_sender_email text,
  p_subject text,
  p_file_name text,
  p_received_at timestamptz,
  p_storage_path text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_id uuid;
begin
  if p_company_id is null
     or nullif(trim(p_message_id), '') is null
     or nullif(trim(p_storage_path), '') is null then
    raise exception 'invalid email receipt job';
  end if;

  if not exists (
    select 1
      from public.company_email_integrations cei
     where cei.company_id = p_company_id
       and cei.integration_status = 'active'
  ) then
    raise exception 'inbound email integration is not active';
  end if;

  insert into private.receipt_processing_jobs (
    company_id, whatsapp_message_id, remote_jid, push_name,
    file_name, received_at, storage_path, source_channel, source_message_id,
    sender_email, email_subject
  ) values (
    p_company_id, null, null, null,
    left(coalesce(p_file_name, 'comprovativo.pdf'), 255),
    coalesce(p_received_at, now()), p_storage_path, 'email', p_message_id,
    lower(trim(p_sender_email)), left(p_subject, 998)
  )
  on conflict (company_id, source_channel, source_message_id) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id
      from private.receipt_processing_jobs
     where company_id = p_company_id
       and source_channel = 'email'
       and source_message_id = p_message_id;
  end if;

  return v_id;
end;
$function$;

revoke all on function public.enqueue_email_receipt_processing_job(
  uuid, text, text, text, text, timestamptz, text
) from public, anon, authenticated;
grant execute on function public.enqueue_email_receipt_processing_job(
  uuid, text, text, text, text, timestamptz, text
) to service_role;

-- WhatsApp worker must never claim email jobs.
create or replace function public.claim_receipt_processing_job(
  p_worker_id text,
  p_lease_seconds integer default 120
) returns setof private.receipt_processing_jobs
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_worker_id is null or length(p_worker_id) < 8
     or p_lease_seconds < 15 or p_lease_seconds > 900 then
    raise exception 'invalid worker lease parameters';
  end if;

  return query
  with candidate as (
    select j.id
      from private.receipt_processing_jobs j
     where j.source_channel = 'whatsapp'
       and (
         (j.status = 'queued' and j.available_at <= clock_timestamp())
         or (j.status = 'processing' and j.locked_until <= clock_timestamp())
       )
     order by j.available_at, j.created_at
     for update skip locked
     limit 1
  )
  update private.receipt_processing_jobs j
     set status = 'processing',
         locked_by = p_worker_id,
         locked_until = clock_timestamp() + make_interval(secs => p_lease_seconds),
         attempts = j.attempts + 1,
         last_error = null
    from candidate c
   where j.id = c.id
  returning j.*;
end;
$function$;

create or replace function public.claim_email_receipt_processing_job(
  p_worker_id text,
  p_lease_seconds integer default 180
) returns setof private.receipt_processing_jobs
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_worker_id is null or length(p_worker_id) < 8
     or p_lease_seconds < 15 or p_lease_seconds > 900 then
    raise exception 'invalid worker lease parameters';
  end if;

  return query
  with candidate as (
    select j.id
      from private.receipt_processing_jobs j
     where j.source_channel = 'email'
       and (
         (j.status = 'queued' and j.available_at <= clock_timestamp())
         or (j.status = 'processing' and j.locked_until <= clock_timestamp())
       )
     order by j.available_at, j.created_at
     for update skip locked
     limit 1
  )
  update private.receipt_processing_jobs j
     set status = 'processing',
         locked_by = p_worker_id,
         locked_until = clock_timestamp() + make_interval(secs => p_lease_seconds),
         attempts = j.attempts + 1,
         last_error = null
    from candidate c
   where j.id = c.id
  returning j.*;
end;
$function$;

revoke all on function public.claim_email_receipt_processing_job(text, integer)
  from public, anon, authenticated;
grant execute on function public.claim_email_receipt_processing_job(text, integer)
  to service_role;

-- Existing complete/fail RPCs remain shared by both channels and unchanged.

-- 4) Server-only inbound webhook audit log; do not persist raw email bodies or tokens.
create table if not exists private.inbound_email_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  provider_message_id text not null unique,
  sender_email text,
  email_subject text,
  processing_status text not null default 'received',
  rejection_reason text,
  attachment_count integer not null default 0,
  receipt_id uuid references public.receipts(id) on delete set null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint inbound_email_logs_status_check
    check (processing_status in ('received','accepted','rejected','processing','processed','failed','duplicate')),
  constraint inbound_email_logs_attachment_count_check
    check (attachment_count >= 0)
);

create index if not exists inbound_email_logs_company_received_idx
  on private.inbound_email_logs (company_id, received_at desc);

alter table private.inbound_email_logs enable row level security;
revoke all on private.inbound_email_logs from anon, authenticated;
grant all on private.inbound_email_logs to service_role;

-- Ensure new RPCs remain inaccessible to browser roles.
revoke all on function public.claim_receipt_processing_job(text, integer)
  from public, anon, authenticated;
grant execute on function public.claim_receipt_processing_job(text, integer)
  to service_role;

commit;
