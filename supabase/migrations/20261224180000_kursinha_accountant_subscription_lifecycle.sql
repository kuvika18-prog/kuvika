-- Extend Kursinha lifecycle handling to both company and accountant subscriptions.
-- Preserve Super Admin manual overrides and reject ambiguous company-email matches.

create unique index if not exists planos_kursinha_product_id_uidx
  on public.planos(kursinha_product_id)
  where kursinha_product_id is not null;

create or replace function private.kuvika_process_kursinha_event(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_event text := lower(p_payload->>'event');
  v_data jsonb := coalesce(p_payload->'data','{}'::jsonb);
  v_sale text := nullif(btrim(v_data->>'saleId'),'');
  v_product text := nullif(btrim(v_data#>>'{product,id}'),'');
  v_email text := lower(btrim(coalesce(v_data#>>'{buyer,email}','')));
  v_amount numeric;
  v_currency text := upper(btrim(coalesce(v_data#>>'{product,currency}','AOA')));
  v_timestamp timestamptz;
  v_plan public.planos%rowtype;
  v_company public.companies%rowtype;
  v_profile public.profiles%rowtype;
  v_sub public.subscriptions%rowtype;
  v_tx public.billing_transactions%rowtype;
  v_event_tx_id uuid;
  v_matches integer := 0;
  v_company_matches integer := 0;
begin
  begin
    v_amount := nullif(v_data#>>'{product,price}','')::numeric;
  exception when others then
    v_amount := null;
  end;
  begin
    v_timestamp := nullif(p_payload->>'timestamp','')::timestamptz;
  exception when others then
    v_timestamp := null;
  end;

  if v_event not in ('sale.pending','sale.approved','sale.cancelled')
     or nullif(v_sale,'') is null then
    raise exception 'INVALID_KURSINHA_PAYLOAD';
  end if;

  insert into public.billing_transactions(
    gateway_provider,event_type,external_sale_id,external_order_id,external_transaction_id,
    external_product_id,amount_aoa,currency_code,buyer_email,webhook_payload,event_timestamp,status
  ) values (
    'kursinha',v_event,v_sale,v_data->>'orderId',v_data#>>'{payment,transactionId}',
    v_product,v_amount,v_currency,v_email,p_payload,v_timestamp,
    case v_event when 'sale.pending' then 'pending'
      when 'sale.approved' then 'approved' else 'cancelled' end
  )
  on conflict (gateway_provider,event_type,external_sale_id) do nothing
  returning * into v_tx;

  if v_tx.id is null then
    return jsonb_build_object('ok',true,'duplicate',true);
  end if;
  v_event_tx_id := v_tx.id;

  if v_event='sale.pending' then
    return jsonb_build_object('ok',true,'pending',true);
  end if;

  if v_event='sale.approved' then
    if v_currency <> 'AOA' or v_amount is null or v_amount <= 0 then
      update public.billing_transactions
      set status='unmatched',processed_at=now(),updated_at=now()
      where id=v_event_tx_id;
      return jsonb_build_object('ok',true,'matched',false,'reason','INVALID_CURRENCY_OR_AMOUNT','sale_id',v_sale);
    end if;

    -- A cancellation that arrived first and is not older than this approval wins.
    if exists(
      select 1 from public.billing_transactions cancelled
      where cancelled.gateway_provider='kursinha'
        and cancelled.external_sale_id=v_sale
        and cancelled.event_type='sale.cancelled'
        and cancelled.status='cancelled'
        and cancelled.event_timestamp is not null
        and v_timestamp is not null
        and cancelled.event_timestamp>=v_timestamp
    ) then
      update public.billing_transactions
      set status='cancelled',processed_at=now(),updated_at=now()
      where id=v_event_tx_id;
      return jsonb_build_object('ok',true,'cancelled',true,'out_of_order',true,'sale_id',v_sale);
    end if;

    if v_product is not null then
      select * into v_plan
      from public.planos
      where is_active=true and is_public=true and kursinha_product_id=v_product
      limit 1;
    end if;

    if v_plan.id is null then
      select count(*) into v_matches
      from public.planos
      where is_active=true and is_public=true
        and preco_mensal=v_amount
        and checkout_url is not null;
      if v_matches=1 then
        select * into v_plan
        from public.planos
        where is_active=true and is_public=true
          and preco_mensal=v_amount
          and checkout_url is not null
        limit 1;
      end if;
    end if;

    if v_plan.id is null or v_plan.audience not in ('empresa','contabilista')
       or v_plan.preco_mensal<>v_amount then
      update public.billing_transactions
      set status='unmatched',processed_at=now(),updated_at=now()
      where id=v_event_tx_id;
      return jsonb_build_object('ok',true,'matched',false,'reason','PLAN_NOT_UNIQUELY_MATCHED','sale_id',v_sale);
    end if;

    if v_plan.audience='empresa' then
      if nullif(v_email,'') is null then
        update public.billing_transactions set status='unmatched',processed_at=now(),updated_at=now()
        where id=v_event_tx_id;
        return jsonb_build_object('ok',true,'matched',false,'reason','BUYER_EMAIL_MISSING','sale_id',v_sale);
      end if;

      select count(*) into v_company_matches
      from public.companies c
      left join public.profiles p on p.id=c.owner_user_id
      where lower(coalesce(p.email,c.email,''))=v_email;

      if v_company_matches<>1 then
        update public.billing_transactions set status='unmatched',processed_at=now(),updated_at=now()
        where id=v_event_tx_id;
        return jsonb_build_object('ok',true,'matched',false,'reason',
          case when v_company_matches=0 then 'COMPANY_NOT_FOUND' else 'AMBIGUOUS_COMPANY_EMAIL' end,
          'sale_id',v_sale);
      end if;

      select c.* into v_company
      from public.companies c
      left join public.profiles p on p.id=c.owner_user_id
      where lower(coalesce(p.email,c.email,''))=v_email
      limit 1;

      select * into v_sub
      from public.subscriptions
      where subject_type='company' and company_id=v_company.id
      for update;

      if v_sub.id is not null and v_sub.manual_override then
        update public.billing_transactions
        set subject_type='company',company_id=v_company.id,subscription_id=v_sub.id,
            plan_id=v_plan.id,offer_code=v_plan.code,processed_at=now(),updated_at=now()
        where id=v_event_tx_id;
        return jsonb_build_object('ok',true,'activated',false,'manual_override_preserved',true,
          'company_id',v_company.id,'sale_id',v_sale);
      end if;

      if v_sub.id is null then
        insert into public.subscriptions(
          subject_type,company_id,plan_id,status,started_at,expires_at,
          billing_period_days,billing_cycle,gateway_provider,last_payment_at,
          receipt_usage,usage_period_start
        ) values (
          'company',v_company.id,v_plan.id,'active',now(),now()+interval '30 days',
          30,'monthly','kursinha',now(),0,now()
        ) returning * into v_sub;
      else
        update public.subscriptions
        set plan_id=v_plan.id,status='active',
          expires_at=case when status='active' and expires_at>now()
            then expires_at+interval '30 days' else now()+interval '30 days' end,
          started_at=coalesce(started_at,now()),billing_period_days=30,billing_cycle='monthly',
          gateway_provider='kursinha',last_payment_at=now(),receipt_usage=0,usage_period_start=now(),
          credits_limit=null,credits_used=0,credits_expires_at=null,credit_warning_sent=false,
          manual_override=false,manual_override_reason=null,updated_at=now()
        where id=v_sub.id returning * into v_sub;
      end if;

      update public.companies
      set plan_id=v_plan.id,subscription_status='ativo',data_expiracao=v_sub.expires_at,
          trial_ends_at=null,suspended_at=null,suspended_reason=null
      where id=v_company.id;

      update public.billing_transactions
      set subject_type='company',company_id=v_company.id,subscription_id=v_sub.id,
          plan_id=v_plan.id,offer_code=v_plan.code,processed_at=now(),updated_at=now()
      where id=v_event_tx_id;

      return jsonb_build_object('ok',true,'activated',true,'company_id',v_company.id,'plan_code',v_plan.code);
    end if;

    if v_plan.audience='contabilista' then
      if nullif(v_email,'') is null then
        update public.billing_transactions set status='unmatched',processed_at=now(),updated_at=now()
        where id=v_event_tx_id;
        return jsonb_build_object('ok',true,'matched',false,'reason','BUYER_EMAIL_MISSING','sale_id',v_sale);
      end if;

      select p.* into v_profile
      from public.profiles p
      join public.accountants a on a.profile_id=p.id
      where lower(p.email)=v_email
        and p.role='contabilista'
        and p.is_active=true
      limit 1;

      if v_profile.id is null then
        update public.billing_transactions set status='unmatched',processed_at=now(),updated_at=now()
        where id=v_event_tx_id;
        return jsonb_build_object('ok',true,'matched',false,'reason','ACCOUNTANT_NOT_FOUND','sale_id',v_sale);
      end if;

      select * into v_sub
      from public.subscriptions
      where subject_type='accountant' and user_id=v_profile.id
      for update;

      if v_sub.id is not null and v_sub.manual_override then
        update public.billing_transactions
        set subject_type='accountant',user_id=v_profile.id,subscription_id=v_sub.id,
            plan_id=v_plan.id,offer_code=v_plan.code,processed_at=now(),updated_at=now()
        where id=v_event_tx_id;
        return jsonb_build_object('ok',true,'activated',false,'manual_override_preserved',true,
          'accountant_user_id',v_profile.id,'sale_id',v_sale);
      end if;

      if v_sub.id is null then
        insert into public.subscriptions(
          subject_type,user_id,plan_id,status,started_at,expires_at,
          billing_period_days,billing_cycle,gateway_provider,last_payment_at,
          receipt_usage,usage_period_start,max_companies_override
        ) values (
          'accountant',v_profile.id,v_plan.id,'active',now(),now()+interval '30 days',
          30,'monthly','kursinha',now(),0,now(),null
        ) returning * into v_sub;
      else
        update public.subscriptions
        set plan_id=v_plan.id,status='active',
          expires_at=case when status='active' and expires_at>now()
            then expires_at+interval '30 days' else now()+interval '30 days' end,
          started_at=coalesce(started_at,now()),billing_period_days=30,billing_cycle='monthly',
          gateway_provider='kursinha',last_payment_at=now(),receipt_usage=0,usage_period_start=now(),
          credits_limit=null,credits_used=0,credits_expires_at=null,credit_warning_sent=false,
          max_companies_override=null,manual_override=false,manual_override_reason=null,updated_at=now()
        where id=v_sub.id returning * into v_sub;
      end if;

      update public.billing_transactions
      set subject_type='accountant',user_id=v_profile.id,subscription_id=v_sub.id,
          plan_id=v_plan.id,offer_code=v_plan.code,processed_at=now(),updated_at=now()
      where id=v_event_tx_id;

      return jsonb_build_object('ok',true,'activated',true,'accountant_user_id',v_profile.id,'plan_code',v_plan.code);
    end if;
  end if;

  -- Without a trusted event timestamp, a cancellation cannot safely be ordered.
  if v_timestamp is null then
    update public.billing_transactions
    set status='unmatched',processed_at=now(),updated_at=now()
    where id=v_event_tx_id;
    return jsonb_build_object('ok',true,'cancelled',false,'reason','MISSING_EVENT_TIMESTAMP','sale_id',v_sale);
  end if;

  -- Cancellation events affect only the subscription that received the matching sale.
  select * into v_tx
  from public.billing_transactions
  where gateway_provider='kursinha'
    and external_sale_id=v_sale
    and event_type='sale.approved'
  order by created_at desc
  limit 1;

  if v_tx.id is null then
    update public.billing_transactions set processed_at=now(),updated_at=now()
    where id=v_event_tx_id;
    return jsonb_build_object('ok',true,'cancelled',true,'matched',false,'sale_id',v_sale);
  end if;

  if v_timestamp is not null
     and coalesce(v_tx.event_timestamp,v_tx.created_at)>v_timestamp then
    update public.billing_transactions set processed_at=now(),updated_at=now()
    where id=v_event_tx_id;
    return jsonb_build_object('ok',true,'cancelled',false,'out_of_order',true,'sale_id',v_sale);
  end if;

  if v_tx.subject_type='company' and v_tx.company_id is not null then
    select * into v_sub
    from public.subscriptions
    where subject_type='company' and company_id=v_tx.company_id
    for update;

    if v_sub.manual_override then
      update public.billing_transactions set processed_at=now(),updated_at=now()
      where id=v_event_tx_id;
      return jsonb_build_object('ok',true,'cancelled',false,'manual_override_preserved',true,'sale_id',v_sale);
    end if;

    if exists(
      select 1 from public.billing_transactions newer
      where newer.gateway_provider='kursinha'
        and newer.company_id=v_tx.company_id
        and newer.event_type='sale.approved'
        and newer.status='approved'
        and newer.external_sale_id<>v_sale
        and coalesce(newer.event_timestamp,newer.created_at)>coalesce(v_timestamp,now())
    ) then
      update public.billing_transactions set processed_at=now(),updated_at=now()
      where id=v_event_tx_id;
      return jsonb_build_object('ok',true,'cancelled',false,'newer_payment_exists',true,'sale_id',v_sale);
    end if;

    update public.subscriptions
    set status='cancelled',expires_at=now(),updated_at=now()
    where subject_type='company' and company_id=v_tx.company_id;

    update public.companies
    set subscription_status='vencido',data_expiracao=now()
    where id=v_tx.company_id;

  elsif v_tx.subject_type='accountant' and v_tx.user_id is not null then
    select * into v_sub
    from public.subscriptions
    where subject_type='accountant' and user_id=v_tx.user_id
    for update;

    if v_sub.manual_override then
      update public.billing_transactions set processed_at=now(),updated_at=now()
      where id=v_event_tx_id;
      return jsonb_build_object('ok',true,'cancelled',false,'manual_override_preserved',true,'sale_id',v_sale);
    end if;

    if exists(
      select 1 from public.billing_transactions newer
      where newer.gateway_provider='kursinha'
        and newer.user_id=v_tx.user_id
        and newer.event_type='sale.approved'
        and newer.status='approved'
        and newer.external_sale_id<>v_sale
        and coalesce(newer.event_timestamp,newer.created_at)>coalesce(v_timestamp,now())
    ) then
      update public.billing_transactions set processed_at=now(),updated_at=now()
      where id=v_event_tx_id;
      return jsonb_build_object('ok',true,'cancelled',false,'newer_payment_exists',true,'sale_id',v_sale);
    end if;

    update public.subscriptions
    set status='cancelled',expires_at=now(),updated_at=now()
    where subject_type='accountant' and user_id=v_tx.user_id;
  end if;

  update public.billing_transactions set processed_at=now(),updated_at=now()
  where id=v_event_tx_id;

  return jsonb_build_object('ok',true,'cancelled',true,'sale_id',v_sale);
end;
$function$;
