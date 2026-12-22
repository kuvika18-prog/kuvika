-- Complete the plan feature gates and expose the verified webhook processor only to service_role.
alter table public.planos add column if not exists max_whatsapp_numbers integer;
update public.planos set max_whatsapp_numbers=1 where code in ('empresa_free_trial','empresa_basico');
update public.planos set max_whatsapp_numbers=2 where code='empresa_pro';
update public.planos set max_whatsapp_numbers=null where code='empresa_premium';

create or replace function private.kuvika_enforce_custom_receipt_categories()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_plan public.planos%rowtype; v_sub public.subscriptions%rowtype;
begin
  if new.is_system then return new; end if;
  select * into v_sub from public.subscriptions where subject_type='company' and company_id=new.company_id;
  if v_sub.id is null then raise exception 'SUBSCRIPTION_NOT_FOUND'; end if;
  select * into v_plan from public.planos where id=v_sub.plan_id;
  if coalesce((v_plan.features->>'custom_categories')::boolean,false) is not true then
    raise exception 'CUSTOM_CATEGORIES_NOT_INCLUDED_IN_PLAN' using errcode='42501';
  end if;
  return new;
end $$;
drop trigger if exists receipt_categories_plan_guard on public.receipt_categories;
create trigger receipt_categories_plan_guard before insert or update of is_system,company_id
on public.receipt_categories for each row execute function private.kuvika_enforce_custom_receipt_categories();

create or replace function private.kuvika_enforce_whatsapp_number_limit()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_plan public.planos%rowtype; v_sub public.subscriptions%rowtype; v_cap integer; v_count integer;
begin
  if new.status not in ('conectado','aguardando_qr') then return new; end if;
  select * into v_sub from public.subscriptions where subject_type='company' and company_id=new.company_id;
  if v_sub.id is null then raise exception 'SUBSCRIPTION_NOT_FOUND'; end if;
  select * into v_plan from public.planos where id=v_sub.plan_id;
  v_cap:=v_plan.max_whatsapp_numbers;
  select count(*) into v_count from public.whatsapp_connections w
    where w.company_id=new.company_id and w.status in ('conectado','aguardando_qr') and w.id<>coalesce(new.id,'00000000-0000-0000-0000-000000000000'::uuid);
  if v_cap is not null and v_count>=v_cap then
    raise exception 'WHATSAPP_NUMBER_LIMIT_REACHED:%',v_cap using errcode='P0001';
  end if;
  return new;
end $$;
drop trigger if exists whatsapp_connections_plan_guard on public.whatsapp_connections;
create trigger whatsapp_connections_plan_guard before insert or update of status,company_id
on public.whatsapp_connections for each row execute function private.kuvika_enforce_whatsapp_number_limit();

create or replace function public.kuvika_process_kursinha_event(p_payload jsonb)
returns jsonb language sql security invoker set search_path=''
as $$ select private.kuvika_process_kursinha_event(p_payload); $$;
revoke all on function public.kuvika_process_kursinha_event(jsonb) from public,anon,authenticated;
grant execute on function public.kuvika_process_kursinha_event(jsonb) to service_role;

