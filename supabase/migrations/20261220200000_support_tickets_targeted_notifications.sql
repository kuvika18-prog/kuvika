-- Kuvika: suporte nos portais e notificações dirigidas
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  requester_user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid null references public.companies(id) on delete set null,
  requester_role text not null check (requester_role in ('empresa','contabilista')),
  subject text not null check (char_length(trim(subject)) between 4 and 180),
  message text not null check (char_length(trim(message)) between 10 and 10000),
  category text not null default 'geral',
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'open' check (status in ('open','in_progress','waiting_user','resolved','closed')),
  admin_response text null,
  assigned_to uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz null
);
create index if not exists support_tickets_status_created_idx on public.support_tickets(status,created_at desc);
create index if not exists support_tickets_requester_created_idx on public.support_tickets(requester_user_id,created_at desc);
create index if not exists support_tickets_company_created_idx on public.support_tickets(company_id,created_at desc);
alter table public.support_tickets enable row level security;
grant select,insert,update on public.support_tickets to authenticated;
do $$
begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='support_tickets' and policyname='support_tickets_requester_read') then
  create policy support_tickets_requester_read on public.support_tickets for select to authenticated
  using (requester_user_id=(select auth.uid()) or (select private.is_super_admin()) or (company_id is not null and exists(select 1 from public.company_members m where m.company_id=support_tickets.company_id and m.user_id=(select auth.uid()) and m.link_status='ativo')));
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='support_tickets' and policyname='support_tickets_requester_insert') then
  create policy support_tickets_requester_insert on public.support_tickets for insert to authenticated
  with check (
    requester_user_id=(select auth.uid())
    and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role=support_tickets.requester_role and p.role in ('empresa','contabilista') and p.is_active=true)
    and (company_id is null or exists(select 1 from public.companies c where c.id=support_tickets.company_id and (c.owner_user_id=(select auth.uid()) or exists(select 1 from public.company_members m where m.company_id=c.id and m.user_id=(select auth.uid()) and m.link_status='ativo'))))
  );
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='support_tickets' and policyname='support_tickets_admin_update') then
  create policy support_tickets_admin_update on public.support_tickets for update to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));
 end if;
end $$;
drop policy if exists system_notifications_recipient_read on public.system_notifications;
create policy system_notifications_recipient_read on public.system_notifications for select to authenticated
using (
 is_published=true and (expires_at is null or expires_at>now()) and (
  target_user_id=(select auth.uid())
  or (target_company_id is not null and (
    exists(select 1 from public.companies c where c.id=system_notifications.target_company_id and c.owner_user_id=(select auth.uid()))
    or exists(select 1 from public.company_members m where m.company_id=system_notifications.target_company_id and m.user_id=(select auth.uid()) and m.link_status='ativo')
  ))
  or (target_user_id is null and target_company_id is null and audience='all' and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role in ('empresa','contabilista')))
  or (target_user_id is null and target_company_id is null and audience='companies' and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='empresa'))
  or (target_user_id is null and target_company_id is null and audience='accountants' and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='contabilista'))
 )
);

do $$
begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime')
 and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='support_tickets') then
  alter publication supabase_realtime add table public.support_tickets;
 end if;
end $$;
