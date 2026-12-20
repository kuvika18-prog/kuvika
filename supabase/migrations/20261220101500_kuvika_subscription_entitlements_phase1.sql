-- Kuvika Phase 1: commercial plans, subscription records and entitlement foundation.
-- Additive migration: preserves the existing companies/profiles/receipts model.

create schema if not exists private;

alter table public.planos
  add column if not exists code text,
  add column if not exists audience text,
  add column if not exists max_receipts integer,
  add column if not exists max_ibans integer,
  add column if not exists max_devices integer,
  add column if not exists max_users integer,
  add column if not exists max_managed_companies integer,
  add column if not exists setup_fee_aoa numeric(14,2) not null default 0,
  add column if not exists checkout_url text,
  add column if not exists features jsonb not null default '{}'::jsonb,
  add column if not exists display_order integer not null default 100,
  add column if not exists highlighted boolean not null default false;

create unique index if not exists planos_code_uidx on public.planos(code) where code is not null;
create index if not exists planos_audience_order_idx on public.planos(audience,display_order) where is_active;

create table if not exists public.accountants (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  professional_name text,
  office_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.accountant_clients (
  id uuid primary key default gen_random_uuid(),
  accountant_user_id uuid not null references public.profiles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  status text not null default 'active' check(status in ('active','pending','revoked')),
  linked_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(accountant_user_id,company_id)
);
create index if not exists accountant_clients_company_idx on public.accountant_clients(company_id,status);
create index if not exists accountant_clients_accountant_idx on public.accountant_clients(accountant_user_id,status);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  subject_type text not null check(subject_type in ('company','accountant')),
  company_id uuid references public.companies(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  plan_id uuid references public.planos(id) on delete restrict,
  status text not null default 'trial' check(status in ('trial','active','past_due','expired','suspended','cancelled')),
  started_at timestamptz not null default now(),
  expires_at timestamptz,
  grace_until timestamptz,
  billing_period_days integer not null default 30 check(billing_period_days>0),
  receipt_usage integer not null default 0 check(receipt_usage>=0),
  usage_period_start timestamptz not null default date_trunc('month',now()),
  trial_receipt_limit integer,
  is_founder_customer boolean not null default false,
  founder_price_aoa numeric(14,2),
  manual_override boolean not null default false,
  manual_override_reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscriptions_subject_shape check(
    (subject_type='company' and company_id is not null and user_id is null)
    or (subject_type='accountant' and user_id is not null and company_id is null)
  )
);
create unique index if not exists subscriptions_company_uidx on public.subscriptions(company_id) where subject_type='company';
create unique index if not exists subscriptions_accountant_uidx on public.subscriptions(user_id) where subject_type='accountant';
create index if not exists subscriptions_status_expiry_idx on public.subscriptions(status,expires_at);

create table if not exists public.pgc_accounts (
  id uuid primary key default gen_random_uuid(),
  accountant_user_id uuid not null references public.profiles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  bank_account_id uuid not null references public.bank_accounts(id) on delete cascade,
  account_code text not null,
  account_name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(accountant_user_id,bank_account_id)
);
create index if not exists pgc_accounts_company_idx on public.pgc_accounts(company_id);

create table if not exists public.kuvika_devices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  device_key_hash text not null,
  device_label text,
  app_version text,
  notification_permission boolean not null default false,
  last_seen_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(company_id,device_key_hash)
);
create index if not exists kuvika_devices_company_active_idx on public.kuvika_devices(company_id) where is_active;

create table if not exists public.system_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  description text,
  is_public boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.system_settings(key,value,description,is_public) values
('free_offer','{"mode":"days","trial_days":30,"receipt_limit":15,"button_label_days":"Criar conta e usar grátis por 30 dias","button_label_volume":"Validar 15 comprovativos grátis"}'::jsonb,'Oferta gratuita global para novos registos.',true)
on conflict(key) do nothing;

insert into public.planos
(code,audience,nome,descricao,preco_mensal,limite_comprovativos,limite_ibans,max_receipts,max_ibans,max_devices,max_users,max_managed_companies,setup_fee_aoa,features,display_order,highlighted,is_active)
values
('empresa_enterprise','empresa','Escala / Enterprise','Comprovativos, IBANs, dispositivos e utilizadores ilimitados; WhatsApp automático e Setup VIP.',150000,2147483647,2147483647,null,null,null,null,null,0,'{"whatsapp_automatic":true,"custom_whatsapp_messages":true,"pdf_reports":true,"excel_reports":true,"vip_setup_included":true}'::jsonb,1,false,true),
('empresa_pro','empresa','Pro','Até 1.000 comprovativos, 3 IBANs, 3 dispositivos e 3 utilizadores.',55000,1000,3,1000,3,3,3,null,0,'{"whatsapp_automatic":true,"pdf_reports":true,"excel_reports":true,"vip_setup_included":false}'::jsonb,2,true,true),
('empresa_arranque','empresa','Arranque','Até 200 comprovativos, 1 IBAN, 1 dispositivo e 1 utilizador.',15000,200,1,200,1,1,1,null,0,'{"whatsapp_automatic":false,"whatsapp_semi_automatic":true,"pdf_reports":false,"excel_reports":false,"vip_setup_included":false}'::jsonb,3,false,true),
('accountant_enterprise','contabilista','Gabinete Enterprise','Até 50 empresas, exportação Primavera/Sage, pacote fiscal ZIP e colaboradores ilimitados.',150000,2147483647,2147483647,null,null,null,null,50,0,'{"primavera_export":true,"sage_export":true,"fiscal_zip":true,"whatsapp_pending_alerts":true,"advanced_excel_export":true}'::jsonb,1,false,true),
('accountant_pro','contabilista','Gabinete Pro','Até 15 empresas, exportação Primavera/Sage, pacote fiscal ZIP e 4 colaboradores.',55000,2147483647,2147483647,null,null,null,4,15,0,'{"primavera_export":true,"sage_export":true,"fiscal_zip":true,"whatsapp_pending_alerts":true,"advanced_excel_export":true}'::jsonb,2,true,true),
('accountant_solo','contabilista','Contabilista Solo','Até 3 empresas, comprovativos sincronizados e exportação CSV básica.',15000,2147483647,2147483647,null,null,null,1,3,0,'{"primavera_export":false,"sage_export":false,"fiscal_zip":false,"csv_export":true,"whatsapp_pending_alerts":false}'::jsonb,3,false,true)
on conflict(code) where code is not null do update set
 audience=excluded.audience,nome=excluded.nome,descricao=excluded.descricao,preco_mensal=excluded.preco_mensal,
 limite_comprovativos=excluded.limite_comprovativos,limite_ibans=excluded.limite_ibans,
 max_receipts=excluded.max_receipts,max_ibans=excluded.max_ibans,max_devices=excluded.max_devices,
 max_users=excluded.max_users,max_managed_companies=excluded.max_managed_companies,
 setup_fee_aoa=excluded.setup_fee_aoa,features=excluded.features,display_order=excluded.display_order,
 highlighted=excluded.highlighted,is_active=true;

create or replace function private.kuvika_is_super_admin()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='super_admin' and p.is_active=true); $$;
revoke all on function private.kuvika_is_super_admin() from public;
grant usage on schema private to authenticated;
grant execute on function private.kuvika_is_super_admin() to authenticated;

create or replace function public.kuvika_touch_updated_at()
returns trigger language plpgsql set search_path=''
as $$ begin new.updated_at:=now(); return new; end; $$;

do $$
declare t text;
begin
  foreach t in array array['accountants','accountant_clients','subscriptions','pgc_accounts','kuvika_devices','system_settings'] loop
    execute format('drop trigger if exists %I_touch_updated_at on public.%I',t,t);
    execute format('create trigger %I_touch_updated_at before update on public.%I for each row execute function public.kuvika_touch_updated_at()',t,t);
  end loop;
end $$;

create or replace function private.kuvika_create_company_trial()
returns trigger language plpgsql security definer set search_path=''
as $$
declare offer jsonb;
begin
 select value into offer from public.system_settings where key='free_offer';
 if offer is null then offer:='{"mode":"days","trial_days":30,"receipt_limit":15}'::jsonb; end if;
 insert into public.subscriptions(subject_type,company_id,status,started_at,expires_at,trial_receipt_limit)
 values('company',new.id,'trial',now(),
   case when offer->>'mode'='days' then now()+make_interval(days=>greatest(1,coalesce((offer->>'trial_days')::integer,30))) end,
   case when offer->>'mode'='volume' then greatest(1,coalesce((offer->>'receipt_limit')::integer,15)) end)
 on conflict(company_id) where subject_type='company' do nothing;
 return new;
end $$;
drop trigger if exists companies_create_trial_subscription on public.companies;
create trigger companies_create_trial_subscription after insert on public.companies for each row execute function private.kuvika_create_company_trial();

create or replace function private.kuvika_create_accountant_trial()
returns trigger language plpgsql security definer set search_path=''
as $$
declare offer jsonb;
begin
 if new.role<>'contabilista' then return new; end if;
 insert into public.accountants(profile_id,professional_name,office_name)
 values(new.id,new.professional_name,new.office) on conflict(profile_id) do nothing;
 select value into offer from public.system_settings where key='free_offer';
 if offer is null then offer:='{"mode":"days","trial_days":30,"receipt_limit":15}'::jsonb; end if;
 insert into public.subscriptions(subject_type,user_id,status,started_at,expires_at,trial_receipt_limit)
 values('accountant',new.id,'trial',now(),
   case when offer->>'mode'='days' then now()+make_interval(days=>greatest(1,coalesce((offer->>'trial_days')::integer,30))) end,
   case when offer->>'mode'='volume' then greatest(1,coalesce((offer->>'receipt_limit')::integer,15)) end)
 on conflict(user_id) where subject_type='accountant' do nothing;
 return new;
end $$;
drop trigger if exists profiles_create_accountant_trial on public.profiles;
create trigger profiles_create_accountant_trial after insert on public.profiles for each row execute function private.kuvika_create_accountant_trial();

insert into public.accountants(profile_id,professional_name,office_name)
select id,professional_name,office from public.profiles where role='contabilista' on conflict(profile_id) do nothing;

insert into public.subscriptions(subject_type,company_id,plan_id,status,started_at,expires_at)
select 'company',c.id,c.plan_id,
 case when c.subscription_status='ativo' then 'active' when c.subscription_status='bloqueado' then 'suspended' when c.subscription_status='vencido' then 'expired' else 'trial' end,
 coalesce(c.created_at,now()),coalesce(c.data_expiracao,c.trial_ends_at,
   case when c.subscription_status='trial' then coalesce(c.created_at,now())+interval '30 days' end)
from public.companies c
where not exists(select 1 from public.subscriptions s where s.subject_type='company' and s.company_id=c.id);

insert into public.subscriptions(subject_type,user_id,status,started_at,expires_at)
select 'accountant',p.id,'trial',coalesce(p.created_at,now()),coalesce(p.created_at,now())+interval '30 days'
from public.profiles p where p.role='contabilista'
and not exists(select 1 from public.subscriptions s where s.subject_type='accountant' and s.user_id=p.id);

insert into public.accountant_clients(accountant_user_id,company_id,status,linked_by)
select contabilista_id,company_id,'active',contabilista_id from public.company_fiscal_profiles
on conflict(accountant_user_id,company_id) do nothing;

update public.subscriptions s set plan_id=c.plan_id
from public.companies c where s.subject_type='company' and s.company_id=c.id and s.plan_id is distinct from c.plan_id;

update public.subscriptions s set receipt_usage=x.used,usage_period_start=date_trunc('month',now())
from (select c.id company_id,count(r.id)::integer used from public.companies c
 left join public.receipts r on r.company_id=c.id and r.created_at>=date_trunc('month',now()) group by c.id) x
where s.subject_type='company' and s.company_id=x.company_id;

create or replace function private.kuvika_increment_receipt_usage()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 update public.subscriptions set
 receipt_usage=case when usage_period_start<date_trunc('month',now()) then 1 else receipt_usage+1 end,
 usage_period_start=date_trunc('month',now())
 where subject_type='company' and company_id=new.company_id;
 return new;
end $$;
drop trigger if exists receipts_increment_subscription_usage on public.receipts;
create trigger receipts_increment_subscription_usage after insert on public.receipts for each row execute function private.kuvika_increment_receipt_usage();

create or replace function private.kuvika_entitlement_check(p_subject_type text,p_subject_id uuid,p_feature text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare s public.subscriptions%rowtype; pl public.planos%rowtype; uid uuid:=(select auth.uid());
 allowed_subject boolean:=false; receipt_cap integer; iban_cap integer; device_cap integer; company_cap integer;
 used_count integer:=0; resource_count integer:=0; feature_enabled boolean:=true;
begin
 if uid is null then return jsonb_build_object('allowed',false,'reason','AUTH_REQUIRED'); end if;
 if p_subject_type='company' then
  allowed_subject:=private.kuvika_is_super_admin()
   or exists(select 1 from public.companies c where c.id=p_subject_id and c.owner_user_id=uid)
   or exists(select 1 from public.company_members m where m.company_id=p_subject_id and m.user_id=uid and m.link_status='ativo');
  select * into s from public.subscriptions where subject_type='company' and company_id=p_subject_id for update;
 elsif p_subject_type='accountant' then
  allowed_subject:=private.kuvika_is_super_admin() or uid=p_subject_id;
  select * into s from public.subscriptions where subject_type='accountant' and user_id=p_subject_id for update;
 else return jsonb_build_object('allowed',false,'reason','INVALID_SUBJECT'); end if;
 if not allowed_subject then return jsonb_build_object('allowed',false,'reason','FORBIDDEN'); end if;
 if s.id is null then return jsonb_build_object('allowed',false,'reason','SUBSCRIPTION_NOT_FOUND'); end if;
 if s.status='suspended' then return jsonb_build_object('allowed',false,'reason','ACCOUNT_SUSPENDED'); end if;
 if s.status in ('expired','cancelled') then return jsonb_build_object('allowed',false,'reason','SUBSCRIPTION_EXPIRED'); end if;
 if s.status='past_due' and (s.grace_until is null or now()>s.grace_until) then return jsonb_build_object('allowed',false,'reason','PAYMENT_GRACE_EXPIRED'); end if;
 if s.status='trial' and s.expires_at is not null and now()>s.expires_at then return jsonb_build_object('allowed',false,'reason','TRIAL_EXPIRED'); end if;
 if s.plan_id is not null then select * into pl from public.planos where id=s.plan_id and is_active=true; end if;
 receipt_cap:=coalesce(s.trial_receipt_limit,pl.max_receipts); iban_cap:=pl.max_ibans;
 device_cap:=pl.max_devices; company_cap:=pl.max_managed_companies;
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
 if p_feature='add_company' and p_subject_type='accountant' then
  select count(*) into resource_count from public.accountant_clients where accountant_user_id=p_subject_id and status='active';
  if company_cap is not null and resource_count>=company_cap then return jsonb_build_object('allowed',false,'reason','COMPANY_LIMIT_REACHED','used',resource_count,'limit',company_cap,'upgrade_code','accountant_pro'); end if;
 end if;
 if p_feature in ('primavera_export','sage_export','fiscal_zip','csv_export','whatsapp_pending_alerts') then
  feature_enabled:=coalesce((pl.features->>p_feature)::boolean,false);
  if not feature_enabled then return jsonb_build_object('allowed',false,'reason','FEATURE_NOT_IN_PLAN','feature',p_feature); end if;
 end if;
 return jsonb_build_object('allowed',true,'reason',null,'status',s.status,'plan_id',s.plan_id,
  'receipt_usage',s.receipt_usage,'receipt_limit',receipt_cap,'expires_at',s.expires_at,
  'grace_until',s.grace_until,'features',coalesce(pl.features,'{}'::jsonb));
end $$;
revoke all on function private.kuvika_entitlement_check(text,uuid,text) from public;
grant execute on function private.kuvika_entitlement_check(text,uuid,text) to authenticated;

create or replace function public.kuvika_check_entitlement(p_subject_type text,p_subject_id uuid,p_feature text)
returns jsonb language sql volatile security invoker set search_path=''
as $$ select private.kuvika_entitlement_check(p_subject_type,p_subject_id,p_feature); $$;
revoke all on function public.kuvika_check_entitlement(text,uuid,text) from public;
grant execute on function public.kuvika_check_entitlement(text,uuid,text) to authenticated;

alter table public.accountants enable row level security;
alter table public.accountant_clients enable row level security;
alter table public.subscriptions enable row level security;
alter table public.pgc_accounts enable row level security;
alter table public.kuvika_devices enable row level security;
alter table public.system_settings enable row level security;
alter table public.planos enable row level security;

drop policy if exists planos_public_active_read on public.planos;
create policy planos_public_active_read on public.planos for select to anon,authenticated using(is_active);
drop policy if exists planos_admin_write on public.planos;
create policy planos_admin_write on public.planos for all to authenticated using((select private.kuvika_is_super_admin())) with check((select private.kuvika_is_super_admin()));

drop policy if exists accountants_self_or_admin_read on public.accountants;
create policy accountants_self_or_admin_read on public.accountants for select to authenticated using(profile_id=(select auth.uid()) or (select private.kuvika_is_super_admin()));
drop policy if exists accountants_self_update on public.accountants;
create policy accountants_self_update on public.accountants for update to authenticated using(profile_id=(select auth.uid()) or (select private.kuvika_is_super_admin())) with check(profile_id=(select auth.uid()) or (select private.kuvika_is_super_admin()));

drop policy if exists accountant_clients_participant_read on public.accountant_clients;
create policy accountant_clients_participant_read on public.accountant_clients for select to authenticated using(
 accountant_user_id=(select auth.uid())
 or exists(select 1 from public.companies c where c.id=company_id and c.owner_user_id=(select auth.uid()))
 or exists(select 1 from public.company_members m where m.company_id=company_id and m.user_id=(select auth.uid()) and m.link_status='ativo')
 or (select private.kuvika_is_super_admin()));
drop policy if exists accountant_clients_admin_insert on public.accountant_clients;
create policy accountant_clients_admin_insert on public.accountant_clients for insert to authenticated with check(
 exists(select 1 from public.companies c where c.id=company_id and c.owner_user_id=(select auth.uid()))
 or (select private.kuvika_is_super_admin()));
drop policy if exists accountant_clients_participant_update on public.accountant_clients;
create policy accountant_clients_participant_update on public.accountant_clients for update to authenticated
using(exists(select 1 from public.companies c where c.id=company_id and c.owner_user_id=(select auth.uid())) or (select private.kuvika_is_super_admin()))
with check(exists(select 1 from public.companies c where c.id=company_id and c.owner_user_id=(select auth.uid())) or (select private.kuvika_is_super_admin()));

drop policy if exists subscriptions_owner_read on public.subscriptions;
create policy subscriptions_owner_read on public.subscriptions for select to authenticated using(
 (subject_type='accountant' and user_id=(select auth.uid()))
 or (subject_type='company' and (
  exists(select 1 from public.companies c where c.id=company_id and c.owner_user_id=(select auth.uid()))
  or exists(select 1 from public.company_members m where m.company_id=company_id and m.user_id=(select auth.uid()) and m.link_status='ativo')
  or exists(select 1 from public.accountant_clients ac where ac.company_id=company_id and ac.accountant_user_id=(select auth.uid()) and ac.status='active')))
 or (select private.kuvika_is_super_admin()));

drop policy if exists pgc_accounts_accountant_read on public.pgc_accounts;
create policy pgc_accounts_accountant_read on public.pgc_accounts for select to authenticated using(accountant_user_id=(select auth.uid()) or (select private.kuvika_is_super_admin()));
drop policy if exists pgc_accounts_accountant_write on public.pgc_accounts;
create policy pgc_accounts_accountant_write on public.pgc_accounts for all to authenticated
using((accountant_user_id=(select auth.uid()) and exists(select 1 from public.accountant_clients ac where ac.accountant_user_id=(select auth.uid()) and ac.company_id=pgc_accounts.company_id and ac.status='active')) or (select private.kuvika_is_super_admin()))
with check((accountant_user_id=(select auth.uid()) and exists(select 1 from public.accountant_clients ac where ac.accountant_user_id=(select auth.uid()) and ac.company_id=pgc_accounts.company_id and ac.status='active')) or (select private.kuvika_is_super_admin()));

drop policy if exists kuvika_devices_company_read on public.kuvika_devices;
create policy kuvika_devices_company_read on public.kuvika_devices for select to authenticated using(user_id=(select auth.uid()) or exists(select 1 from public.companies c where c.id=company_id and c.owner_user_id=(select auth.uid())) or (select private.kuvika_is_super_admin()));
drop policy if exists kuvika_devices_company_insert on public.kuvika_devices;
create policy kuvika_devices_company_insert on public.kuvika_devices for insert to authenticated with check(user_id=(select auth.uid()) and exists(select 1 from public.companies c where c.id=company_id and c.owner_user_id=(select auth.uid())));
drop policy if exists kuvika_devices_company_update on public.kuvika_devices;
create policy kuvika_devices_company_update on public.kuvika_devices for update to authenticated using(user_id=(select auth.uid()) or (select private.kuvika_is_super_admin())) with check(user_id=(select auth.uid()) or (select private.kuvika_is_super_admin()));

drop policy if exists system_settings_public_read on public.system_settings;
create policy system_settings_public_read on public.system_settings for select to anon,authenticated using(is_public);
drop policy if exists system_settings_admin_write on public.system_settings;
create policy system_settings_admin_write on public.system_settings for all to authenticated using((select private.kuvika_is_super_admin())) with check((select private.kuvika_is_super_admin()));

grant select on public.planos to anon,authenticated;
grant select,insert,update on public.accountant_clients,public.pgc_accounts,public.kuvika_devices to authenticated;
grant select on public.subscriptions,public.accountants to authenticated;
grant select on public.system_settings to anon,authenticated;


-- Post-deployment hardening and existing-trial reconciliation.
update public.subscriptions s
set expires_at=coalesce(s.expires_at,coalesce(c.trial_ends_at,c.created_at+interval '30 days'))
from public.companies c
where s.subject_type='company' and s.company_id=c.id and s.status='trial' and s.expires_at is null;

-- Existing fiscal accountant relationships become explicit panel links.
insert into public.accountant_clients(accountant_user_id,company_id,status,linked_by)
select contabilista_id,company_id,'active',contabilista_id
from public.company_fiscal_profiles
on conflict(accountant_user_id,company_id) do nothing;

grant usage on schema private to authenticated;
alter function public.kuvika_check_entitlement(text,uuid,text) volatile;

-- Company owners (not an arbitrary accountant) establish or revoke client links.
drop policy if exists accountant_clients_admin_insert on public.accountant_clients;
create policy accountant_clients_admin_insert on public.accountant_clients for insert to authenticated
with check (exists(select 1 from public.companies c where c.id=company_id and c.owner_user_id=(select auth.uid())) or (select private.kuvika_is_super_admin()));
drop policy if exists accountant_clients_participant_update on public.accountant_clients;
create policy accountant_clients_participant_update on public.accountant_clients for update to authenticated
using (exists(select 1 from public.companies c where c.id=company_id and c.owner_user_id=(select auth.uid())) or (select private.kuvika_is_super_admin()))
with check (exists(select 1 from public.companies c where c.id=company_id and c.owner_user_id=(select auth.uid())) or (select private.kuvika_is_super_admin()));

drop policy if exists pgc_accounts_accountant_write on public.pgc_accounts;
create policy pgc_accounts_accountant_write on public.pgc_accounts for all to authenticated
using ((accountant_user_id=(select auth.uid()) and exists(select 1 from public.accountant_clients ac where ac.accountant_user_id=(select auth.uid()) and ac.company_id=pgc_accounts.company_id and ac.status='active')) or (select private.kuvika_is_super_admin()))
with check ((accountant_user_id=(select auth.uid()) and exists(select 1 from public.accountant_clients ac where ac.accountant_user_id=(select auth.uid()) and ac.company_id=pgc_accounts.company_id and ac.status='active')) or (select private.kuvika_is_super_admin()));

create or replace function private.kuvika_entitlement_check(p_subject_type text,p_subject_id uuid,p_feature text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 s public.subscriptions%rowtype; pl public.planos%rowtype; uid uuid:=(select auth.uid());
 allowed_subject boolean:=false; receipt_cap integer; iban_cap integer; device_cap integer; company_cap integer; user_cap integer;
 used_count integer:=0; resource_count integer:=0; feature_enabled boolean:=true;
begin
 if uid is null then return jsonb_build_object('allowed',false,'reason','AUTH_REQUIRED'); end if;
 if p_subject_type='company' then
  allowed_subject:=private.kuvika_is_super_admin()
   or exists(select 1 from public.companies c where c.id=p_subject_id and c.owner_user_id=uid)
   or exists(select 1 from public.company_members m where m.company_id=p_subject_id and m.user_id=uid and m.link_status='ativo');
  select * into s from public.subscriptions where subject_type='company' and company_id=p_subject_id for update;
 elsif p_subject_type='accountant' then
  allowed_subject:=private.kuvika_is_super_admin() or uid=p_subject_id;
  select * into s from public.subscriptions where subject_type='accountant' and user_id=p_subject_id for update;
 else return jsonb_build_object('allowed',false,'reason','INVALID_SUBJECT'); end if;
 if not allowed_subject then return jsonb_build_object('allowed',false,'reason','FORBIDDEN'); end if;
 if s.id is null then return jsonb_build_object('allowed',false,'reason','SUBSCRIPTION_NOT_FOUND'); end if;
 if s.status='suspended' then return jsonb_build_object('allowed',false,'reason','ACCOUNT_SUSPENDED'); end if;
 if s.status in ('expired','cancelled') then return jsonb_build_object('allowed',false,'reason','SUBSCRIPTION_EXPIRED'); end if;
 if s.status='past_due' and (s.grace_until is null or now()>s.grace_until) then return jsonb_build_object('allowed',false,'reason','PAYMENT_GRACE_EXPIRED'); end if;
 if s.status='trial' and s.expires_at is not null and now()>s.expires_at then return jsonb_build_object('allowed',false,'reason','TRIAL_EXPIRED'); end if;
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
  select count(*) into resource_count from public.accountant_clients where accountant_user_id=p_subject_id and status='active';
  if company_cap is not null and resource_count>=company_cap then return jsonb_build_object('allowed',false,'reason','COMPANY_LIMIT_REACHED','used',resource_count,'limit',company_cap,'upgrade_code','accountant_pro'); end if;
 end if;
 if p_feature in ('primavera_export','sage_export','fiscal_zip','csv_export','whatsapp_pending_alerts','whatsapp_automatic','whatsapp_semi_automatic','custom_whatsapp_messages','pdf_reports','excel_reports','vip_setup_included') then
  if s.status='trial' and s.plan_id is null then feature_enabled:=true;
  else feature_enabled:=coalesce((pl.features->>p_feature)::boolean,false); end if;
  if not feature_enabled then return jsonb_build_object('allowed',false,'reason','FEATURE_NOT_IN_PLAN','feature',p_feature); end if;
 end if;
 return jsonb_build_object('allowed',true,'reason',null,'status',s.status,'plan_id',s.plan_id,'receipt_usage',s.receipt_usage,'receipt_limit',receipt_cap,'expires_at',s.expires_at,'grace_until',s.grace_until,'features',coalesce(pl.features,'{}'::jsonb));
end $$;
revoke all on function private.kuvika_entitlement_check(text,uuid,text) from public;
grant execute on function private.kuvika_entitlement_check(text,uuid,text) to authenticated;


-- RLS hardening: qualify correlated outer references to prevent tenant bleed.
drop policy if exists accountant_clients_participant_read on public.accountant_clients;
create policy accountant_clients_participant_read on public.accountant_clients for select to authenticated
using (
 accountant_user_id=(select auth.uid())
 or exists(select 1 from public.companies c where c.id=accountant_clients.company_id and c.owner_user_id=(select auth.uid()))
 or exists(select 1 from public.company_members m where m.company_id=accountant_clients.company_id and m.user_id=(select auth.uid()) and m.link_status='ativo')
 or (select private.kuvika_is_super_admin())
);
drop policy if exists subscriptions_owner_read on public.subscriptions;
create policy subscriptions_owner_read on public.subscriptions for select to authenticated
using (
 (subject_type='accountant' and user_id=(select auth.uid()))
 or (subject_type='company' and (
  exists(select 1 from public.companies c where c.id=subscriptions.company_id and c.owner_user_id=(select auth.uid()))
  or exists(select 1 from public.company_members m where m.company_id=subscriptions.company_id and m.user_id=(select auth.uid()) and m.link_status='ativo')
  or exists(select 1 from public.accountant_clients ac where ac.company_id=subscriptions.company_id and ac.accountant_user_id=(select auth.uid()) and ac.status='active')))
 or (select private.kuvika_is_super_admin())
);
drop policy if exists planos_admin_write on public.planos;
drop policy if exists pgc_accounts_accountant_read on public.pgc_accounts;
drop policy if exists system_settings_admin_write on public.system_settings;
drop policy if exists system_settings_admin_insert on public.system_settings;
drop policy if exists system_settings_admin_update on public.system_settings;
drop policy if exists system_settings_admin_delete on public.system_settings;
create policy system_settings_admin_insert on public.system_settings for insert to authenticated with check((select private.kuvika_is_super_admin()));
create policy system_settings_admin_update on public.system_settings for update to authenticated using((select private.kuvika_is_super_admin())) with check((select private.kuvika_is_super_admin()));
create policy system_settings_admin_delete on public.system_settings for delete to authenticated using((select private.kuvika_is_super_admin()));
create index if not exists accountant_clients_linked_by_idx on public.accountant_clients(linked_by);
create index if not exists subscriptions_plan_id_idx on public.subscriptions(plan_id);
create index if not exists pgc_accounts_bank_account_idx on public.pgc_accounts(bank_account_id);
create index if not exists kuvika_devices_user_idx on public.kuvika_devices(user_id);
create index if not exists system_settings_updated_by_idx on public.system_settings(updated_by);

-- Avoid duplicate permissive SELECT policies for authenticated plan readers.
drop policy if exists planos_public_active_read on public.planos;
create policy planos_public_active_read on public.planos for select to anon using(is_active);
