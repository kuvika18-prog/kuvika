-- Kuvika Super Admin access and control-tower data model.
-- Idempotent; uses the deployed schema names (companies, planos, blacklist_fraudes).

alter table public.profiles add column if not exists is_super_admin boolean not null default false;

-- Preserve the already-authorized Super Admin role; never promote by email or user metadata.
update public.profiles set is_super_admin = true where role = 'super_admin' and is_active = true;

create or replace function private.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active = true
      and (p.role = 'super_admin' or p.is_super_admin = true)
  );
$function$;

create or replace function private.kuvika_is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.is_super_admin();
$function$;

-- New notification inbox; existing aviso_globais is retained for compatibility.
create table if not exists public.system_notifications (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  message text not null,
  notification_type text not null default 'info' check (notification_type in ('info','warning','urgent','update')),
  audience text not null default 'all' check (audience in ('all','companies','accountants','specific')),
  target_user_id uuid references auth.users(id) on delete cascade,
  target_company_id uuid references public.companies(id) on delete cascade,
  action_label text,
  action_url text,
  is_published boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz
);
create index if not exists system_notifications_published_created_idx
  on public.system_notifications(is_published, created_at desc);
create index if not exists system_notifications_target_user_idx
  on public.system_notifications(target_user_id) where target_user_id is not null;
create index if not exists system_notifications_target_company_idx
  on public.system_notifications(target_company_id) where target_company_id is not null;

create table if not exists public.notification_reads (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.system_notifications(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  dismissed_at timestamptz,
  unique(notification_id, user_id)
);
create index if not exists notification_reads_user_idx on public.notification_reads(user_id, read_at desc);

alter table public.system_notifications enable row level security;
alter table public.notification_reads enable row level security;

drop policy if exists system_notifications_super_admin_all on public.system_notifications;
create policy system_notifications_super_admin_all on public.system_notifications
for all to authenticated using ((select private.is_super_admin()))
with check ((select private.is_super_admin()));

drop policy if exists system_notifications_recipient_read on public.system_notifications;
create policy system_notifications_recipient_read on public.system_notifications
for select to authenticated using (
  is_published = true
  and (expires_at is null or expires_at > now())
  and (
    target_user_id = (select auth.uid())
    or (
      target_company_id is not null and exists (
        select 1 from public.companies c
        where c.id = system_notifications.target_company_id
          and c.owner_user_id = (select auth.uid())
      )
    )
    or (
      audience = 'all'
      and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role in ('empresa','contabilista'))
    )
    or (
      audience = 'companies'
      and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'empresa')
    )
    or (
      audience = 'accountants'
      and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'contabilista')
    )
  )
);

drop policy if exists notification_reads_super_admin_all on public.notification_reads;
create policy notification_reads_super_admin_all on public.notification_reads
for all to authenticated using ((select private.is_super_admin()))
with check ((select private.is_super_admin()));

drop policy if exists notification_reads_self_manage on public.notification_reads;
create policy notification_reads_self_manage on public.notification_reads
for all to authenticated using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- Explicit global administrative policy on deployed business tables.
-- Do not create duplicate "organizations", "plans", or "fraud_blacklist" tables:
-- this project uses companies, planos, and blacklist_fraudes.
do $policy$
declare
  t text;
  target_tables text[] := array[
    'profiles','companies','company_members','subscriptions','planos','receipts',
    'system_notifications','audit_logs','admin_audit_logs','blacklist_fraudes',
    'whatsapp_connections','whatsapp_sessions','kuvika_devices','pagamentos_assinaturas',
    'pagamentos_comissoes','avisos_globais','system_settings','accountant_clients',
    'monthly_closings','bank_transactions','bank_accounts','reconciliations'
  ];
begin
  foreach t in array target_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('drop policy if exists super_admin_full_access on public.%I', t);
      execute format(
        'create policy super_admin_full_access on public.%I for all to authenticated using ((select private.is_super_admin())) with check ((select private.is_super_admin()))',
        t
      );
    end if;
  end loop;
end;
$policy$;

-- A safe aggregate endpoint for the admin dashboard. It is invoker-security:
-- RLS remains in force and the function rejects non-admin sessions.
create or replace function public.kuvika_admin_dashboard_metrics()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if not (select private.is_super_admin()) then
    raise exception 'Acesso reservado ao Super Admin.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'companies_total', (select count(*) from public.companies),
    'companies_active', (select count(*) from public.companies where subscription_status in ('ativo','active')),
    'companies_trial', (select count(*) from public.companies where subscription_status = 'trial'),
    'accountants_total', (select count(*) from public.profiles where role = 'contabilista'),
    'receipts_total', (select count(*) from public.receipts),
    'receipts_validated', (select count(*) from public.receipts where status in ('aprovado','approved','validado','validated')),
    'receipts_24h', (select count(*) from public.receipts where coalesce(verified_at,created_at) >= now() - interval '24 hours'),
    'gmv_aoa', (select coalesce(sum(amount),0) from public.receipts where status in ('aprovado','approved','validado','validated') and coalesce(currency_code,'AOA') in ('AOA','Kz')),
    'fraud_blacklist_total', (select count(*) from public.blacklist_fraudes),
    'mrr_aoa', (select coalesce(sum(p.preco_mensal),0) from public.subscriptions s join public.planos p on p.id=s.plan_id where s.status in ('active','ativo') and (s.expires_at is null or s.expires_at > now())),
    'receipts_monthly', (select coalesce(jsonb_agg(x order by x.month), '[]'::jsonb) from (
      select to_char(date_trunc('month', coalesce(verified_at,created_at)), 'YYYY-MM') as month,
             count(*) as validated_count, coalesce(sum(amount),0) as validated_amount
      from public.receipts
      where status in ('aprovado','approved','validado','validated')
        and coalesce(verified_at,created_at) >= date_trunc('month', now()) - interval '11 months'
      group by 1
    ) x),
    'new_companies_monthly', (select coalesce(jsonb_agg(x order by x.month), '[]'::jsonb) from (
      select to_char(date_trunc('month', created_at), 'YYYY-MM') as month, count(*) as total
      from public.companies where created_at >= date_trunc('month', now()) - interval '11 months'
      group by 1
    ) x),
    'new_accountants_monthly', (select coalesce(jsonb_agg(x order by x.month), '[]'::jsonb) from (
      select to_char(date_trunc('month', created_at), 'YYYY-MM') as month, count(*) as total
      from public.profiles where role='contabilista' and created_at >= date_trunc('month', now()) - interval '11 months'
      group by 1
    ) x)
  ) into v_result;
  return v_result;
end;
$function$;

revoke all on function public.kuvika_admin_dashboard_metrics() from public, anon;
grant execute on function public.kuvika_admin_dashboard_metrics() to authenticated;

grant select, insert, update, delete on public.system_notifications, public.notification_reads to authenticated;
