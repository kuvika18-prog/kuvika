-- Secure, human-readable inbound email aliases. Existing UUID routes remain accepted by the worker.
create schema if not exists extensions;
create extension if not exists unaccent with schema extensions;

alter table public.companies
  add column if not exists inbound_email_alias text;

create unique index if not exists companies_inbound_email_alias_uidx
  on public.companies (inbound_email_alias)
  where inbound_email_alias is not null;

create or replace function public.generate_unique_company_alias(company_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base text;
  v_candidate text;
  v_suffix text;
  v_attempt integer := 0;
begin
  v_base := lower(extensions.unaccent(coalesce(company_name, '')));
  v_base := regexp_replace(v_base, '[^a-z0-9]+', '-', 'g');
  v_base := trim(both '-' from v_base);
  v_base := left(coalesce(nullif(v_base, ''), 'empresa'), 28);

  -- Serialize generation for equal base slugs; the unique index is the final guard.
  perform pg_advisory_xact_lock(hashtextextended(v_base, 0));

  v_candidate := v_base;
  while exists (
    select 1 from public.companies c
    where c.inbound_email_alias = v_candidate
  ) loop
    v_attempt := v_attempt + 1;
    if v_attempt > 1000 then
      raise exception 'Could not allocate a unique inbound email alias';
    end if;
    v_suffix := lower(substr(md5(random()::text || clock_timestamp()::text), 1, 3));
    v_candidate := left(v_base, 24) || '-' || v_suffix;
  end loop;
  return v_candidate;
end;
$$;

revoke all on function public.generate_unique_company_alias(text) from public, anon, authenticated;

create or replace function private.set_company_inbound_alias_on_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.inbound_email_alias is null or btrim(new.inbound_email_alias) = '' then
    new.inbound_email_alias := public.generate_unique_company_alias(new.trade_name);
  end if;
  return new;
end;
$$;

drop trigger if exists companies_generate_inbound_alias on public.companies;
create trigger companies_generate_inbound_alias
before insert on public.companies
for each row execute function private.set_company_inbound_alias_on_insert();

create or replace function private.protect_company_inbound_alias()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.inbound_email_alias is distinct from old.inbound_email_alias
     and coalesce(current_setting('kuvika.allow_inbound_alias_update', true), '') <> 'on' then
    raise exception 'Inbound email alias can only be changed through the authorized RPC'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists companies_protect_inbound_alias on public.companies;
create trigger companies_protect_inbound_alias
before update of inbound_email_alias on public.companies
for each row execute function private.protect_company_inbound_alias();

-- Backfill existing companies without changing any historical receipt/log foreign keys.
do $$
declare r record;
begin
  for r in
    select id, trade_name
    from public.companies
    where inbound_email_alias is null
    order by created_at, id
  loop
    update public.companies
      set inbound_email_alias = public.generate_unique_company_alias(r.trade_name)
    where id = r.id;
  end loop;
end;
$$;

create or replace function private.sync_company_inbound_email_address()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.company_email_integrations
     set inbound_email_address = new.inbound_email_alias || '@docs.kuvika.online',
         updated_at = now()
   where company_id = new.id
     and inbound_email_address is distinct from new.inbound_email_alias || '@docs.kuvika.online';
  return new;
end;
$$;

drop trigger if exists companies_sync_inbound_email_address on public.companies;
create trigger companies_sync_inbound_email_address
after update of inbound_email_alias on public.companies
for each row execute function private.sync_company_inbound_email_address();

update public.company_email_integrations i
   set inbound_email_address = c.inbound_email_alias || '@docs.kuvika.online',
       updated_at = now()
  from public.companies c
 where c.id = i.company_id
   and c.inbound_email_alias is not null
   and i.inbound_email_address is distinct from c.inbound_email_alias || '@docs.kuvika.online';

create or replace function public.customize_inbound_email_alias(
  p_company_id uuid,
  p_alias text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alias text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.companies c
    where c.id = p_company_id
      and (
        c.owner_user_id = auth.uid()
        or private.has_company_role(c.id, array['owner','manager']::text[])
        or private.is_super_admin()
      )
  ) then
    raise exception 'Not authorized to customize this company alias' using errcode = '42501';
  end if;

  v_alias := lower(extensions.unaccent(btrim(coalesce(p_alias, ''))));
  if length(v_alias) < 3 or length(v_alias) > 28
     or v_alias !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Alias must contain 3-28 lowercase letters, numbers or single hyphens'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_alias, 0));
  if exists (
    select 1 from public.companies c
    where c.inbound_email_alias = v_alias and c.id <> p_company_id
  ) then
    raise exception 'This inbound email alias is already in use' using errcode = '23505';
  end if;

  perform set_config('kuvika.allow_inbound_alias_update', 'on', true);
  update public.companies
     set inbound_email_alias = v_alias,
         updated_at = now()
   where id = p_company_id;

  return v_alias || '@docs.kuvika.online';
end;
$$;

revoke all on function public.customize_inbound_email_alias(uuid, text) from public, anon;
grant execute on function public.customize_inbound_email_alias(uuid, text) to authenticated;

-- Preserve the existing eligibility, pause/activation and return contract; only replace UUID routing.
create or replace function public.set_company_inbound_email(
  p_company_id uuid,
  p_enabled boolean default false
)
returns table(inbound_email_address text, integration_status text, activation_available boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_address text;
  v_status text;
  v_released boolean;
  v_plan_code text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.companies c
    where c.id = p_company_id
      and (
        c.owner_user_id = auth.uid()
        or private.has_company_role(c.id, array['owner','manager','operator']::text[])
        or private.is_super_admin()
      )
  ) then
    raise exception 'Not authorized to manage this company inbound email' using errcode = '42501';
  end if;

  select p.code into v_plan_code
    from public.companies c
    join public.planos p on p.id = c.plan_id
   where c.id = p_company_id;

  if v_plan_code not in ('empresa_pro', 'empresa_premium') then
    raise exception 'Inbound email is available only on Pro and Premium plans' using errcode = 'P0001';
  end if;

  select s.activation_released into v_released
    from private.inbound_email_runtime_settings s
   where s.singleton = true;
  v_released := coalesce(v_released, false);

  if p_enabled and not v_released then
    raise exception 'Inbound email activation is temporarily locked' using errcode = 'P0001';
  end if;

  select c.inbound_email_alias || '@docs.kuvika.online'
    into v_address
    from public.companies c
   where c.id = p_company_id;

  if v_address is null then
    raise exception 'Company inbound alias is not initialized' using errcode = 'P0001';
  end if;

  v_status := case when p_enabled then 'active' else 'paused' end;

  insert into public.company_email_integrations (
    company_id, inbound_email_address, integration_status, created_at, updated_at
  ) values (p_company_id, v_address, v_status, now(), now())
  on conflict (company_id) do update
    set inbound_email_address = excluded.inbound_email_address,
        integration_status = excluded.integration_status,
        updated_at = now();

  return query select v_address, v_status, v_released;
end;
$$;

revoke all on function public.set_company_inbound_email(uuid, boolean) from public, anon;
grant execute on function public.set_company_inbound_email(uuid, boolean) to authenticated;

-- Align accountant company caps with the agreed limits. Existing 20-seat Pro remains 20;
-- the higher paid tier is capped at 35 rather than the previous 50.
update public.planos
   set max_managed_companies = 20, updated_at = now()
 where audience = 'contabilista' and code = 'accountant_pro';
update public.planos
   set max_managed_companies = 35, updated_at = now()
 where audience = 'contabilista' and code = 'accountant_enterprise';
