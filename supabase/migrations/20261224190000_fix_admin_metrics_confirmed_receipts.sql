-- Move admin revenue and subscription counts to the canonical subscription/billing ledger.
-- The legacy pagamentos_assinaturas table is retained for backward compatibility.

create or replace function public.kuvika_admin_dashboard_metrics()
returns jsonb
language plpgsql
stable
set search_path = ''
as $function$
declare
  v jsonb;
begin
  if not (select private.is_super_admin()) then
    raise exception 'Acesso reservado ao Super Admin.' using errcode='42501';
  end if;

  select jsonb_build_object(
    'companies_total', (select count(*) from public.companies),
    'companies_active', (
      select count(*) from public.subscriptions s
      where s.subject_type='company'
        and s.status in ('active','ativo')
        and (s.expires_at is null or s.expires_at > now())
    ),
    'companies_trial', (
      select count(*) from public.subscriptions s
      where s.subject_type='company'
        and s.status='trial'
        and (s.expires_at is null or s.expires_at > now())
    ),
    'accountants_total', (
      select count(*) from public.profiles
      where role='contabilista' and is_active=true
    ),
    'receipts_total', (select count(*) from public.receipts),
    'receipts_validated', (
      select count(*) from public.receipts
      where lower(coalesce(status,'')) in ('aprovado','approved','validado','validated','confirmado','confirmed')
    ),
    'receipts_24h', (
      select count(*) from public.receipts
      where coalesce(verified_at,created_at) >= now()-interval '24 hours'
    ),
    'gmv_aoa', (
      select coalesce(sum(amount),0) from public.receipts
      where lower(coalesce(status,'')) in ('aprovado','approved','validado','validated','confirmado','confirmed')
        and upper(coalesce(currency_code,'AOA')) in ('AOA','KZ')
    ),
    'fraud_blacklist_total', (select count(*) from public.blacklist_fraudes),
    'mrr_aoa', (
      select coalesce(sum(coalesce(s.founder_price_aoa,p.preco_mensal)),0)
      from public.subscriptions s
      join public.planos p on p.id=s.plan_id
      where lower(s.status) in ('active','ativo')
        and (s.expires_at is null or s.expires_at>now())
    ),
    'revenue_monthly', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'month_key',to_char(m.month_start,'YYYY-MM'),
            'revenue_aoa',coalesce(x.revenue_aoa,0)
          ) order by m.month_start
        ),
        '[]'::jsonb
      )
      from generate_series(
        date_trunc('month',now())-interval '11 months',
        date_trunc('month',now()),
        interval '1 month'
      ) m(month_start)
      left join (
        select
          date_trunc('month',coalesce(bt.event_timestamp,bt.created_at)) month_start,
          sum(bt.amount_aoa) revenue_aoa
        from public.billing_transactions bt
        where bt.gateway_provider='kursinha'
          and bt.event_type='sale.approved'
          and bt.status='approved'
          and upper(coalesce(bt.currency_code,'AOA'))='AOA'
          and bt.amount_aoa is not null
          and not exists (
            select 1
            from public.billing_transactions cancelled
            where cancelled.gateway_provider=bt.gateway_provider
              and cancelled.external_sale_id=bt.external_sale_id
              and cancelled.event_type='sale.cancelled'
              and cancelled.status='cancelled'
              and cancelled.processed_at is not null
              and cancelled.event_timestamp is not null
              and cancelled.event_timestamp >= coalesce(bt.event_timestamp,bt.created_at)
          )
        group by 1
      ) x on x.month_start=m.month_start
    ),
    'receipts_monthly', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'month_key',to_char(m.month_start,'YYYY-MM'),
            'validated_count',coalesce(x.validated_count,0),
            'validated_amount',coalesce(x.validated_amount,0)
          ) order by m.month_start
        ),
        '[]'::jsonb
      )
      from generate_series(
        date_trunc('month',now())-interval '11 months',
        date_trunc('month',now()),
        interval '1 month'
      ) m(month_start)
      left join (
        select
          date_trunc('month',coalesce(verified_at,created_at)) month_start,
          count(*) validated_count,
          coalesce(sum(amount),0) validated_amount
        from public.receipts
        where lower(coalesce(status,'')) in ('aprovado','approved','validado','validated','confirmado','confirmed')
        group by 1
      ) x on x.month_start=m.month_start
    ),
    'new_companies_monthly', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'month_key',to_char(m.month_start,'YYYY-MM'),
            'total',coalesce(x.total,0)
          ) order by m.month_start
        ),
        '[]'::jsonb
      )
      from generate_series(
        date_trunc('month',now())-interval '11 months',
        date_trunc('month',now()),
        interval '1 month'
      ) m(month_start)
      left join (
        select date_trunc('month',created_at) month_start,count(*) total
        from public.companies group by 1
      ) x on x.month_start=m.month_start
    ),
    'new_accountants_monthly', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'month_key',to_char(m.month_start,'YYYY-MM'),
            'total',coalesce(x.total,0)
          ) order by m.month_start
        ),
        '[]'::jsonb
      )
      from generate_series(
        date_trunc('month',now())-interval '11 months',
        date_trunc('month',now()),
        interval '1 month'
      ) m(month_start)
      left join (
        select date_trunc('month',created_at) month_start,count(*) total
        from public.profiles where role='contabilista' group by 1
      ) x on x.month_start=m.month_start
    )
  ) into v;

  return v;
end;
$function$;
