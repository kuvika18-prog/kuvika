-- Kuvika Phase 2: audited, server-authorized subscription operations.
create or replace function private.kuvika_admin_update_subscription(
  p_subject_type text,
  p_subject_id uuid,
  p_plan_id uuid default null,
  p_status text default null,
  p_days integer default null,
  p_reason text default null,
  p_is_founder boolean default false,
  p_founder_price numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_sub public.subscriptions%rowtype;
  v_old_status text;
  v_old_plan uuid;
  v_old_expiry timestamptz;
  v_new_expiry timestamptz;
  v_plan_audience text;
  v_company_id uuid;
begin
  if v_actor is null or not private.kuvika_is_super_admin() then
    raise exception 'FORBIDDEN: super administrator required' using errcode='42501';
  end if;
  if p_subject_type not in ('company','accountant') then
    raise exception 'INVALID_SUBJECT_TYPE';
  end if;
  if p_status is not null and p_status not in ('trial','active','past_due','expired','suspended','cancelled') then
    raise exception 'INVALID_SUBSCRIPTION_STATUS';
  end if;
  if p_days is not null and (p_days < 1 or p_days > 3650) then
    raise exception 'DAYS_OUT_OF_RANGE';
  end if;
  if coalesce(p_status,'')='suspended' and nullif(trim(p_reason),'') is null then
    raise exception 'SUSPENSION_REASON_REQUIRED';
  end if;

  if p_subject_type='company' then
    select id into v_company_id from public.companies where id=p_subject_id;
    if v_company_id is null then raise exception 'COMPANY_NOT_FOUND'; end if;
  else
    if not exists(select 1 from public.profiles where id=p_subject_id and role='contabilista') then
      raise exception 'ACCOUNTANT_NOT_FOUND';
    end if;
  end if;

  if p_plan_id is not null then
    select audience into v_plan_audience from public.planos where id=p_plan_id and is_active=true;
    if v_plan_audience is null or v_plan_audience <> case when p_subject_type='company' then 'empresa' else 'contabilista' end then
      raise exception 'PLAN_NOT_AVAILABLE_FOR_SUBJECT';
    end if;
  end if;

  if p_subject_type='company' then
    select * into v_sub from public.subscriptions where subject_type='company' and company_id=p_subject_id for update;
    if v_sub.id is null then
      insert into public.subscriptions(subject_type,company_id,status)
      values('company',p_subject_id,'trial') returning * into v_sub;
    end if;
  else
    select * into v_sub from public.subscriptions where subject_type='accountant' and user_id=p_subject_id for update;
    if v_sub.id is null then
      insert into public.subscriptions(subject_type,user_id,status)
      values('accountant',p_subject_id,'trial') returning * into v_sub;
    end if;
  end if;

  v_old_status := v_sub.status;
  v_old_plan := v_sub.plan_id;
  v_old_expiry := v_sub.expires_at;
  v_new_expiry := case
    when p_days is not null then greatest(coalesce(v_sub.expires_at,now()),now()) + make_interval(days=>p_days)
    else v_sub.expires_at
  end;

  update public.subscriptions
  set plan_id=coalesce(p_plan_id,plan_id),
      status=coalesce(p_status,status),
      expires_at=v_new_expiry,
      manual_override=true,
      manual_override_reason=coalesce(nullif(trim(p_reason),''),manual_override_reason),
      is_founder_customer=coalesce(p_is_founder,is_founder_customer),
      founder_price_aoa=case when p_is_founder then p_founder_price else founder_price_aoa end,
      started_at=case when p_status='active' and status in ('expired','cancelled','suspended') then now() else started_at end
  where id=v_sub.id;

  if p_subject_type='company' then
    update public.companies
    set plan_id=coalesce(p_plan_id,plan_id),
        subscription_status=case coalesce(p_status,v_old_status)
          when 'active' then 'ativo'
          when 'trial' then 'trial'
          when 'suspended' then 'bloqueado'
          when 'expired' then 'vencido'
          when 'past_due' then 'pendente'
          when 'cancelled' then 'cancelado'
          else subscription_status end,
        data_expiracao=v_new_expiry,
        suspended_at=case when coalesce(p_status,v_old_status)='suspended' then now() when coalesce(p_status,v_old_status)='active' then null else suspended_at end,
        suspended_reason=case when coalesce(p_status,v_old_status)='suspended' then nullif(trim(p_reason),'') when coalesce(p_status,v_old_status)='active' then null else suspended_reason end
    where id=p_subject_id;
  end if;

  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(
    v_actor,
    'subscription_updated',
    p_subject_type,
    p_subject_id,
    jsonb_build_object(
      'old_status',v_old_status,
      'new_status',coalesce(p_status,v_old_status),
      'old_plan_id',v_old_plan,
      'new_plan_id',coalesce(p_plan_id,v_old_plan),
      'old_expires_at',v_old_expiry,
      'new_expires_at',v_new_expiry,
      'days_added',p_days,
      'reason',nullif(trim(p_reason),''),
      'founder_customer',p_is_founder,
      'founder_price_aoa',case when p_is_founder then p_founder_price else null end
    )
  );

  return jsonb_build_object('ok',true,'subject_type',p_subject_type,'subject_id',p_subject_id,
    'status',coalesce(p_status,v_old_status),'plan_id',coalesce(p_plan_id,v_old_plan),'expires_at',v_new_expiry);
end;
$$;
revoke all on function private.kuvika_admin_update_subscription(text,uuid,uuid,text,integer,text,boolean,numeric) from public;
grant execute on function private.kuvika_admin_update_subscription(text,uuid,uuid,text,integer,text,boolean,numeric) to authenticated;

create or replace function public.kuvika_admin_update_subscription(
  p_subject_type text,
  p_subject_id uuid,
  p_plan_id uuid default null,
  p_status text default null,
  p_days integer default null,
  p_reason text default null,
  p_is_founder boolean default false,
  p_founder_price numeric default null
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.kuvika_admin_update_subscription(
    p_subject_type,p_subject_id,p_plan_id,p_status,p_days,p_reason,p_is_founder,p_founder_price
  );
$$;
revoke all on function public.kuvika_admin_update_subscription(text,uuid,uuid,text,integer,text,boolean,numeric) from public, anon;
grant execute on function public.kuvika_admin_update_subscription(text,uuid,uuid,text,integer,text,boolean,numeric) to authenticated;
