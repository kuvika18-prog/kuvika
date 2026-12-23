create table if not exists private.inbound_email_runtime_settings (
  singleton boolean primary key default true check (singleton),
  activation_released boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid null
);

insert into private.inbound_email_runtime_settings(singleton, activation_released)
values (true, false)
on conflict (singleton) do nothing;

create or replace function public.set_company_inbound_email(
  p_company_id uuid,
  p_enabled boolean default false
)
returns table (
  inbound_email_address text,
  integration_status text,
  activation_available boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_address text;
  v_status text;
  v_released boolean;
  v_plan_limit integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.companies c
    where c.id = p_company_id
      and (
        c.owner_user_id = (select auth.uid())
        or private.has_company_role(c.id, array['owner','manager','operator']::text[])
        or private.is_super_admin()
      )
  ) then
    raise exception 'Not authorized to manage this company inbound email' using errcode = '42501';
  end if;

  select p.max_email_receipts into v_plan_limit
  from public.companies c
  left join public.planos p on p.id = c.plan_id
  where c.id = p_company_id;

  if coalesce(v_plan_limit, 0) <= 0 then
    raise exception 'Inbound email is not included in this company plan' using errcode = 'P0001';
  end if;

  select s.activation_released into v_released
  from private.inbound_email_runtime_settings s
  where s.singleton = true;
  v_released := coalesce(v_released, false);

  if p_enabled and not v_released then
    raise exception 'Inbound email activation is temporarily locked until controlled production tests are completed' using errcode = 'P0001';
  end if;

  v_address := 'receber-' || replace(p_company_id::text, '-', '') || '@docs.kuvika.online';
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
$function$;

revoke all on function public.set_company_inbound_email(uuid, boolean) from public, anon;
grant execute on function public.set_company_inbound_email(uuid, boolean) to authenticated;

create or replace function public.admin_release_inbound_email_activation(p_released boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not private.is_super_admin() then
    raise exception 'Super administrator access required' using errcode = '42501';
  end if;

  insert into private.inbound_email_runtime_settings(singleton, activation_released, updated_at, updated_by)
  values (true, p_released, now(), auth.uid())
  on conflict (singleton) do update
    set activation_released = excluded.activation_released,
        updated_at = now(),
        updated_by = auth.uid();
  return p_released;
end;
$function$;

revoke all on function public.admin_release_inbound_email_activation(boolean) from public, anon;
grant execute on function public.admin_release_inbound_email_activation(boolean) to authenticated;
