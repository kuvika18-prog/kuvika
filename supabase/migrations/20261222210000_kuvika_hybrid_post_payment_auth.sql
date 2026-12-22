-- Hybrid post-payment activation. Additive and safe for existing profiles.
alter table public.profiles
  add column if not exists needs_password_setup boolean not null default false;

comment on column public.profiles.needs_password_setup is
  'True only for paid accounts created by the Kursinha webhook; cleared after a password is saved.';

-- The flag is server-controlled. Authenticated users must not be able to clear it directly.
create or replace function private.kuvika_guard_password_setup_flag()
returns trigger
language plpgsql
set search_path = ''
as $guard$
begin
  if new.needs_password_setup is distinct from old.needs_password_setup
     and current_user not in ('postgres', 'service_role') then
    raise exception 'PASSWORD_SETUP_FLAG_SERVER_CONTROLLED' using errcode = '42501';
  end if;
  return new;
end;
$guard$;

drop trigger if exists trg_guard_password_setup_flag on public.profiles;
create trigger trg_guard_password_setup_flag
before update of needs_password_setup on public.profiles
for each row execute function private.kuvika_guard_password_setup_flag();

-- Only a signed-in user with a non-empty Auth password can complete setup.
create or replace function public.kuvika_complete_password_setup()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_password_hash text;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select encrypted_password into v_password_hash
  from auth.users where id = v_uid;

  if coalesce(v_password_hash, '') = '' then
    raise exception 'PASSWORD_NOT_SET' using errcode = '22023';
  end if;

  update public.profiles
     set needs_password_setup = false, updated_at = now()
   where id = v_uid;
  if not found then raise exception 'PROFILE_NOT_FOUND'; end if;
end;
$$;

revoke all on function public.kuvika_complete_password_setup() from public, anon;
grant execute on function public.kuvika_complete_password_setup() to authenticated;

-- Process both company and accountant purchases. A supplied product id is authoritative;
-- slug is the next choice. Amount matching is only used when both identifiers are absent
-- and must resolve to exactly one active plan.
create or replace function private.kuvika_process_kursinha_event(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text := p_payload->>'event';
  v_data jsonb := coalesce(p_payload->'data', '{}'::jsonb);
  v_sale text := v_data->>'saleId';
  v_product text := nullif(coalesce(v_data#>>'{product,id}', v_data->>'product_id', ''), '');
  v_slug text := lower(coalesce(v_data->>'plan_slug', v_data#>>'{product,slug}', v_data#>>'{product,code}', ''));
  v_email text := lower(trim(coalesce(v_data#>>'{buyer,email}', v_data->>'email', '')));
  v_amount numeric := nullif(coalesce(v_data#>>'{product,price}', v_data->>'amount'), '')::numeric;
  v_timestamp timestamptz := nullif(p_payload->>'timestamp', '')::timestamptz;
  v_user_id uuid := nullif(p_payload#>>'{_kuvika,user_id}', '')::uuid;
  v_client_ref text := coalesce(v_data->>'client_reference_id', v_data->>'clientReferenceId', '');
  v_user_role text;
  v_plan public.planos%rowtype;
  v_company public.companies%rowtype;
  v_sub public.subscriptions%rowtype;
  v_tx public.billing_transactions%rowtype;
  v_matches integer := 0;
  v_company_count integer := 0;
  v_subject text;
begin
  if v_event not in ('sale.pending','sale.approved','sale.cancelled')
     or nullif(v_sale,'') is null then
    raise exception 'INVALID_KURSINHA_PAYLOAD';
  end if;

  insert into public.billing_transactions(
    gateway_provider,event_type,external_sale_id,external_order_id,external_transaction_id,
    external_product_id,amount_aoa,currency_code,buyer_email,webhook_payload,event_timestamp,status
  ) values (
    'kursinha',v_event,v_sale,v_data->>'orderId',v_data#>>'{payment,transactionId}',
    v_product,v_amount,coalesce(v_data#>>'{product,currency}','AOA'),v_email,p_payload,v_timestamp,
    case v_event when 'sale.pending' then 'pending' when 'sale.approved' then 'approved' else 'cancelled' end
  )
  on conflict (gateway_provider,event_type,external_sale_id) do nothing
  returning * into v_tx;

  if v_tx.id is null then return jsonb_build_object('ok',true,'duplicate',true); end if;
  if v_event='sale.pending' then return jsonb_build_object('ok',true,'pending',true); end if;

  if v_user_id is null then
    select id into v_user_id from public.profiles where lower(email)=v_email;
  end if;

  if v_event='sale.approved' then
    if v_product is not null then
      select * into v_plan from public.planos
       where is_active and kursinha_product_id=v_product
       limit 1;
      if v_plan.id is null then
        update public.billing_transactions set status='unmatched',processed_at=now(),updated_at=now()
         where id=v_tx.id;
        return jsonb_build_object('ok',true,'matched',false,'reason','PRODUCT_ID_NOT_MAPPED');
      end if;
    elsif v_slug <> '' then
      select * into v_plan from public.planos
       where is_active and lower(code)=v_slug
       limit 1;
    elsif v_amount is not null then
      select count(*) into v_matches from public.planos
       where is_active and audience in ('empresa','contabilista')
         and preco_mensal=v_amount and checkout_url is not null;
      if v_matches=1 then
        select * into v_plan from public.planos
         where is_active and audience in ('empresa','contabilista')
           and preco_mensal=v_amount and checkout_url is not null limit 1;
      end if;
    end if;

    if v_plan.id is null or v_user_id is null then
      update public.billing_transactions set status='unmatched',processed_at=now(),updated_at=now()
       where id=v_tx.id;
      return jsonb_build_object('ok',true,'matched',false,'reason','PLAN_OR_USER_NOT_RESOLVED');
    end if;

    select role into v_user_role from public.profiles where id=v_user_id;
    if (v_plan.audience='contabilista' and coalesce(v_user_role,'')<>'contabilista')
       or (v_plan.audience='empresa' and coalesce(v_user_role,'')<>'empresa') then
      update public.billing_transactions set status='unmatched',processed_at=now(),updated_at=now()
       where id=v_tx.id;
      return jsonb_build_object('ok',true,'matched',false,'reason','ACCOUNT_ROLE_PLAN_MISMATCH');
    end if;

    v_subject := case when v_plan.audience='contabilista' then 'accountant' else 'company' end;

    if v_subject='company' then
      if v_client_ref <> '' then
        select * into v_company from public.companies
         where owner_user_id=v_user_id and id::text=v_client_ref limit 1;
      end if;
      if v_company.id is null then
        select count(*) into v_company_count from public.companies where owner_user_id=v_user_id;
        if v_company_count=1 then
          select * into v_company from public.companies where owner_user_id=v_user_id limit 1;
        end if;
      end if;
      if v_company.id is null then
        update public.billing_transactions set status='unmatched',processed_at=now(),updated_at=now()
         where id=v_tx.id;
        return jsonb_build_object('ok',true,'matched',false,'reason','COMPANY_NOT_FOUND');
      end if;

      select * into v_sub from public.subscriptions
       where subject_type='company' and company_id=v_company.id for update;
      if v_sub.id is null then
        insert into public.subscriptions(
          subject_type,company_id,plan_id,status,started_at,expires_at,billing_period_days,
          billing_cycle,gateway_provider,last_payment_at,receipt_usage,usage_period_start
        ) values (
          'company',v_company.id,v_plan.id,'active',now(),now()+interval '30 days',30,
          'monthly','kursinha',now(),0,now()
        ) returning * into v_sub;
      else
        update public.subscriptions set
          plan_id=v_plan.id,status='active',
          expires_at=case when status='active' and expires_at>now()
            then expires_at+interval '30 days' else now()+interval '30 days' end,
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
        user_id=v_user_id,subscription_id=v_sub.id,plan_id=v_plan.id,offer_code=v_plan.code,
        processed_at=now(),updated_at=now() where id=v_tx.id;

      return jsonb_build_object('ok',true,'activated',true,'subject_type','company',
        'user_id',v_user_id,'company_id',v_company.id,'plan_code',v_plan.code);
    else
      select * into v_sub from public.subscriptions
       where subject_type='accountant' and user_id=v_user_id for update;
      if v_sub.id is null then
        insert into public.subscriptions(
          subject_type,user_id,plan_id,status,started_at,expires_at,billing_period_days,
          billing_cycle,gateway_provider,last_payment_at,receipt_usage,usage_period_start,max_companies_override
        ) values (
          'accountant',v_user_id,v_plan.id,'active',now(),now()+interval '30 days',30,
          'monthly','kursinha',now(),0,now(),coalesce(v_plan.max_managed_companies,20)
        ) returning * into v_sub;
      else
        update public.subscriptions set
          plan_id=v_plan.id,status='active',
          expires_at=case when status='active' and expires_at>now()
            then expires_at+interval '30 days' else now()+interval '30 days' end,
          started_at=coalesce(started_at,now()),billing_period_days=30,billing_cycle='monthly',
          gateway_provider='kursinha',last_payment_at=now(),receipt_usage=0,usage_period_start=now(),
          max_companies_override=coalesce(v_plan.max_managed_companies,20),
          manual_override=false,manual_override_reason=null,updated_at=now()
        where id=v_sub.id returning * into v_sub;
      end if;

      update public.billing_transactions set subject_type='accountant',user_id=v_user_id,
        subscription_id=v_sub.id,plan_id=v_plan.id,offer_code=v_plan.code,
        processed_at=now(),updated_at=now() where id=v_tx.id;

      return jsonb_build_object('ok',true,'activated',true,'subject_type','accountant',
        'user_id',v_user_id,'plan_code',v_plan.code);
    end if;
  end if;

  -- Cancellation only applies to the exact approved sale, and cannot revoke a newer purchase.
  select * into v_tx from public.billing_transactions
   where gateway_provider='kursinha' and external_sale_id=v_sale and event_type='sale.approved'
   order by created_at desc limit 1;
  if v_tx.id is not null and v_tx.subject_type='company' and v_tx.company_id is not null then
    if not exists (
      select 1 from public.billing_transactions newer
       where newer.company_id=v_tx.company_id and newer.event_type='sale.approved'
         and newer.external_sale_id<>v_sale
         and coalesce(newer.event_timestamp,newer.created_at)>coalesce(v_timestamp,now())
    ) then
      update public.subscriptions set status='cancelled',expires_at=now(),updated_at=now()
       where subject_type='company' and company_id=v_tx.company_id;
      update public.companies set subscription_status='vencido',data_expiracao=now()
       where id=v_tx.company_id;
    end if;
  elsif v_tx.id is not null and v_tx.subject_type='accountant' and v_tx.user_id is not null then
    if not exists (
      select 1 from public.billing_transactions newer
       where newer.user_id=v_tx.user_id and newer.event_type='sale.approved'
         and newer.external_sale_id<>v_sale
         and coalesce(newer.event_timestamp,newer.created_at)>coalesce(v_timestamp,now())
    ) then
      update public.subscriptions set status='cancelled',expires_at=now(),updated_at=now()
       where subject_type='accountant' and user_id=v_tx.user_id;
    end if;
  end if;
  return jsonb_build_object('ok',true,'cancelled',true,'sale_id',v_sale);
end;
$$;

revoke all on function private.kuvika_process_kursinha_event(jsonb) from public,anon,authenticated;
grant execute on function private.kuvika_process_kursinha_event(jsonb) to service_role;
