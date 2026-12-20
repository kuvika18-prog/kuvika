-- Applied to the external Supabase project as 20261220160803.
-- Additive accountant plan entitlements, collaborator seats and five-year archived history.

alter table public.company_members
  add column if not exists started_at timestamptz not null default now(),
  add column if not exists ended_at timestamptz;
alter table public.accountant_clients
  add column if not exists started_at timestamptz not null default now(),
  add column if not exists ended_at timestamptz,
  add column if not exists revoked_reason text;

update public.company_members set started_at=coalesce(linked_at,created_at,started_at) where role='accountant';
update public.accountant_clients set started_at=coalesce(started_at,created_at,now()) where started_at is null;

create index if not exists company_members_accountant_active_idx on public.company_members(user_id,company_id) where role='accountant' and link_status='ativo';
create index if not exists accountant_clients_history_idx on public.accountant_clients(accountant_user_id,company_id,started_at,ended_at);

update public.subscriptions s
set plan_id=p.id, expires_at=coalesce(s.expires_at,s.started_at+interval '30 days'),
    grace_until=coalesce(s.grace_until,coalesce(s.expires_at,s.started_at+interval '30 days')+interval '3 days'),
    updated_at=now()
from public.planos p
where s.subject_type='accountant' and s.plan_id is null and p.code='accountant_solo' and p.audience='contabilista';

create or replace function private.kuvika_create_accountant_trial()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_plan_id uuid; v_days integer:=30;
begin
 if new.role<>'contabilista' then return new; end if;
 insert into public.accountants(profile_id,professional_name,office_name)
 values(new.id,new.professional_name,new.office) on conflict(profile_id) do nothing;
 select id into v_plan_id from public.planos where code='accountant_solo' and audience='contabilista' and is_active limit 1;
 select greatest(1,coalesce((value->>'trial_days')::integer,30)) into v_days from public.system_settings where key='free_offer';
 insert into public.subscriptions(subject_type,user_id,plan_id,status,started_at,expires_at,grace_until)
 values('accountant',new.id,v_plan_id,'trial',now(),now()+make_interval(days=>v_days),now()+make_interval(days=>v_days+3))
 on conflict(user_id) where subject_type='accountant' do nothing;
 return new;
end $$;

create or replace function private.kuvika_entitlement_check(p_subject_type text,p_subject_id uuid,p_feature text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 s public.subscriptions%rowtype; pl public.planos%rowtype; uid uuid:=(select auth.uid());
 allowed_subject boolean:=false; receipt_cap integer; iban_cap integer; device_cap integer;
 company_cap integer; user_cap integer; used_count integer:=0; resource_count integer:=0;
 feature_enabled boolean:=true; v_grace_until timestamptz;
begin
 if uid is null then return jsonb_build_object('allowed',false,'reason','AUTH_REQUIRED'); end if;
 if p_subject_type='company' then
  allowed_subject:=private.kuvika_is_super_admin()
   or exists(select 1 from public.companies c where c.id=p_subject_id and c.owner_user_id=uid)
   or exists(select 1 from public.company_members m where m.company_id=p_subject_id and m.user_id=uid and m.link_status='ativo');
  select * into s from public.subscriptions where subject_type='company' and company_id=p_subject_id;
 elsif p_subject_type='accountant' then
  allowed_subject:=private.kuvika_is_super_admin() or uid=p_subject_id;
  select * into s from public.subscriptions where subject_type='accountant' and user_id=p_subject_id;
 else return jsonb_build_object('allowed',false,'reason','INVALID_SUBJECT'); end if;
 if not allowed_subject then return jsonb_build_object('allowed',false,'reason','FORBIDDEN'); end if;
 if s.id is null then return jsonb_build_object('allowed',false,'reason','SUBSCRIPTION_NOT_FOUND'); end if;
 if s.status in ('suspended','cancelled') then return jsonb_build_object('allowed',false,'reason','ACCOUNT_SUSPENDED'); end if;
 v_grace_until:=coalesce(s.grace_until,case when s.expires_at is not null then s.expires_at+interval '3 days' end,case when s.status='trial' then s.started_at+interval '33 days' end);
 if s.status in ('trial','past_due','expired') and v_grace_until is not null and now()>v_grace_until then return jsonb_build_object('allowed',false,'reason','SUBSCRIPTION_EXPIRED','grace_until',v_grace_until); end if;
 if s.status='active' and s.expires_at is not null and now()>s.expires_at+interval '3 days' then return jsonb_build_object('allowed',false,'reason','SUBSCRIPTION_EXPIRED','grace_until',s.expires_at+interval '3 days'); end if;
 if s.plan_id is not null then select * into pl from public.planos where id=s.plan_id and is_active=true; end if;
 receipt_cap:=coalesce(s.trial_receipt_limit,pl.max_receipts); iban_cap:=pl.max_ibans; device_cap:=pl.max_devices; company_cap:=pl.max_managed_companies; user_cap:=pl.max_users;
 if p_feature in ('validate_receipt','automatic_validation','whatsapp_automatic') and p_subject_type='company' then
  used_count:=case when s.usage_period_start<date_trunc('month',now()) then 0 else s.receipt_usage end;
  if receipt_cap is not null and used_count>=receipt_cap then return jsonb_build_object('allowed',false,'reason','RECEIPT_LIMIT_REACHED','used',used_count,'limit',receipt_cap); end if;
 end if;
 if p_feature='add_iban' and p_subject_type='company' then
  select count(*) into resource_count from public.bank_accounts where company_id=p_subject_id and is_active and account_type='iban';
  if iban_cap is not null and resource_count>=iban_cap then return jsonb_build_object('allowed',false,'reason','IBAN_LIMIT_REACHED','used',resource_count,'limit',iban_cap,'upgrade_code','empresa_pro'); end if;
 end if;
 if p_feature='add_device' and p_subject_type='company' then
  select count(*) into resource_count from public.kuvika_devices where company_id=p_subject_id and is_active;
  if device_cap is not null and resource_count>=device_cap then return jsonb_build_object('allowed',false,'reason','DEVICE_LIMIT_REACHED','used',resource_count,'limit',device_cap,'upgrade_code','empresa_pro'); end if;
 end if;
 if p_feature='add_user' and p_subject_type='company' then
  select count(*)+1 into resource_count from public.company_members where company_id=p_subject_id and link_status='ativo';
  if user_cap is not null and resource_count>=user_cap then return jsonb_build_object('allowed',false,'reason','USER_LIMIT_REACHED','used',resource_count,'limit',user_cap,'upgrade_code','empresa_pro'); end if;
 end if;
 if p_feature='add_company' and p_subject_type='accountant' then
  select count(distinct company_id) into resource_count from (
   select cm.company_id from public.company_members cm where cm.user_id=p_subject_id and cm.role='accountant' and cm.link_status='ativo'
   union select ac.company_id from public.accountant_clients ac where ac.accountant_user_id=p_subject_id and ac.status='active'
  ) links;
  if company_cap is not null and resource_count>=company_cap then return jsonb_build_object('allowed',false,'reason','COMPANY_LIMIT_REACHED','used',resource_count,'limit',company_cap,'upgrade_code','accountant_pro'); end if;
 end if;
 if p_feature='add_accountant_collaborator' and p_subject_type='accountant' then
  select count(*) into resource_count from public.accountant_team_members where accountant_user_id=p_subject_id and status='active';
  if user_cap is not null and resource_count>=user_cap then return jsonb_build_object('allowed',false,'reason','COLLABORATOR_LIMIT_REACHED','used',resource_count,'limit',user_cap,'upgrade_code','accountant_enterprise'); end if;
 end if;
 if p_feature in ('primavera_export','sage_export','fiscal_zip','csv_export','whatsapp_pending_alerts','whatsapp_automatic','whatsapp_semi_automatic','custom_whatsapp_messages','pdf_reports','excel_reports','vip_setup_included','advanced_excel_export') then
  feature_enabled:=coalesce((pl.features->>p_feature)::boolean,false);
  if p_feature='csv_export' then feature_enabled:=feature_enabled or coalesce((pl.features->>'primavera_export')::boolean,false) or coalesce((pl.features->>'sage_export')::boolean,false) or coalesce((pl.features->>'advanced_excel_export')::boolean,false); end if;
  if not feature_enabled then return jsonb_build_object('allowed',false,'reason','FEATURE_NOT_IN_PLAN','feature',p_feature,'upgrade_code','accountant_pro'); end if;
 end if;
 return jsonb_build_object('allowed',true,'reason',null,'status',s.status,'plan_id',s.plan_id,'receipt_usage',s.receipt_usage,'receipt_limit',receipt_cap,'expires_at',s.expires_at,'grace_until',v_grace_until,'features',coalesce(pl.features,'{}'::jsonb));
end $$;

create table if not exists public.accountant_team_members(
 id uuid primary key default gen_random_uuid(),
 accountant_user_id uuid not null references public.profiles(id) on delete cascade,
 member_user_id uuid not null references public.profiles(id) on delete cascade,
 status text not null default 'active' check(status in ('active','revoked')),
 created_at timestamptz not null default now(), ended_at timestamptz,
 unique(accountant_user_id,member_user_id), check(accountant_user_id<>member_user_id)
);
create index if not exists accountant_team_members_owner_idx on public.accountant_team_members(accountant_user_id,status);
alter table public.accountant_team_members enable row level security;
grant select,insert,update on public.accountant_team_members to authenticated;
drop policy if exists accountant_team_members_owner_manage on public.accountant_team_members;
create policy accountant_team_members_owner_manage on public.accountant_team_members for all to authenticated
using(accountant_user_id=(select auth.uid())) with check(accountant_user_id=(select auth.uid()));

create or replace function private.enforce_accountant_company_entitlement()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_user uuid; v_company uuid; v_active boolean; v_sub public.subscriptions%rowtype; v_plan public.planos%rowtype; v_limit integer; v_count integer; v_grace timestamptz;
begin
 if tg_table_name='company_members' then
  v_user:=new.user_id; v_company:=new.company_id; v_active:=new.role='accountant' and new.link_status='ativo';
  if new.role='accountant' and new.link_status='revogado' then new.ended_at:=coalesce(new.ended_at,now()); elsif new.role='accountant' and new.link_status='ativo' then new.started_at:=coalesce(new.started_at,now()); new.ended_at:=null; end if;
  if tg_op='UPDATE' and old.role='accountant' and old.link_status='ativo' and v_active then return new; end if;
 else
  v_user:=new.accountant_user_id; v_company:=new.company_id; v_active:=new.status='active';
  if v_active then new.started_at:=coalesce(new.started_at,now()); new.ended_at:=null; else new.ended_at:=coalesce(new.ended_at,now()); end if;
  if tg_op='UPDATE' and old.status='active' and v_active then return new; end if;
 end if;
 if not v_active then return new; end if;
 select * into v_sub from public.subscriptions where subject_type='accountant' and user_id=v_user;
 if v_sub.id is null or v_sub.status in ('suspended','cancelled') then raise exception 'Subscrição indisponível. Renove antes de aceitar empresas.' using errcode='42501'; end if;
 v_grace:=coalesce(v_sub.grace_until,case when v_sub.expires_at is not null then v_sub.expires_at+interval '3 days' end,case when v_sub.status='trial' then v_sub.started_at+interval '33 days' end);
 if v_grace is not null and now()>v_grace then raise exception 'Período de tolerância terminado. Renove antes de aceitar empresas.' using errcode='42501'; end if;
 select * into v_plan from public.planos where id=v_sub.plan_id and is_active=true; v_limit:=v_plan.max_managed_companies;
 select count(distinct linked_company_id) into v_count from (
  select cm.company_id linked_company_id from public.company_members cm where cm.user_id=v_user and cm.role='accountant' and cm.link_status='ativo' and cm.company_id<>v_company
  union select ac.company_id from public.accountant_clients ac where ac.accountant_user_id=v_user and ac.status='active' and ac.company_id<>v_company
 ) linked;
 if v_limit is not null and v_count>=v_limit then raise exception 'Limite do plano atingido (% empresas). Faça upgrade para continuar.',v_limit using errcode='42501'; end if;
 return new;
end $$;

drop trigger if exists company_members_enforce_accountant_entitlement on public.company_members;
create trigger company_members_enforce_accountant_entitlement before insert or update on public.company_members for each row execute function private.enforce_accountant_company_entitlement();

create or replace function private.sync_company_member_to_accountant_client()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.role<>'accountant' then return new; end if;
 if new.link_status='ativo' then
  insert into public.accountant_clients(accountant_user_id,company_id,status,linked_by,started_at,ended_at)
  values(new.user_id,new.company_id,'active',new.invited_by,coalesce(new.started_at,now()),null)
  on conflict(accountant_user_id,company_id) do update set status='active',started_at=excluded.started_at,ended_at=null,updated_at=now();
 elsif new.link_status='revogado' then
  update public.accountant_clients set status='revoked',ended_at=coalesce(new.ended_at,now()),updated_at=now()
  where accountant_user_id=new.user_id and company_id=new.company_id;
 end if;
 return new;
end $$;
drop trigger if exists company_members_sync_accountant_client on public.company_members;
create trigger company_members_sync_accountant_client after insert or update of link_status,role on public.company_members for each row execute function private.sync_company_member_to_accountant_client();

drop trigger if exists accountant_clients_enforce_entitlement on public.accountant_clients;
create trigger accountant_clients_enforce_entitlement before insert or update on public.accountant_clients for each row execute function private.enforce_accountant_company_entitlement();

create or replace function private.enforce_accountant_team_seats()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_sub public.subscriptions%rowtype; v_plan public.planos%rowtype; v_count integer; v_grace timestamptz;
begin
 if new.status<>'active' then new.ended_at:=coalesce(new.ended_at,now()); return new; end if;
 select * into v_sub from public.subscriptions where subject_type='accountant' and user_id=new.accountant_user_id;
 if v_sub.id is null or v_sub.status in ('suspended','cancelled') then raise exception 'Subscrição indisponível para colaboradores.' using errcode='42501'; end if;
 v_grace:=coalesce(v_sub.grace_until,case when v_sub.expires_at is not null then v_sub.expires_at+interval '3 days' end,case when v_sub.status='trial' then v_sub.started_at+interval '33 days' end);
 if v_grace is not null and now()>v_grace then raise exception 'Subscrição expirada. Renove antes de adicionar colaboradores.' using errcode='42501'; end if;
 select * into v_plan from public.planos where id=v_sub.plan_id and is_active=true;
 select count(*) into v_count from public.accountant_team_members where accountant_user_id=new.accountant_user_id and status='active' and id<>coalesce(new.id,'00000000-0000-0000-0000-000000000000'::uuid);
 if v_plan.max_users is not null and v_count>=v_plan.max_users then raise exception 'O plano permite no máximo % colaboradores. Faça upgrade.',v_plan.max_users using errcode='42501'; end if;
 new.ended_at:=null; return new;
end $$;
drop trigger if exists accountant_team_members_enforce_seats on public.accountant_team_members;
create trigger accountant_team_members_enforce_seats before insert or update on public.accountant_team_members for each row execute function private.enforce_accountant_team_seats();

drop policy if exists monthly_closings_participant_read on public.monthly_closings;
create policy monthly_closings_participant_read on public.monthly_closings for select to authenticated
using (
 (accountant_user_id=(select auth.uid()) and retention_until>=now() and exists(
   select 1 from public.accountant_clients ac where ac.id=monthly_closings.accountant_client_id
    and ac.accountant_user_id=(select auth.uid()) and ac.started_at<=monthly_closings.created_at
    and (ac.ended_at is null or ac.ended_at>=monthly_closings.created_at)))
 or exists(select 1 from public.companies c where c.id=monthly_closings.company_id and c.owner_user_id=(select auth.uid()))
 or private.has_company_role(monthly_closings.company_id,array['owner','manager'])
 or (select private.kuvika_is_super_admin())
);

drop policy if exists receipts_accountant_active_or_archived_history on public.receipts;
create policy receipts_accountant_active_or_archived_history on public.receipts for select to authenticated
using (
 exists(select 1 from public.accountant_clients ac where ac.company_id=receipts.company_id and ac.accountant_user_id=(select auth.uid()) and ac.status='active')
 or (receipts.is_archived=true and receipts.closing_id is not null and exists(
  select 1 from public.monthly_closings mc join public.accountant_clients ac on ac.id=mc.accountant_client_id
  where mc.id=receipts.closing_id and mc.accountant_user_id=(select auth.uid()) and mc.retention_until>=now()
   and ac.accountant_user_id=(select auth.uid()) and ac.started_at<=mc.created_at and (ac.ended_at is null or ac.ended_at>=mc.created_at)))
);
grant select on public.monthly_closings,public.receipts to authenticated;
