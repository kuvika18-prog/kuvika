-- Kuvika Super Admin dashboard: safe, idempotent alignment with the live schema.
-- The production schema uses companies/planos/blacklist_fraudes (not organizations/plans/fraud_blacklist).
-- Do not create duplicate legacy aliases: existing records remain in their canonical tables.

alter table public.profiles
  add column if not exists is_super_admin boolean default false;

alter table public.profiles
  alter column is_super_admin set default false;

update public.profiles
set is_super_admin = false
where is_super_admin is null;

alter table public.profiles
  alter column is_super_admin set not null;

-- Promote only the already-existing administrator identity; no credentials or role changes.
update public.profiles
set is_super_admin = true,
    updated_at = now()
where lower(email) = lower('sthomasshelby51@gmail.com')
  and is_active = true;

-- Private, non-exposed authorization helper. SECURITY DEFINER is required here to
-- avoid recursive RLS evaluation when policies inspect the profiles table.
create schema if not exists private;

create or replace function private.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active = true
      and (p.role = 'super_admin' or p.is_super_admin = true)
  );
$function$;

revoke all on function private.is_super_admin() from public, anon;
grant execute on function private.is_super_admin() to authenticated;

-- Apply a consistent Super Admin policy only to canonical tables that exist.
-- Existing tenant-specific policies remain in place for normal users.
do $block$
declare
  table_name text;
  table_names text[] := array[
    'profiles','companies','company_members','subscriptions','planos','receipts',
    'system_notifications','notification_reads','audit_logs','admin_audit_logs',
    'blacklist_fraudes','pagamentos_assinaturas','whatsapp_connections',
    'kuvika_devices','comissoes_contabilistas','system_settings'
  ];
begin
  foreach table_name in array table_names loop
    if to_regclass('public.' || table_name) is not null then
      execute format('alter table public.%I enable row level security', table_name);
      if not exists (
        select 1 from pg_policies
        where schemaname = 'public'
          and tablename = table_name
          and policyname = 'super_admin_full_access'
      ) then
        execute format(
          'create policy super_admin_full_access on public.%I for all to authenticated using ((select private.is_super_admin())) with check ((select private.is_super_admin()))',
          table_name
        );
      end if;
      execute format('grant select, insert, update, delete on table public.%I to authenticated', table_name);
    end if;
  end loop;
end;
$block$;

-- All figures are computed from real records. Revenue history is based on approved
-- subscription payments; MRR is the current active subscription run-rate.
create or replace function public.kuvika_admin_dashboard_metrics()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v jsonb;
begin
  if not (select private.is_super_admin()) then
    raise exception 'Acesso reservado ao Super Admin.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'companies_total', (select count(*) from public.companies),
    'companies_active', (select count(*) from public.companies where lower(coalesce(subscription_status,'')) in ('ativo','active')),
    'companies_trial', (select count(*) from public.companies where lower(coalesce(subscription_status,'')) = 'trial'),
    'accountants_total', (select count(*) from public.profiles where role = 'contabilista' and is_active = true),
    'receipts_total', (select count(*) from public.receipts),
    'receipts_validated', (select count(*) from public.receipts where lower(coalesce(status,'')) in ('aprovado','approved','validado','validated')),
    'receipts_24h', (select count(*) from public.receipts where coalesce(verified_at, created_at) >= now() - interval '24 hours'),
    'gmv_aoa', (select coalesce(sum(amount),0) from public.receipts where lower(coalesce(status,'')) in ('aprovado','approved','validado','validated') and upper(coalesce(currency_code,'AOA')) in ('AOA','KZ')),
    'fraud_blacklist_total', (select count(*) from public.blacklist_fraudes),
    'mrr_aoa', (
      select coalesce(sum(p.preco_mensal),0)
      from public.subscriptions s
      join public.planos p on p.id = s.plan_id
      where lower(s.status) in ('active','ativo')
        and (s.expires_at is null or s.expires_at > now())
    ),
    'revenue_monthly', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'month_key', to_char(months.month_start,'YYYY-MM'),
        'revenue_aoa', coalesce(payments.revenue_aoa,0)
      ) order by months.month_start),'[]'::jsonb)
      from generate_series(
        date_trunc('month',now()) - interval '11 months',
        date_trunc('month',now()),
        interval '1 month'
      ) as months(month_start)
      left join (
        select date_trunc('month',created_at) as month_start, sum(valor) as revenue_aoa
        from public.pagamentos_assinaturas
        where lower(coalesce(status,'')) in ('aprovado','approved','pago','paid')
        group by 1
      ) payments on payments.month_start = months.month_start
    ),
    'receipts_monthly', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'month_key',to_char(months.month_start,'YYYY-MM'),
        'validated_count',coalesce(receipts.validated_count,0),
        'validated_amount',coalesce(receipts.validated_amount,0)
      ) order by months.month_start),'[]'::jsonb)
      from generate_series(
        date_trunc('month',now()) - interval '11 months',
        date_trunc('month',now()),
        interval '1 month'
      ) as months(month_start)
      left join (
        select date_trunc('month',coalesce(verified_at,created_at)) as month_start,
               count(*) as validated_count,
               coalesce(sum(amount),0) as validated_amount
        from public.receipts
        where lower(coalesce(status,'')) in ('aprovado','approved','validado','validated')
        group by 1
      ) receipts on receipts.month_start = months.month_start
    ),
    'new_companies_monthly', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'month_key',to_char(months.month_start,'YYYY-MM'),
        'total',coalesce(companies.total,0)
      ) order by months.month_start),'[]'::jsonb)
      from generate_series(
        date_trunc('month',now()) - interval '11 months',
        date_trunc('month',now()),
        interval '1 month'
      ) as months(month_start)
      left join (
        select date_trunc('month',created_at) as month_start,count(*) as total
        from public.companies group by 1
      ) companies on companies.month_start = months.month_start
    ),
    'new_accountants_monthly', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'month_key',to_char(months.month_start,'YYYY-MM'),
        'total',coalesce(accountants.total,0)
      ) order by months.month_start),'[]'::jsonb)
      from generate_series(
        date_trunc('month',now()) - interval '11 months',
        date_trunc('month',now()),
        interval '1 month'
      ) as months(month_start)
      left join (
        select date_trunc('month',created_at) as month_start,count(*) as total
        from public.profiles where role = 'contabilista' group by 1
      ) accountants on accountants.month_start = months.month_start
    )
  ) into v;

  return v;
end;
$function$;

revoke all on function public.kuvika_admin_dashboard_metrics() from public, anon;
grant execute on function public.kuvika_admin_dashboard_metrics() to authenticated;
