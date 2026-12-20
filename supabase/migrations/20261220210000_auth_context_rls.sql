-- Permissões mínimas usadas durante o bootstrap da sessão no frontend.
-- O login nunca deve depender de uma política exclusiva do Super Admin.

alter table if exists public.profiles enable row level security;
alter table if exists public.companies enable row level security;
alter table if exists public.company_members enable row level security;

 drop policy if exists profiles_self_read on public.profiles;
create policy profiles_self_read
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists companies_owner_read on public.companies;
create policy companies_owner_read
  on public.companies for select to authenticated
  using (owner_user_id = (select auth.uid()));

drop policy if exists company_members_self_read on public.company_members;
create policy company_members_self_read
  on public.company_members for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists whatsapp_connections_company_owner_read on public.whatsapp_connections;
create policy whatsapp_connections_company_owner_read
  on public.whatsapp_connections for select to authenticated
  using (exists (
    select 1 from public.companies c
    where c.id = whatsapp_connections.company_id
      and c.owner_user_id = (select auth.uid())
  ));

drop policy if exists bank_accounts_company_owner_read on public.bank_accounts;
create policy bank_accounts_company_owner_read
  on public.bank_accounts for select to authenticated
  using (exists (
    select 1 from public.companies c
    where c.id = bank_accounts.company_id
      and c.owner_user_id = (select auth.uid())
  ));

drop policy if exists company_settings_company_owner_read on public.company_settings;
create policy company_settings_company_owner_read
  on public.company_settings for select to authenticated
  using (exists (
    select 1 from public.companies c
    where c.id = company_settings.company_id
      and c.owner_user_id = (select auth.uid())
  ));
