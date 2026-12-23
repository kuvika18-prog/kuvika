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
  v_released boolean := false;
  v_plan_id uuid;
  v_plan_limit integer;
  v_plan_eligible boolean := false;
  v_activation_available boolean := false;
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

  select p.id, p.max_email_receipts
    into v_plan_id, v_plan_limit
  from public.companies c
  left join public.planos p on p.id = c.plan_id
  where c.id = p_company_id;

  v_plan_eligible := v_plan_id is not null and v_plan_limit is distinct from 0;

  select s.activation_released into v_released
  from private.inbound_email_runtime_settings s
  where s.singleton = true;
  v_released := coalesce(v_released, false);
  v_activation_available := v_released and v_plan_eligible;

  if p_enabled and not v_activation_available then
    raise exception 'Inbound email activation is unavailable: plan eligibility or controlled-test release is missing'
      using errcode = 'P0001';
  end if;

  v_address := 'receber-' || replace(p_company_id::text, '-', '') || '@docs.kuvika.online';
  v_status := case when p_enabled then 'active' else 'paused' end;

  insert into public.company_email_integrations (
    company_id, inbound_email_address, integration_status, created_at, updated_at
  ) values (p_company_id, v_address, v_status, now(), now())
  on conflict (company_id) do update
    set inbound_email_address = coalesce(public.company_email_integrations.inbound_email_address, excluded.inbound_email_address),
        integration_status = excluded.integration_status,
        updated_at = now();

  return query select v_address, v_status, v_activation_available;
end;
$function$;

revoke all on function public.set_company_inbound_email(uuid, boolean) from public, anon;
grant execute on function public.set_company_inbound_email(uuid, boolean) to authenticated;

insert into public.company_email_integrations (
  company_id, inbound_email_address, integration_status, created_at, updated_at
)
select
  c.id,
  'receber-' || replace(c.id::text, '-', '') || '@docs.kuvika.online',
  'paused',
  now(),
  now()
from public.companies c
on conflict (company_id) do update
set inbound_email_address = coalesce(
      public.company_email_integrations.inbound_email_address,
      excluded.inbound_email_address
    ),
    updated_at = now();