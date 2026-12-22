-- Align all existing entitlement paths with the new free-credit and accountant-seat model.
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('private.kuvika_entitlement_check(text,uuid,text)'::regprocedure);
  v_def := replace(v_def,
    'receipt_cap := coalesce(s.trial_receipt_limit,pl.max_receipts);',
    'receipt_cap := case when pl.code=''empresa_free_trial'' or s.status=''trial'' then coalesce(s.credits_limit,20) else coalesce(s.trial_receipt_limit,pl.max_receipts) end;');
  v_def := replace(v_def,
    'used_count := case when s.usage_period_start<date_trunc(''month'',now()) then 0 else s.receipt_usage end;',
    'used_count := case when pl.code=''empresa_free_trial'' or s.status=''trial'' then s.credits_used else case when s.usage_period_start<date_trunc(''month'',now()) then 0 else s.receipt_usage end end;');
  v_def := replace(v_def,
    'company_cap := pl.max_managed_companies;',
    'company_cap := coalesce(s.max_companies_override,pl.max_managed_companies,5);');
  v_def := replace(v_def,
    'if s.status in (''trial'',''past_due'',''expired'') and v_grace_until is not null and now()>v_grace_until then',
    'if s.credits_expires_at is not null and now()>s.credits_expires_at then return jsonb_build_object(''allowed'',false,''reason'',''TRIAL_EXPIRED'',''expires_at'',s.credits_expires_at); end if;\n  if s.status in (''trial'',''past_due'',''expired'') and v_grace_until is not null and now()>v_grace_until then');
  v_def := replace(v_def,
    '''receipt_usage'',s.receipt_usage,''receipt_limit'',receipt_cap,''expires_at'',s.expires_at,',
    '''receipt_usage'',s.receipt_usage,''receipt_limit'',receipt_cap,''credits_used'',s.credits_used,''credits_limit'',s.credits_limit,''max_companies'',company_cap,''expires_at'',s.expires_at,');
  execute v_def;

  v_def := pg_get_functiondef('private.enforce_accountant_company_entitlement()'::regprocedure);
  v_def := replace(v_def,'v_limit:=v_plan.max_managed_companies;','v_limit:=coalesce(v_sub.max_companies_override,v_plan.max_managed_companies,5);');
  execute v_def;

  v_def := pg_get_functiondef('private.kuvika_admin_update_subscription(text,uuid,uuid,text,integer,text,boolean,numeric)'::regprocedure);
  v_def := replace(v_def,
    'manual_override=true,manual_override_reason=',
    'max_companies_override=case when p_plan_id is not null and p_subject_type=''accountant'' then (select max_managed_companies from public.planos where id=p_plan_id) else max_companies_override end, manual_override=true,manual_override_reason=');
  execute v_def;
end $$;

update public.subscriptions s
set plan_id=p.id,status='active',expires_at=null,grace_until=null,
    max_companies_override=coalesce(s.max_companies_override,5),updated_at=now()
from public.planos p
where s.subject_type='accountant' and p.code='accountant_free'
  and s.status in ('trial','active') and s.manual_override=false;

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
