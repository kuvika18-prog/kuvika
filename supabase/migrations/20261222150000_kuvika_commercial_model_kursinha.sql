-- Kuvika commercial model v3: free credits, accountant seats and Kursinha billing.
create schema if not exists private;

alter table public.planos
  add column if not exists preco_anual numeric(14,2),
  add column if not exists kursinha_product_id text;

alter table public.subscriptions
  add column if not exists credits_limit integer,
  add column if not exists credits_used integer not null default 0,
  add column if not exists credits_expires_at timestamptz,
  add column if not exists credit_warning_sent boolean not null default false,
  add column if not exists max_companies_override integer,
  add column if not exists billing_cycle text not null default 'monthly',
  add column if not exists gateway_provider text,
  add column if not exists last_payment_at timestamptz,
  add constraint subscriptions_credits_nonnegative check (credits_used >= 0 and (credits_limit is null or credits_limit >= 0)),
  add constraint subscriptions_billing_cycle_check check (billing_cycle in ('monthly','annual'));

create table if not exists public.billing_transactions (
  id uuid primary key default gen_random_uuid(),
  gateway_provider text not null default 'kursinha' check (gateway_provider in ('kursinha')),
  subject_type text check (subject_type in ('company','accountant')),
  company_id uuid references public.companies(id) on delete set null,
  user_id uuid references public.profiles(id) on delete set null,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  plan_id uuid references public.planos(id) on delete set null,
  event_type text not null check (event_type in ('sale.pending','sale.approved','sale.cancelled')),
  external_sale_id text not null,
  external_order_id text,
  external_transaction_id text,
  external_product_id text,
  offer_code text,
  amount_aoa numeric(14,2),
  currency_code text not null default 'AOA',
  status text not null default 'pending' check (status in ('pending','approved','cancelled','unmatched','ignored')),
  buyer_email text,
  webhook_payload jsonb not null default '{}'::jsonb,
  event_timestamp timestamptz,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists billing_transactions_event_sale_uidx
  on public.billing_transactions(gateway_provider,event_type,external_sale_id);
create index if not exists billing_transactions_company_created_idx
  on public.billing_transactions(company_id,created_at desc);
alter table public.billing_transactions enable row level security;
drop policy if exists billing_transactions_owner_read on public.billing_transactions;
create policy billing_transactions_owner_read on public.billing_transactions
  for select to authenticated
  using (
    exists (select 1 from public.companies c where c.id=billing_transactions.company_id and c.owner_user_id=(select auth.uid()))
    or (user_id=(select auth.uid()))
    or (select private.kuvika_is_super_admin())
  );
grant select on public.billing_transactions to authenticated;
grant all on public.billing_transactions to service_role;

create table if not exists private.subscription_validation_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  whatsapp_message_id text not null,
  usage_kind text not null check (usage_kind in ('credits','monthly')),
  state text not null default 'reserved' check (state in ('reserved','consumed','released')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(company_id,whatsapp_message_id)
);
revoke all on private.subscription_validation_events from public,anon,authenticated;
grant usage on schema private to service_role;

-- Authoritative company and accountant offers.
insert into public.planos
(code,audience,nome,descricao,preco_mensal,preco_anual,limite_comprovativos,max_receipts,max_ibans,max_devices,max_users,max_managed_companies,checkout_url,features,display_order,highlighted,is_active)
values
('empresa_free_trial','empresa','Gratuito','20 validações únicas durante 30 dias.',0,0,20,20,1,1,1,null,null,
 '{"forensic_pdf_audit":true,"interbank_compensation_alert":true,"standard_categories":true,"custom_categories":false,"advanced_exports":false,"whatsapp_automatic":true,"dashboard_totals":true,"accountant_link":true}'::jsonb,0,false,true),
('empresa_basico','empresa','Básico','Até 150 comprovativos por mês.',9000,90000,150,150,1,1,1,null,'https://pay.kursinha.com/c/6b27d37e3cefb185a3fa6d8c',
 '{"forensic_pdf_audit":true,"interbank_compensation_alert":true,"standard_categories":true,"custom_categories":false,"advanced_exports":false,"whatsapp_automatic":true,"dashboard_totals":true,"accountant_link":true}'::jsonb,1,false,true),
('empresa_pro','empresa','Pro','Até 500 comprovativos por mês, categorias ilimitadas e exportação PGC.',26000,260000,500,500,3,2,5,null,'https://pay.kursinha.com/c/6b27e646d4192df6561f5b33',
 '{"forensic_pdf_audit":true,"interbank_compensation_alert":true,"standard_categories":true,"custom_categories":true,"live_spreadsheet":true,"csv_pgc_export":true,"provisional_retention":true,"whatsapp_automatic":true,"dashboard_totals":true}'::jsonb,2,true,true),
('empresa_premium','empresa','Premium','Comprovativos, WhatsApp, filiais e IBANs sem limites operacionais definidos.',60000,600000,2147483647,null,null,null,null,null,'https://pay.kursinha.com/c/6b27e76f3cefb185a3fa6dc2',
 '{"forensic_pdf_audit":true,"interbank_compensation_alert":true,"standard_categories":true,"custom_categories":true,"live_spreadsheet":true,"csv_pgc_export":true,"provisional_retention":true,"multiple_whatsapp":true,"branches":true,"multiple_ibans":true,"primavera_export":true,"sage_export":true,"erp_export":true,"dashboard_totals":true}'::jsonb,3,false,true),
('accountant_free','contabilista','Contabilista Gratuito','Auditoria de até 5 empresas clientes.',0,0,2147483647,null,null,null,null,1,5,null,
 '{"csv_export":true,"accountant_audit":true,"pgc_mapping":true,"fiscal_dashboard":true}'::jsonb,0,false,true),
('accountant_pro','contabilista','Gabinete Pro','Carteira de até 20 empresas.',20000,200000,2147483647,null,null,null,null,4,20,null,
 '{"csv_export":true,"accountant_audit":true,"pgc_mapping":true,"fiscal_dashboard":true,"primavera_export":true,"sage_export":true,"erp_export":true,"advanced_excel_export":true,"whatsapp_pending_alerts":true}'::jsonb,1,true,true)
on conflict (code) where code is not null do update set
 audience=excluded.audience,nome=excluded.nome,descricao=excluded.descricao,
 preco_mensal=excluded.preco_mensal,preco_anual=excluded.preco_anual,
 limite_comprovativos=excluded.limite_comprovativos,max_receipts=excluded.max_receipts,
 max_ibans=excluded.max_ibans,max_devices=excluded.max_devices,max_users=excluded.max_users,
 max_managed_companies=excluded.max_managed_companies,checkout_url=excluded.checkout_url,
 features=excluded.features,display_order=excluded.display_order,highlighted=excluded.highlighted,is_active=true;
update public.planos set limite_ibans=case code when 'empresa_premium' then 2147483647 when 'empresa_pro' then 3 else 1 end where code in ('empresa_basico','empresa_pro','empresa_premium');

-- New companies receive a one-off 20-credit trial. Credits expire after 30 days and never roll over.
create or replace function private.kuvika_create_company_trial()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_plan_id uuid;
begin
  select id into v_plan_id from public.planos where code='empresa_free_trial' and is_active limit 1;
  insert into public.subscriptions(
    subject_type,company_id,plan_id,status,started_at,expires_at,
    credits_limit,credits_used,credits_expires_at,trial_receipt_limit,billing_period_days
  ) values ('company',new.id,v_plan_id,'trial',now(),now()+interval '30 days',20,0,now()+interval '30 days',null,30)
  on conflict (company_id) where subject_type='company' do nothing;
  update public.companies set plan_id=v_plan_id,subscription_status='trial',
    trial_ends_at=coalesce(trial_ends_at,now()+interval '30 days'),
    data_expiracao=coalesce(data_expiracao,now()+interval '30 days')
  where id=new.id;
  return new;
end $$;

-- Accountant Free is an ongoing free tier, not a 30-day trial.
create or replace function private.kuvika_create_accountant_trial()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_plan_id uuid;
begin
  if new.role <> 'contabilista' then return new; end if;
  insert into public.accountants(profile_id,professional_name,office_name)
  values(new.id,new.professional_name,new.office) on conflict(profile_id) do nothing;
  select id into v_plan_id from public.planos where code='accountant_free' and is_active limit 1;
  insert into public.subscriptions(subject_type,user_id,plan_id,status,started_at,billing_period_days,max_companies_override)
  values('accountant',new.id,v_plan_id,'active',now(),30,5)
  on conflict (user_id) where subject_type='accountant' do nothing;
  return new;
end $$;

-- Migrate existing trial companies once; paid/manual subscriptions are preserved.
update public.subscriptions s set
  plan_id=(select id from public.planos where code='empresa_free_trial' limit 1),
  credits_limit=coalesce(s.credits_limit,20),
  credits_used=coalesce(s.credits_used,0),
  credits_expires_at=coalesce(s.credits_expires_at,s.expires_at,now()+interval '30 days'),
  trial_receipt_limit=null
where s.subject_type='company' and s.status='trial' and s.plan_id is null;

-- Accountant portfolio enforcement is serialized per accountant and applies to both link paths.
create or replace function private.kuvika_enforce_accountant_capacity()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
  v_sub public.subscriptions%rowtype;
  v_cap integer := 5;
  v_count integer := 0;
begin
  if new.status <> 'active' then return new; end if;
  perform pg_advisory_xact_lock(hashtext(new.accountant_user_id::text), 771204);
  select * into v_sub from public.subscriptions
   where subject_type='accountant' and user_id=new.accountant_user_id for update;
  if v_sub.id is not null then
    v_cap := coalesce(v_sub.max_companies_override,
      (select p.max_managed_companies from public.planos p where p.id=v_sub.plan_id),5);
  end if;
  select count(distinct linked_company_id) into v_count from (
    select ac.company_id as linked_company_id from public.accountant_clients ac
     where ac.accountant_user_id=new.accountant_user_id and ac.status='active' and ac.company_id<>new.company_id
    union
    select cm.company_id from public.company_members cm
     where cm.user_id=new.accountant_user_id and cm.role='accountant' and cm.link_status='ativo' and cm.company_id<>new.company_id
  ) linked;
  if v_cap is not null and v_count >= v_cap then
    raise exception 'ACCOUNTANT_COMPANY_LIMIT_REACHED:%:%',v_count,v_cap using errcode='P0001';
  end if;
  return new;
end $$;
drop trigger if exists accountant_client_capacity_guard on public.accountant_clients;
create trigger accountant_client_capacity_guard before insert or update of status,company_id,accountant_user_id
on public.accountant_clients for each row execute function private.kuvika_enforce_accountant_capacity();

-- Atomically reserve one validation before a WhatsApp PDF enters the worker queue.
create or replace function private.kuvika_reserve_company_validation(p_company_id uuid,p_whatsapp_message_id text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_sub public.subscriptions%rowtype;
  v_plan public.planos%rowtype;
  v_kind text;
  v_cap integer;
  v_used integer;
  v_warning boolean := false;
begin
  if p_company_id is null or nullif(trim(p_whatsapp_message_id),'') is null then
    return jsonb_build_object('allowed',false,'reason','INVALID_REQUEST');
  end if;
  select * into v_sub from public.subscriptions
   where subject_type='company' and company_id=p_company_id for update;
  if v_sub.id is null then return jsonb_build_object('allowed',false,'reason','SUBSCRIPTION_NOT_FOUND'); end if;
  if v_sub.status not in ('trial','active') then
    return jsonb_build_object('allowed',false,'reason','SUBSCRIPTION_INACTIVE','status',v_sub.status);
  end if;
  if v_sub.expires_at is not null and now()>v_sub.expires_at then
    return jsonb_build_object('allowed',false,'reason','SUBSCRIPTION_EXPIRED');
  end if;
  if exists(select 1 from private.subscription_validation_events e
    where e.company_id=p_company_id and e.whatsapp_message_id=p_whatsapp_message_id) then
    return jsonb_build_object('allowed',false,'reason','DUPLICATE_MESSAGE');
  end if;
  select * into v_plan from public.planos where id=v_sub.plan_id;
  if v_plan.code='empresa_free_trial' or v_sub.status='trial' then
    v_kind:='credits';
    if v_sub.credits_expires_at is not null and now()>v_sub.credits_expires_at then
      return jsonb_build_object('allowed',false,'reason','FREE_TRIAL_EXPIRED','used',v_sub.credits_used,'limit',v_sub.credits_limit);
    end if;
    v_cap:=coalesce(v_sub.credits_limit,20);
    v_used:=v_sub.credits_used;
    if v_used>=v_cap then return jsonb_build_object('allowed',false,'reason','FREE_CREDITS_EXHAUSTED','used',v_used,'limit',v_cap); end if;
    update public.subscriptions set credits_used=credits_used+1,
      credit_warning_sent=case when credits_used+1>=17 then true else credit_warning_sent end,
      updated_at=now() where id=v_sub.id;
    v_warning:=v_used+1=17 and not v_sub.credit_warning_sent;
    v_used:=v_used+1;
  else
    v_kind:='monthly';
    if v_sub.usage_period_start + make_interval(days=>v_sub.billing_period_days) <= now() then
      update public.subscriptions set receipt_usage=0,usage_period_start=now() where id=v_sub.id;
      v_sub.receipt_usage:=0;
    end if;
    v_cap:=v_plan.max_receipts;
    v_used:=v_sub.receipt_usage;
    if v_cap is not null and v_used>=v_cap then
      return jsonb_build_object('allowed',false,'reason','MONTHLY_RECEIPT_LIMIT_REACHED','used',v_used,'limit',v_cap);
    end if;
    update public.subscriptions set receipt_usage=receipt_usage+1,updated_at=now() where id=v_sub.id;
    v_used:=v_used+1;
  end if;
  insert into private.subscription_validation_events(company_id,subscription_id,whatsapp_message_id,usage_kind)
  values(p_company_id,v_sub.id,p_whatsapp_message_id,v_kind);
  return jsonb_build_object('allowed',true,'reason',null,'used',v_used,'limit',v_cap,'warning_85',v_warning,'usage_kind',v_kind);
end $$;

create or replace function private.kuvika_release_company_validation(p_company_id uuid,p_whatsapp_message_id text)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_event private.subscription_validation_events%rowtype;
begin
  select * into v_event from private.subscription_validation_events
   where company_id=p_company_id and whatsapp_message_id=p_whatsapp_message_id for update;
  if v_event.id is null or v_event.state<>'reserved' then return false; end if;
  update public.subscriptions set
    credits_used=case when v_event.usage_kind='credits' then greatest(0,credits_used-1) else credits_used end,
    receipt_usage=case when v_event.usage_kind='monthly' then greatest(0,receipt_usage-1) else receipt_usage end,
    updated_at=now() where id=v_event.subscription_id;
  update private.subscription_validation_events set state='released',updated_at=now() where id=v_event.id;
  return true;
end $$;

-- Existing receipt inserts without a reservation (e.g. manual panel uploads) still count.
create or replace function private.kuvika_increment_receipt_usage()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_event private.subscription_validation_events%rowtype; v_sub public.subscriptions%rowtype; v_plan_code text;
begin
  if new.source='whatsapp' and new.whatsapp_message_id is not null then
    select * into v_event from private.subscription_validation_events
     where company_id=new.company_id and whatsapp_message_id=new.whatsapp_message_id for update;
    if v_event.id is not null and v_event.state='reserved' then
      update private.subscription_validation_events set state='consumed',updated_at=now() where id=v_event.id;
      return new;
    end if;
  end if;
  select * into v_sub from public.subscriptions where subject_type='company' and company_id=new.company_id for update;
  if v_sub.id is null then return new; end if;
  select code into v_plan_code from public.planos where id=v_sub.plan_id;
  if v_plan_code='empresa_free_trial' or v_sub.status='trial' then
    update public.subscriptions set credits_used=credits_used+1,updated_at=now() where id=v_sub.id;
  else
    update public.subscriptions set receipt_usage=receipt_usage+1,updated_at=now() where id=v_sub.id;
  end if;
  return new;
end $$;

create or replace function public.kuvika_reserve_company_validation(p_company_id uuid,p_whatsapp_message_id text)
returns jsonb language sql security invoker set search_path=''
as $$ select private.kuvika_reserve_company_validation(p_company_id,p_whatsapp_message_id); $$;
create or replace function public.kuvika_release_company_validation(p_company_id uuid,p_whatsapp_message_id text)
returns boolean language sql security invoker set search_path=''
as $$ select private.kuvika_release_company_validation(p_company_id,p_whatsapp_message_id); $$;
revoke all on function private.kuvika_reserve_company_validation(uuid,text) from public,anon,authenticated;
revoke all on function private.kuvika_release_company_validation(uuid,text) from public,anon,authenticated;
grant execute on function private.kuvika_reserve_company_validation(uuid,text) to service_role;
grant execute on function private.kuvika_release_company_validation(uuid,text) to service_role;
revoke all on function public.kuvika_reserve_company_validation(uuid,text) from public,anon,authenticated;
revoke all on function public.kuvika_release_company_validation(uuid,text) from public,anon,authenticated;
grant execute on function public.kuvika_reserve_company_validation(uuid,text) to service_role;
grant execute on function public.kuvika_release_company_validation(uuid,text) to service_role;

create or replace function public.kuvika_admin_adjust_trial_credits(p_company_id uuid,p_delta integer,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_actor uuid:=auth.uid(); v_sub public.subscriptions%rowtype; v_new_limit integer;
begin
  if v_actor is null or not private.kuvika_is_super_admin() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if p_delta=0 or abs(p_delta)>500 then raise exception 'INVALID_CREDIT_DELTA'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'REASON_REQUIRED'; end if;
  select * into v_sub from public.subscriptions where subject_type='company' and company_id=p_company_id for update;
  if v_sub.id is null then raise exception 'SUBSCRIPTION_NOT_FOUND'; end if;
  v_new_limit:=greatest(v_sub.credits_used,v_sub.credits_limit+p_delta);
  update public.subscriptions set credits_limit=v_new_limit,updated_at=now() where id=v_sub.id;
  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(v_actor,'trial_credits_adjusted','company',p_company_id,
    jsonb_build_object('delta',p_delta,'old_limit',v_sub.credits_limit,'new_limit',v_new_limit,'reason',trim(p_reason)));
  return jsonb_build_object('ok',true,'credits_limit',v_new_limit,'credits_used',v_sub.credits_used);
end $$;
revoke all on function public.kuvika_admin_adjust_trial_credits(uuid,integer,text) from public,anon;
grant execute on function public.kuvika_admin_adjust_trial_credits(uuid,integer,text) to authenticated;

-- Server-only Kursinha event processor. The Edge Function verifies the HMAC over raw request bytes.
create or replace function private.kuvika_process_kursinha_event(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_event text:=p_payload->>'event';
  v_data jsonb:=coalesce(p_payload->'data','{}'::jsonb);
  v_sale text:=v_data->>'saleId';
  v_product text:=v_data#>>'{product,id}';
  v_email text:=lower(coalesce(v_data#>>'{buyer,email}',''));
  v_amount numeric:=nullif(v_data#>>'{product,price}','')::numeric;
  v_timestamp timestamptz:=nullif(p_payload->>'timestamp','')::timestamptz;
  v_plan public.planos%rowtype;
  v_company public.companies%rowtype;
  v_sub public.subscriptions%rowtype;
  v_tx public.billing_transactions%rowtype;
  v_matches integer:=0;
begin
  if v_event not in ('sale.pending','sale.approved','sale.cancelled') or nullif(v_sale,'') is null then
    raise exception 'INVALID_KURSINHA_PAYLOAD';
  end if;
  insert into public.billing_transactions(
    gateway_provider,event_type,external_sale_id,external_order_id,external_transaction_id,
    external_product_id,amount_aoa,currency_code,buyer_email,webhook_payload,event_timestamp,status
  ) values ('kursinha',v_event,v_sale,v_data->>'orderId',v_data#>>'{payment,transactionId}',
    v_product,v_amount,coalesce(v_data#>>'{product,currency}','AOA'),v_email,p_payload,v_timestamp,
    case v_event when 'sale.pending' then 'pending' when 'sale.approved' then 'approved' else 'cancelled' end)
  on conflict (gateway_provider,event_type,external_sale_id) do nothing
  returning * into v_tx;
  if v_tx.id is null then return jsonb_build_object('ok',true,'duplicate',true); end if;

  if v_event='sale.pending' then return jsonb_build_object('ok',true,'pending',true); end if;

  if v_event='sale.approved' then
    if v_product is not null then
      select * into v_plan from public.planos where audience='empresa' and is_active and kursinha_product_id=v_product limit 1;
    end if;
    if v_plan.id is null and v_amount is not null then
      select count(*) into v_matches from public.planos
       where audience='empresa' and is_active and preco_mensal=v_amount and checkout_url is not null;
      if v_matches=1 then
        select * into v_plan from public.planos
         where audience='empresa' and is_active and preco_mensal=v_amount and checkout_url is not null limit 1;
      end if;
    end if;
    select c.* into v_company from public.companies c
      left join public.profiles p on p.id=c.owner_user_id
      where lower(coalesce(p.email,c.email,''))=v_email
      order by c.created_at desc limit 1;
    if v_plan.id is null or v_company.id is null then
      update public.billing_transactions set status='unmatched',processed_at=now(),updated_at=now()
       where id=v_tx.id;
      return jsonb_build_object('ok',true,'matched',false,'sale_id',v_sale);
    end if;
    select * into v_sub from public.subscriptions
      where subject_type='company' and company_id=v_company.id for update;
    if v_sub.id is null then
      insert into public.subscriptions(subject_type,company_id,plan_id,status,started_at,expires_at,billing_period_days,billing_cycle,gateway_provider,last_payment_at,receipt_usage,usage_period_start)
      values('company',v_company.id,v_plan.id,'active',now(),now()+interval '30 days',30,'monthly','kursinha',now(),0,now())
      returning * into v_sub;
    else
      update public.subscriptions set plan_id=v_plan.id,status='active',
        expires_at=greatest(coalesce(expires_at,now()),now())+interval '30 days',
        started_at=coalesce(started_at,now()),billing_period_days=30,billing_cycle='monthly',
        gateway_provider='kursinha',last_payment_at=now(),receipt_usage=0,usage_period_start=now(),
        credits_limit=null,credits_used=0,credits_expires_at=null,credit_warning_sent=false,
        manual_override=false,manual_override_reason=null,updated_at=now()
      where id=v_sub.id returning * into v_sub;
    end if;
    update public.companies set plan_id=v_plan.id,subscription_status='ativo',
      data_expiracao=v_sub.expires_at,trial_ends_at=null,suspended_at=null,suspended_reason=null
      where id=v_company.id;
    update public.billing_transactions set subject_type='company',company_id=v_company.id,
      subscription_id=v_sub.id,plan_id=v_plan.id,offer_code=v_plan.code,processed_at=now(),updated_at=now()
      where id=v_tx.id;
    return jsonb_build_object('ok',true,'activated',true,'company_id',v_company.id,'plan_code',v_plan.code);
  end if;

  -- Kursinha uses sale.cancelled for expiry, refusal and refund. Do not cancel a different sale.
  select * into v_tx from public.billing_transactions
   where gateway_provider='kursinha' and external_sale_id=v_sale and event_type='sale.approved'
   order by created_at desc limit 1;
  if v_tx.company_id is not null then
    update public.subscriptions set status='cancelled',expires_at=now(),updated_at=now()
     where subject_type='company' and company_id=v_tx.company_id;
    update public.companies set subscription_status='vencido',data_expiracao=now()
     where id=v_tx.company_id;
  end if;
  return jsonb_build_object('ok',true,'cancelled',true,'sale_id',v_sale);
end $$;
revoke all on function private.kuvika_process_kursinha_event(jsonb) from public,anon,authenticated;
grant execute on function private.kuvika_process_kursinha_event(jsonb) to service_role;

-- Keep the accountant subscription limit in sync for new free accounts.
update public.subscriptions s set plan_id=p.id,status='active',max_companies_override=coalesce(s.max_companies_override,5)
from public.planos p
where s.subject_type='accountant' and s.plan_id is null and p.code='accountant_free';

