-- Kuvika Phase 2: server-authorized and audited subscription changes.
create or replace function private.kuvika_admin_update_subscription(
 p_subject_type text, p_subject_id uuid, p_plan_id uuid default null,
 p_status text default null, p_days integer default null, p_reason text default null,
 p_is_founder boolean default null, p_founder_price numeric default null
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
 actor_id uuid := auth.uid();
 sub_row public.subscriptions%rowtype;
 plan_audience text;
 old_status text;
 old_plan uuid;
 old_expiry timestamptz;
 new_expiry timestamptz;
begin
 if actor_id is null or not private.kuvika_is_super_admin() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p_subject_type not in ('company','accountant') then raise exception 'INVALID_SUBJECT_TYPE'; end if;
 if p_status is not null and p_status not in ('trial','active','past_due','expired','suspended','cancelled') then raise exception 'INVALID_STATUS'; end if;
 if p_days is not null and (p_days<1 or p_days>3650) then raise exception 'INVALID_DAYS'; end if;
 if p_status='suspended' and nullif(trim(p_reason),'') is null then raise exception 'SUSPENSION_REASON_REQUIRED'; end if;
 if p_subject_type='company' and not exists(select 1 from public.companies where id=p_subject_id) then raise exception 'COMPANY_NOT_FOUND'; end if;
 if p_subject_type='accountant' and not exists(select 1 from public.profiles where id=p_subject_id and role='contabilista') then raise exception 'ACCOUNTANT_NOT_FOUND'; end if;
 if p_plan_id is not null then
  select audience into plan_audience from public.planos where id=p_plan_id and is_active;
  if plan_audience is distinct from (case when p_subject_type='company' then 'empresa' else 'contabilista' end) then raise exception 'PLAN_NOT_AVAILABLE'; end if;
 end if;
 if p_subject_type='company' then
  select * into sub_row from public.subscriptions where subject_type='company' and company_id=p_subject_id for update;
  if not found then insert into public.subscriptions(subject_type,company_id,status) values('company',p_subject_id,'trial') returning * into sub_row; end if;
 else
  select * into sub_row from public.subscriptions where subject_type='accountant' and user_id=p_subject_id for update;
  if not found then insert into public.subscriptions(subject_type,user_id,status) values('accountant',p_subject_id,'trial') returning * into sub_row; end if;
 end if;
 old_status:=sub_row.status; old_plan:=sub_row.plan_id; old_expiry:=sub_row.expires_at;
 new_expiry:=case when p_days is null then sub_row.expires_at else greatest(coalesce(sub_row.expires_at,now()),now())+make_interval(days=>p_days) end;
 update public.subscriptions set plan_id=coalesce(p_plan_id,plan_id),status=coalesce(p_status,status),expires_at=new_expiry,
  manual_override=true,manual_override_reason=coalesce(nullif(trim(p_reason),''),manual_override_reason),
  is_founder_customer=coalesce(p_is_founder,is_founder_customer),
  founder_price_aoa=case when p_is_founder is true then p_founder_price else founder_price_aoa end
 where id=sub_row.id;
 if p_subject_type='company' then
  update public.companies set plan_id=coalesce(p_plan_id,plan_id),
   subscription_status=case coalesce(p_status,old_status) when 'active' then 'ativo' when 'trial' then 'trial' when 'suspended' then 'bloqueado' when 'expired' then 'vencido' when 'past_due' then 'pendente' when 'cancelled' then 'cancelado' else subscription_status end,
   data_expiracao=new_expiry,
   suspended_at=case when coalesce(p_status,old_status)='suspended' then now() when coalesce(p_status,old_status)='active' then null else suspended_at end,
   suspended_reason=case when coalesce(p_status,old_status)='suspended' then nullif(trim(p_reason),'') when coalesce(p_status,old_status)='active' then null else suspended_reason end
  where id=p_subject_id;
 end if;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(actor_id,'subscription_updated',p_subject_type,p_subject_id,jsonb_build_object(
  'old_status',old_status,'new_status',coalesce(p_status,old_status),
  'old_plan_id',old_plan,'new_plan_id',coalesce(p_plan_id,old_plan),
  'old_expires_at',old_expiry,'new_expires_at',new_expiry,
  'days_added',p_days,'reason',nullif(trim(p_reason),''),'founder_customer',p_is_founder,'founder_price_aoa',p_founder_price
 ));
 return jsonb_build_object('ok',true,'subject_type',p_subject_type,'subject_id',p_subject_id,'status',coalesce(p_status,old_status),'plan_id',coalesce(p_plan_id,old_plan),'expires_at',new_expiry);
end;
$$;

create or replace function public.kuvika_admin_update_subscription(
 p_subject_type text, p_subject_id uuid, p_plan_id uuid default null,
 p_status text default null, p_days integer default null, p_reason text default null,
 p_is_founder boolean default false, p_founder_price numeric default null
) returns jsonb language sql security invoker set search_path=''
as $$ select private.kuvika_admin_update_subscription(p_subject_type,p_subject_id,p_plan_id,p_status,p_days,p_reason,p_is_founder,p_founder_price); $$;

revoke all on function private.kuvika_admin_update_subscription(text,uuid,uuid,text,integer,text,boolean,numeric) from public;
grant execute on function private.kuvika_admin_update_subscription(text,uuid,uuid,text,integer,text,boolean,numeric) to authenticated;
revoke all on function public.kuvika_admin_update_subscription(text,uuid,uuid,text,integer,text,boolean,numeric) from public,anon;
grant execute on function public.kuvika_admin_update_subscription(text,uuid,uuid,text,integer,text,boolean,numeric) to authenticated;
