-- Keep the legacy accountant-link trigger aligned with explicit Super Admin seat overrides.
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('private.enforce_accountant_company_entitlement()'::regprocedure);
  v_def := replace(v_def,'v_limit:=v_plan.max_managed_companies;','v_limit:=coalesce(v_sub.max_companies_override,v_plan.max_managed_companies,5);');
  execute v_def;
end $$;

update public.subscriptions s
set plan_id=p.id,status='active',expires_at=null,grace_until=null,
    max_companies_override=coalesce(s.max_companies_override,5),updated_at=now()
from public.planos p
where s.subject_type='accountant' and p.code='accountant_free'
  and s.status in ('trial','active') and s.manual_override=false;

create or replace function private.kuvika_admin_adjust_trial_credits(p_company_id uuid,p_delta integer,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor uuid:=auth.uid(); v_sub public.subscriptions%rowtype; v_new_limit integer;
begin
  if v_actor is null or not private.kuvika_is_super_admin() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if p_delta=0 or abs(p_delta)>500 then raise exception 'INVALID_CREDIT_DELTA'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'REASON_REQUIRED'; end if;
  select * into v_sub from public.subscriptions where subject_type='company' and company_id=p_company_id for update;
  if v_sub.id is null then raise exception 'SUBSCRIPTION_NOT_FOUND'; end if;
  v_new_limit:=greatest(v_sub.credits_used,coalesce(v_sub.credits_limit,20)+p_delta);
  update public.subscriptions set credits_limit=v_new_limit,updated_at=now() where id=v_sub.id;
  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(v_actor,'trial_credits_adjusted','company',p_company_id,
    jsonb_build_object('delta',p_delta,'old_limit',v_sub.credits_limit,'new_limit',v_new_limit,'reason',trim(p_reason)));
  return jsonb_build_object('ok',true,'credits_limit',v_new_limit,'credits_used',v_sub.credits_used);
end $$;
revoke all on function private.kuvika_admin_adjust_trial_credits(uuid,integer,text) from public,anon,authenticated;
grant execute on function private.kuvika_admin_adjust_trial_credits(uuid,integer,text) to authenticated;
create or replace function public.kuvika_admin_adjust_trial_credits(p_company_id uuid,p_delta integer,p_reason text)
returns jsonb language sql security invoker set search_path=''
as $$ select private.kuvika_admin_adjust_trial_credits(p_company_id,p_delta,p_reason); $$;
revoke all on function public.kuvika_admin_adjust_trial_credits(uuid,integer,text) from public,anon;
grant execute on function public.kuvika_admin_adjust_trial_credits(uuid,integer,text) to authenticated;

create or replace function private.kuvika_admin_set_accountant_company_cap(p_accountant_user_id uuid,p_max_companies integer,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor uuid:=auth.uid(); v_old integer;
begin
  if v_actor is null or not private.kuvika_is_super_admin() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if p_max_companies is not null and (p_max_companies<1 or p_max_companies>1000) then raise exception 'INVALID_COMPANY_CAP'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'REASON_REQUIRED'; end if;
  select max_companies_override into v_old from public.subscriptions
    where subject_type='accountant' and user_id=p_accountant_user_id for update;
  if not found then raise exception 'SUBSCRIPTION_NOT_FOUND'; end if;
  update public.subscriptions set max_companies_override=p_max_companies,updated_at=now()
    where subject_type='accountant' and user_id=p_accountant_user_id;
  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
    values(v_actor,'accountant_company_cap_updated','accountant',p_accountant_user_id,
      jsonb_build_object('old_limit',v_old,'new_limit',p_max_companies,'reason',trim(p_reason)));
  return jsonb_build_object('ok',true,'max_companies',p_max_companies);
end $$;
revoke all on function private.kuvika_admin_set_accountant_company_cap(uuid,integer,text) from public,anon,authenticated;
grant execute on function private.kuvika_admin_set_accountant_company_cap(uuid,integer,text) to authenticated;
create or replace function public.kuvika_admin_set_accountant_company_cap(p_accountant_user_id uuid,p_max_companies integer,p_reason text)
returns jsonb language sql security invoker set search_path=''
as $$ select private.kuvika_admin_set_accountant_company_cap(p_accountant_user_id,p_max_companies,p_reason); $$;
revoke all on function public.kuvika_admin_set_accountant_company_cap(uuid,integer,text) from public,anon;
grant execute on function public.kuvika_admin_set_accountant_company_cap(uuid,integer,text) to authenticated;
