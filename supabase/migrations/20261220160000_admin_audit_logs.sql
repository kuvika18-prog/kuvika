-- Ensure Super Admin audit history exists in every environment.
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_logs_created_at_idx
  on public.admin_audit_logs(created_at desc);
create index if not exists admin_audit_logs_actor_idx
  on public.admin_audit_logs(actor_user_id, created_at desc);

alter table public.admin_audit_logs enable row level security;

drop policy if exists admin_audit_logs_super_admin_read on public.admin_audit_logs;
create policy admin_audit_logs_super_admin_read
  on public.admin_audit_logs for select to authenticated
  using ((select private.kuvika_is_super_admin()));

drop policy if exists admin_audit_logs_super_admin_insert on public.admin_audit_logs;
create policy admin_audit_logs_super_admin_insert
  on public.admin_audit_logs for insert to authenticated
  with check ((select private.kuvika_is_super_admin()));

grant select, insert on public.admin_audit_logs to authenticated;
