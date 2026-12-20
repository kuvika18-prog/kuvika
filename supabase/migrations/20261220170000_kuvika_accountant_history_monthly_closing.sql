-- Kuvika Phase 2: accountant transfer history and immutable monthly fiscal archive.
-- This migration preserves the existing schema and uses receipts.status='confirmado'.

begin;

alter table public.accountant_clients
  add column if not exists started_at timestamptz,
  add column if not exists ended_at timestamptz,
  add column if not exists revoked_reason text;

update public.accountant_clients
set started_at = coalesce(started_at, created_at),
    ended_at = case when status = 'revoked' then coalesce(ended_at, updated_at, created_at) else ended_at end;

alter table public.accountant_clients
  alter column started_at set default now(),
  alter column started_at set not null;

alter table public.accountant_clients
  drop constraint if exists accountant_clients_accountant_user_id_company_id_key;

create unique index if not exists accountant_clients_one_active_per_company
  on public.accountant_clients(company_id) where status = 'active';

create index if not exists accountant_clients_history_idx
  on public.accountant_clients(company_id, started_at desc, ended_at);

alter table public.receipts
  add column if not exists is_archived boolean not null default false,
  add column if not exists closing_id uuid,
  add column if not exists is_extemporaneous boolean not null default false,
  add column if not exists fiscal_nif text,
  add column if not exists fiscal_invoice_number text;

create table if not exists public.monthly_closings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  accountant_user_id uuid not null references public.profiles(id) on delete restrict,
  accountant_client_id uuid not null references public.accountant_clients(id) on delete restrict,
  period_start date not null,
  period_end date not null,
  total_documents integer not null default 0 check (total_documents >= 0),
  total_amount numeric(18,2) not null default 0 check (total_amount >= 0),
  total_reconciled numeric(18,2) not null default 0 check (total_reconciled >= 0),
  pending_fiscal_count integer not null default 0 check (pending_fiscal_count >= 0),
  manifest jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  retention_until timestamptz not null default (now() + interval '5 years'),
  constraint monthly_closings_period_check check (
    period_start = date_trunc('month', period_start)::date
    and period_end = (period_start + interval '1 month')::date
  ),
  constraint monthly_closings_one_per_company_period unique(company_id, period_start)
);

alter table public.receipts
  drop constraint if exists receipts_closing_id_fkey;
alter table public.receipts
  add constraint receipts_closing_id_fkey
  foreign key (closing_id) references public.monthly_closings(id) on delete restrict;

create index if not exists monthly_closings_company_period_idx
  on public.monthly_closings(company_id, period_start desc);
create index if not exists receipts_company_period_archive_idx
  on public.receipts(company_id, transaction_at, is_archived, is_extemporaneous);

create table if not exists public.accountant_client_transfers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  previous_accountant_client_id uuid references public.accountant_clients(id) on delete restrict,
  new_accountant_client_id uuid not null references public.accountant_clients(id) on delete restrict,
  changed_by uuid not null references public.profiles(id) on delete restrict,
  reason text,
  created_at timestamptz not null default now()
);

alter table public.accountant_client_transfers enable row level security;
alter table public.monthly_closings enable row level security;

drop policy if exists accountant_client_transfers_participant_read on public.accountant_client_transfers;
create policy accountant_client_transfers_participant_read
on public.accountant_client_transfers for select to authenticated
using (
  exists (select 1 from public.companies c where c.id = company_id and c.owner_user_id = (select auth.uid()))
  or exists (
    select 1 from public.accountant_clients ac
    where ac.id in (previous_accountant_client_id, new_accountant_client_id)
      and ac.accountant_user_id = (select auth.uid())
  )
  or (select private.kuvika_is_super_admin())
);

drop policy if exists monthly_closings_participant_read on public.monthly_closings;
create policy monthly_closings_participant_read
on public.monthly_closings for select to authenticated
using (
  accountant_user_id = (select auth.uid())
  or exists (select 1 from public.companies c where c.id = company_id and c.owner_user_id = (select auth.uid()))
  or private.has_company_role(company_id, array['owner','manager'])
  or (select private.kuvika_is_super_admin())
  or exists (
    select 1 from public.accountant_clients ac
    where ac.id = monthly_closings.accountant_client_id
      and ac.accountant_user_id = (select auth.uid())
      and ac.status = 'active'
  )
);

-- Existing broad write policies are removed: link lifecycle is only changed by audited RPCs.
drop policy if exists accountant_clients_admin_insert on public.accountant_clients;
drop policy if exists accountant_clients_participant_update on public.accountant_clients;

create or replace function private.prevent_archived_receipt_modification()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if old.is_archived then
    raise exception 'Comprovativo arquivado no fecho fiscal %: alteração ou eliminação bloqueada.', old.closing_id
      using errcode = '55000';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_archived_receipt_modification on public.receipts;
create trigger trg_prevent_archived_receipt_modification
before update or delete on public.receipts
for each row execute function private.prevent_archived_receipt_modification();

create or replace function private.mark_extemporaneous_receipt()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_period date;
begin
  if new.status = 'confirmado' and new.verified_at is not null then
    v_period := date_trunc('month', coalesce(new.transaction_at, new.received_at))::date;
    if exists (
      select 1 from public.monthly_closings mc
      where mc.company_id = new.company_id and mc.period_start = v_period
    ) then
      new.is_extemporaneous := true;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_mark_extemporaneous_receipt on public.receipts;
create trigger trg_mark_extemporaneous_receipt
before insert or update of status, verified_at, transaction_at, company_id on public.receipts
for each row execute function private.mark_extemporaneous_receipt();

create or replace function public.link_accountant_by_code(p_company_id uuid, p_accountant_code text, p_reason text default null)
returns public.accountant_clients
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_actor uuid := auth.uid();
  v_accountant uuid;
  v_old public.accountant_clients%rowtype;
  v_new public.accountant_clients%rowtype;
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode = '28000'; end if;
  if not exists (select 1 from public.companies c where c.id = p_company_id and c.owner_user_id = v_actor)
     and not private.has_company_role(p_company_id, array['owner','manager']) then
    raise exception 'Sem autorização para gerir o contabilista desta empresa.' using errcode = '42501';
  end if;

  select p.id into v_accountant
  from public.profiles p
  where p.role = 'contabilista'
    and lower(btrim(p.referral_code)) = lower(btrim(p_accountant_code))
    and p.is_active = true
  limit 1;

  if v_accountant is null then raise exception 'Código de contabilista inválido ou conta inactiva.' using errcode = '22023'; end if;

  select * into v_old from public.accountant_clients
  where company_id = p_company_id and status = 'active'
  for update;

  if found and v_old.accountant_user_id = v_accountant then
    return v_old;
  end if;

  if found then
    update public.accountant_clients
      set status = 'revoked', ended_at = now(), revoked_reason = coalesce(nullif(btrim(p_reason),''), 'Substituição de contabilista'), updated_at = now()
    where id = v_old.id;
  end if;

  insert into public.accountant_clients(accountant_user_id, company_id, status, linked_by, started_at, ended_at, created_at, updated_at)
  values (v_accountant, p_company_id, 'active', v_actor, now(), null, now(), now())
  returning * into v_new;

  if v_old.id is not null then
    insert into public.accountant_client_transfers(company_id, previous_accountant_client_id, new_accountant_client_id, changed_by, reason)
    values (p_company_id, v_old.id, v_new.id, v_actor, nullif(btrim(p_reason),''));
  end if;

  return v_new;
end;
$$;

create or replace function public.revoke_accountant_link(p_company_id uuid, p_reason text default null)
returns public.accountant_clients
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_actor uuid := auth.uid();
  v_link public.accountant_clients%rowtype;
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode = '28000'; end if;
  if not exists (select 1 from public.companies c where c.id = p_company_id and c.owner_user_id = v_actor)
     and not private.has_company_role(p_company_id, array['owner','manager']) then
    raise exception 'Sem autorização para revogar o contabilista.' using errcode = '42501';
  end if;
  update public.accountant_clients
  set status = 'revoked', ended_at = now(),
      revoked_reason = coalesce(nullif(btrim(p_reason),''), 'Acesso revogado pela empresa'),
      updated_at = now()
  where company_id = p_company_id and status = 'active'
  returning * into v_link;
  if not found then raise exception 'Não existe contabilista activo nesta empresa.' using errcode = 'P0002'; end if;
  return v_link;
end;
$$;

create or replace function public.close_accounting_month(p_company_id uuid, p_period_start date)
returns public.monthly_closings
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_actor uuid := auth.uid();
  v_link public.accountant_clients%rowtype;
  v_close public.monthly_closings%rowtype;
  v_end date;
  v_count integer;
  v_total numeric(18,2);
  v_reconciled numeric(18,2);
  v_pending integer;
  v_manifest jsonb;
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode = '28000'; end if;
  if p_period_start is null or p_period_start <> date_trunc('month', p_period_start)::date then
    raise exception 'O período deve ser o primeiro dia do mês.' using errcode = '22023';
  end if;
  v_end := (p_period_start + interval '1 month')::date;

  select * into v_link
  from public.accountant_clients
  where company_id = p_company_id and accountant_user_id = v_actor and status = 'active'
  for share;
  if not found then raise exception 'Só o contabilista actualmente vinculado pode fechar este mês.' using errcode = '42501'; end if;

  perform pg_advisory_xact_lock(hashtext(p_company_id::text), hashtext(p_period_start::text));

  if exists (select 1 from public.monthly_closings where company_id = p_company_id and period_start = p_period_start) then
    raise exception 'Este mês já foi fechado. O arquivo é imutável.' using errcode = '23505';
  end if;

  select
    count(*)::integer,
    coalesce(sum(r.amount),0)::numeric(18,2),
    coalesce(sum(r.amount) filter (where r.reconciliation_status = 'conciliado'),0)::numeric(18,2),
    count(*) filter (
      where nullif(coalesce(r.fiscal_nif, r.metadata_analysis->>'nif', r.certificado_auditoria #>> '{extracted,nif}'),'') is null
         or nullif(coalesce(r.fiscal_invoice_number, r.metadata_analysis->>'invoice_number', r.certificado_auditoria #>> '{extracted,invoice_number}'),'') is null
    )::integer,
    coalesce(jsonb_agg(jsonb_build_object(
      'receipt_id', r.id,
      'transaction_at', coalesce(r.transaction_at,r.received_at),
      'customer_name', r.customer_name,
      'amount', r.amount,
      'currency_code', r.currency_code,
      'bank_code', r.bank_code,
      'reference', r.reference,
      'fiscal_nif', coalesce(r.fiscal_nif,r.metadata_analysis->>'nif',r.certificado_auditoria #>> '{extracted,nif}'),
      'invoice_number', coalesce(r.fiscal_invoice_number,r.metadata_analysis->>'invoice_number',r.certificado_auditoria #>> '{extracted,invoice_number}'),
      'reconciliation_status', r.reconciliation_status,
      'file_path', r.file_path,
      'file_name', r.file_name,
      'file_sha256', r.file_sha256,
      'is_extemporaneous', r.is_extemporaneous
    ) order by coalesce(r.transaction_at,r.received_at),r.id),'[]'::jsonb)
  into v_count,v_total,v_reconciled,v_pending,v_manifest
  from public.receipts r
  where r.company_id = p_company_id
    and r.status = 'confirmado'
    and r.verified_at is not null
    and not r.is_archived
    and (
      (not r.is_extemporaneous and coalesce(r.transaction_at,r.received_at) >= p_period_start and coalesce(r.transaction_at,r.received_at) < v_end)
      or
      (r.is_extemporaneous and r.verified_at >= p_period_start and r.verified_at < v_end)
    );

  if v_count = 0 then raise exception 'Não existem comprovativos confirmados elegíveis para este fecho.' using errcode = 'P0002'; end if;

  insert into public.monthly_closings(
    company_id,accountant_user_id,accountant_client_id,period_start,period_end,
    total_documents,total_amount,total_reconciled,pending_fiscal_count,manifest
  ) values (
    p_company_id,v_actor,v_link.id,p_period_start,v_end,
    v_count,v_total,v_reconciled,v_pending,v_manifest
  ) returning * into v_close;

  update public.receipts r
  set is_archived = true, closing_id = v_close.id
  where r.company_id = p_company_id
    and r.status = 'confirmado'
    and r.verified_at is not null
    and not r.is_archived
    and (
      (not r.is_extemporaneous and coalesce(r.transaction_at,r.received_at) >= p_period_start and coalesce(r.transaction_at,r.received_at) < v_end)
      or
      (r.is_extemporaneous and r.verified_at >= p_period_start and r.verified_at < v_end)
    );

  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values (v_actor,'accounting_month_closed','monthly_closing',v_close.id,
    jsonb_build_object('company_id',p_company_id,'period_start',p_period_start,'documents',v_count,'total_amount',v_total));

  return v_close;
end;
$$;

-- RLS: active accountants can read current company receipts; former accountants
-- can read only documents included in a closing they personally performed.
drop policy if exists receipts_accountant_active_or_archived_history on public.receipts;
create policy receipts_accountant_active_or_archived_history
on public.receipts for select to authenticated
using (
  exists (
    select 1 from public.accountant_clients ac
    where ac.company_id = receipts.company_id
      and ac.accountant_user_id = (select auth.uid())
      and ac.status = 'active'
  )
  or exists (
    select 1 from public.monthly_closings mc
    where mc.id = receipts.closing_id
      and mc.accountant_user_id = (select auth.uid())
      and receipts.is_archived = true
  )
);

revoke all on function public.link_accountant_by_code(uuid,text,text) from public, anon;
revoke all on function public.revoke_accountant_link(uuid,text) from public, anon;
revoke all on function public.close_accounting_month(uuid,date) from public, anon;
grant execute on function public.link_accountant_by_code(uuid,text,text) to authenticated;
grant execute on function public.revoke_accountant_link(uuid,text) to authenticated;
grant execute on function public.close_accounting_month(uuid,date) to authenticated;

grant select on public.monthly_closings, public.accountant_client_transfers to authenticated;

commit;
