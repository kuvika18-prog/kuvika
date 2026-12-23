create or replace function private.kuvika_enforce_whatsapp_number_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_sub public.subscriptions%rowtype;
  v_plan public.planos%rowtype;
  v_cap integer;
  v_count integer;
begin
  if new.status not in ('conectado', 'aguardando_qr') then
    return new;
  end if;

  select *
    into v_sub
  from public.subscriptions
  where subject_type = 'company'
    and company_id = new.company_id
    and status = 'active'
  order by updated_at desc
  limit 1;

  if v_sub.id is null then
    raise exception 'SUBSCRIPTION_NOT_FOUND';
  end if;

  select *
    into v_plan
  from public.planos
  where id = v_sub.plan_id;

  if v_plan.id is null then
    raise exception 'SUBSCRIPTION_PLAN_NOT_FOUND';
  end if;

  v_cap := v_plan.max_whatsapp_numbers;

  -- NULL means unlimited; zero or negative explicitly disables WhatsApp.
  if v_cap is not null and v_cap <= 0 then
    raise exception 'WHATSAPP_NUMBER_LIMIT_REACHED:%', v_cap using errcode = 'P0001';
  end if;

  -- whatsapp_connections has a UNIQUE(company_id) constraint. A Supabase
  -- upsert invokes this BEFORE INSERT trigger before resolving the conflict,
  -- so the existing row for this same company is the row being reconnected,
  -- not an additional WhatsApp number. Ignore it on INSERT/upsert; on UPDATE,
  -- ignore the current row by id and count any other active rows.
  select count(*)
    into v_count
  from public.whatsapp_connections w
  where w.company_id = new.company_id
    and w.status in ('conectado', 'aguardando_qr')
    and (
      tg_op <> 'INSERT'
      and w.id <> new.id
    );

  if v_cap is not null and v_count >= v_cap then
    raise exception 'WHATSAPP_NUMBER_LIMIT_REACHED:%', v_cap using errcode = 'P0001';
  end if;

  return new;
end;
$function$;