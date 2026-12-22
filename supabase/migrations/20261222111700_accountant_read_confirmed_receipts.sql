-- Allow linked accountants to read all canonical approved receipt statuses.
-- The frontend treats "confirmado" and "aprovado" as validated, while older
-- rows may use "approved". Keep the archived monthly-closing access rule intact.

drop policy if exists receipts_accountant_active_or_archived_history on public.receipts;

create policy receipts_accountant_active_or_archived_history
on public.receipts
for select
to authenticated
using (
  (
    status = any (array['approved'::text, 'aprovado'::text, 'confirmado'::text])
    and exists (
      select 1
      from public.accountant_clients ac
      where ac.company_id = receipts.company_id
        and ac.accountant_user_id = (select auth.uid())
        and ac.status = 'active'
    )
  )
  or
  (
    is_archived = true
    and closing_id is not null
    and exists (
      select 1
      from public.monthly_closings mc
      join public.accountant_clients ac on ac.id = mc.accountant_client_id
      where mc.id = receipts.closing_id
        and mc.accountant_user_id = (select auth.uid())
        and mc.retention_until >= now()
        and ac.accountant_user_id = (select auth.uid())
        and ac.started_at <= mc.created_at
        and (ac.ended_at is null or ac.ended_at >= mc.created_at)
    )
  )
);
