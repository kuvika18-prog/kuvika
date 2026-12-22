-- Extend the signed Kursinha webhook to activate accountant subscriptions safely.
-- This migration is additive and is not applied to production by this change.

CREATE OR REPLACE FUNCTION private.kuvika_process_kursinha_accountant_event(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_event text := p_payload->>'event';
  v_data jsonb := coalesce(p_payload->'data','{}'::jsonb);
  v_sale text := v_data->>'saleId';
  v_product text := coalesce(v_data#>>'{product,id}',v_data->>'product_id');
  v_plan_code text := lower(coalesce(nullif(v_data->>'plan_slug',''),nullif(v_data#>>'{product,slug}',''),nullif(v_data#>>'{product,code}','')));
  v_email text := lower(coalesce(v_data#>>'{buyer,email}',v_data->>'email',''));
  v_amount numeric := nullif(coalesce(v_data#>>'{product,price}',v_data->>'amount',''),'')::numeric;
  v_timestamp timestamptz := nullif(p_payload->>'timestamp','')::timestamptz;
  v_user_text text := nullif(p_payload#>>'{_kuvika,user_id}','');
  v_user_id uuid;
  v_plan public.planos%rowtype;
  v_sub public.subscriptions%rowtype;
  v_tx public.billing_transactions%rowtype;
  v_approved public.billing_transactions%rowtype;
  v_free_plan_id uuid;
  v_matches integer := 0;
BEGIN
  if v_event not in ('sale.pending','sale.approved','sale.cancelled') or nullif(v_sale,'') is null then
    raise exception 'INVALID_KURSINHA_PAYLOAD';
  end if;

  if v_user_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_user_id := v_user_text::uuid;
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

  if v_tx.id is null then
    return jsonb_build_object('ok',true,'duplicate',true);
  end if;

  if v_event='sale.pending' then
    return jsonb_build_object('ok',true,'pending',true,'subject_type','accountant');
  end if;

  if v_event='sale.approved' then
    if exists(
      select 1 from public.billing_transactions cancelled
      where cancelled.gateway_provider='kursinha'
        and cancelled.external_sale_id=v_sale
        and cancelled.event_type='sale.cancelled'
        and (cancelled.event_timestamp is null or v_timestamp is null or cancelled.event_timestamp>=v_timestamp)
    ) then
      update public.billing_transactions
      set status='cancelled',processed_at=now(),updated_at=now()
      where id=v_tx.id;
      return jsonb_build_object('ok',true,'cancelled',true,'out_of_order',true,'sale_id',v_sale);
    end if;

    if v_product is not null then
      select * into v_plan from public.planos
      where audience='contabilista' and is_active and kursinha_product_id=v_product
      limit 1;
    else
      select * into v_plan from public.planos
      where audience='contabilista' and is_active and code=v_plan_code
      limit 1;
    end if;

    if v_plan.id is null then
      update public.billing_transactions
      set status='unmatched',processed_at=now(),updated_at=now()
      where id=v_tx.id;
      return jsonb_build_object('ok',true,'matched',false,'reason','ACCOUNTANT_PRODUCT_NOT_MAPPED','sale_id',v_sale);
    end if;

    if v_user_id is null then
      select count(*) into v_matches from public.profiles p
      where lower(coalesce(p.email,''))=v_email
        and p.role='contabilista' and p.is_active=true;
      if v_matches=1 then
        select p.id into v_user_id from public.profiles p
        where lower(coalesce(p.email,''))=v_email
          and p.role='contabilista' and p.is_active=true
        limit 1;
      end if;
    end if;

    if v_user_id is null or not exists(
      select 1 from public.profiles p
      where p.id=v_user_id
        and p.role='contabilista'
        and p.is_active=true
        and lower(coalesce(p.email,''))=v_email
    ) then
      update public.billing_transactions
      set status='unmatched',processed_at=now(),updated_at=now()
      where id=v_tx.id;
      return jsonb_build_object('ok',true,'matched',false,'reason','ACCOUNTANT_PROFILE_NOT_UNAMBIGUOUS','sale_id',v_sale);
    end if;

    select * into v_sub from public.subscriptions
    where subject_type='accountant' and user_id=v_user_id
    for update;

    if v_sub.id is null then
      insert into public.subscriptions(
        subject_type,user_id,plan_id,status,started_at,expires_at,grace_until,
        billing_period_days,billing_cycle,gateway_provider,last_payment_at,
        receipt_usage,usage_period_start,max_companies_override
      ) values (
        'accountant',v_user_id,v_plan.id,'active',now(),now()+interval '30 days',now()+interval '33 days',
        30,'monthly','kursinha',now(),0,now(),null
      )
      returning * into v_sub;
    else
      update public.subscriptions
      set plan_id=v_plan.id,
          status='active',
          expires_at=case when status='active' and expires_at>now() then expires_at+interval '30 days' else now()+interval '30 days' end,
          grace_until=case when status='active' and expires_at>now() then expires_at+interval '33 days' else now()+interval '33 days' end,
          started_at=coalesce(started_at,now()),
          billing_period_days=30,
          billing_cycle='monthly',
          gateway_provider='kursinha',
          last_payment_at=now(),
          receipt_usage=0,
          usage_period_start=now(),
          max_companies_override=case
            when manual_override and max_companies_override>v_plan.max_managed_companies then max_companies_override
            else null
          end,
          credits_limit=null,
          credits_used=0,
          credits_expires_at=null,
          credit_warning_sent=false,
          updated_at=now()
      where id=v_sub.id
      returning * into v_sub;
    end if;

    update public.billing_transactions
    set subject_type='accountant',
        user_id=v_user_id,
        company_id=null,
        subscription_id=v_sub.id,
        plan_id=v_plan.id,
        offer_code=v_plan.code,
        status='approved',
        processed_at=now(),
        updated_at=now()
    where id=v_tx.id;

    return jsonb_build_object(
      'ok',true,
      'activated',true,
      'subject_type','accountant',
      'user_id',v_user_id,
      'plan_code',v_plan.code
    );
  end if;

  select * into v_approved from public.billing_transactions
  where gateway_provider='kursinha'
    and external_sale_id=v_sale
    and event_type='sale.approved'
  order by created_at desc
  limit 1;

  if v_approved.id is not null
     and v_approved.subject_type='accountant'
     and v_approved.user_id is not null then
    if not exists(
      select 1 from public.billing_transactions newer
      where newer.gateway_provider='kursinha'
        and newer.event_type='sale.approved'
        and newer.subject_type='accountant'
        and newer.user_id=v_approved.user_id
        and newer.external_sale_id<>v_sale
        and (
          newer.created_at>v_approved.created_at
          or coalesce(newer.event_timestamp,newer.created_at)>coalesce(v_timestamp,v_approved.event_timestamp,v_approved.created_at)
        )
    ) then
      select p.id into v_free_plan_id from public.planos p
      where p.code='accountant_free' and p.audience='contabilista' and p.is_active
      limit 1;

      if v_free_plan_id is not null then
        update public.subscriptions
        set plan_id=v_free_plan_id,
            status='active',
            expires_at=null,
            grace_until=null,
            max_companies_override=5,
            gateway_provider=null,
            updated_at=now()
        where subject_type='accountant' and user_id=v_approved.user_id;
      else
        update public.subscriptions
        set status='cancelled',expires_at=now(),updated_at=now()
        where subject_type='accountant' and user_id=v_approved.user_id;
      end if;

      update public.billing_transactions
      set subject_type='accountant',
          user_id=v_approved.user_id,
          subscription_id=v_approved.subscription_id,
          plan_id=v_approved.plan_id,
          offer_code=v_approved.offer_code,
          processed_at=now(),
          updated_at=now()
      where id=v_tx.id;
    end if;
  end if;

  return jsonb_build_object('ok',true,'cancelled',true,'sale_id',v_sale);
END
$function$;

revoke all on function private.kuvika_process_kursinha_accountant_event(jsonb) from public, anon, authenticated;
grant execute on function private.kuvika_process_kursinha_accountant_event(jsonb) to service_role;

CREATE OR REPLACE FUNCTION private.kuvika_process_kursinha_event(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_event text:=p_payload->>'event';
  v_data jsonb:=coalesce(p_payload->'data','{}'::jsonb);
  v_sale text:=v_data->>'saleId';
  v_product text:=coalesce(v_data#>>'{product,id}',v_data->>'product_id');
  v_plan_code text:=lower(coalesce(nullif(v_data->>'plan_slug',''),nullif(v_data#>>'{product,slug}',''),nullif(v_data#>>'{product,code}','')));
  v_user_text text:=nullif(p_payload#>>'{_kuvika,user_id}','');
  v_client_reference text:=nullif(v_data->>'client_reference','');
  v_user_id uuid;
  v_company_ref uuid;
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

  if v_user_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_user_id:=v_user_text::uuid;
  end if;
  if v_client_reference ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_company_ref:=v_client_reference::uuid;
  end if;

  -- Product ID is authoritative; signed plan code is used only when no product ID exists.
  if v_event in ('sale.pending','sale.approved') then
    if v_product is not null then
      if exists(select 1 from public.planos p where p.audience='contabilista' and p.is_active and p.kursinha_product_id=v_product) then
        return private.kuvika_process_kursinha_accountant_event(p_payload);
      end if;
    elsif v_plan_code is not null and exists(
      select 1 from public.planos p where p.audience='contabilista' and p.is_active and p.code=v_plan_code
    ) then
      return private.kuvika_process_kursinha_accountant_event(p_payload);
    end if;
  elsif v_event='sale.cancelled' and exists(
    select 1 from public.billing_transactions approved
    where approved.gateway_provider='kursinha'
      and approved.external_sale_id=v_sale
      and approved.event_type='sale.approved'
      and approved.subject_type='accountant'
  ) then
    return private.kuvika_process_kursinha_accountant_event(p_payload);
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

  if v_event='sale.approved' then if exists(select 1 from public.billing_transactions cancelled where cancelled.gateway_provider='kursinha' and cancelled.external_sale_id=v_sale and cancelled.event_type='sale.cancelled' and (cancelled.event_timestamp is null or v_timestamp is null or cancelled.event_timestamp>=v_timestamp)) then update public.billing_transactions set status='cancelled',processed_at=now(),updated_at=now() where id=v_tx.id; return jsonb_build_object('ok',true,'cancelled',true,'out_of_order',true,'sale_id',v_sale); end if;
    if v_product is not null then
      select * into v_plan from public.planos where audience='empresa' and is_active and kursinha_product_id=v_product limit 1;
    end if;
    if v_plan.id is null and v_product is null and v_plan_code is not null then
      select * into v_plan from public.planos
       where audience='empresa' and is_active and code=v_plan_code limit 1;
    end if;
    if v_plan.id is null and v_product is null and v_plan_code is null and v_amount is not null then
      select count(*) into v_matches from public.planos
       where audience='empresa' and is_active and preco_mensal=v_amount and checkout_url is not null;
      if v_matches=1 then
        select * into v_plan from public.planos
         where audience='empresa' and is_active and preco_mensal=v_amount and checkout_url is not null limit 1;
      end if;
    end if;
    if v_user_id is not null then
      if v_company_ref is not null then
        select c.* into v_company from public.companies c
        where c.id=v_company_ref and c.owner_user_id=v_user_id;
      else
        select count(*) into v_matches from public.companies c where c.owner_user_id=v_user_id;
        if v_matches=1 then
          select * into v_company from public.companies c where c.owner_user_id=v_user_id limit 1;
        end if;
      end if;
    else
      select count(*) into v_matches from public.companies c
        left join public.profiles p on p.id=c.owner_user_id
        where lower(coalesce(p.email,c.email,''))=v_email;
      if v_matches=1 then
        select c.* into v_company from public.companies c
          left join public.profiles p on p.id=c.owner_user_id
          where lower(coalesce(p.email,c.email,''))=v_email limit 1;
      end if;
    end if;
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
        expires_at=case when status='active' and expires_at>now() then expires_at+interval '30 days' else now()+interval '30 days' end,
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
  if v_tx.company_id is not null and not exists(select 1 from public.billing_transactions newer where newer.company_id=v_tx.company_id and newer.event_type='sale.approved' and newer.external_sale_id<>v_sale and coalesce(newer.event_timestamp,newer.created_at)>coalesce(v_timestamp,now())) then
    update public.subscriptions set status='cancelled',expires_at=now(),updated_at=now()
     where subject_type='company' and company_id=v_tx.company_id;
    update public.companies set subscription_status='vencido',data_expiracao=now()
     where id=v_tx.company_id;
  end if;
  return jsonb_build_object('ok',true,'cancelled',true,'sale_id',v_sale);
end $function$;

revoke all on function private.kuvika_process_kursinha_event(jsonb) from public, anon, authenticated;
grant execute on function private.kuvika_process_kursinha_event(jsonb) to service_role;
revoke all on function public.kuvika_process_kursinha_event(jsonb) from public, anon, authenticated;
grant execute on function public.kuvika_process_kursinha_event(jsonb) to service_role;
