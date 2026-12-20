begin;

drop policy if exists accountant_clients_participant_read on public.accountant_clients;
create policy accountant_clients_participant_read
on public.accountant_clients for select to authenticated
using (
  (accountant_user_id=(select auth.uid()) and status='active')
  or exists (
    select 1 from public.companies c
    where c.id=accountant_clients.company_id and c.owner_user_id=(select auth.uid())
  )
  or exists (
    select 1 from public.company_members cm
    where cm.company_id=accountant_clients.company_id
      and cm.user_id=(select auth.uid()) and cm.link_status='ativo'
  )
  or (select private.kuvika_is_super_admin())
);

drop policy if exists accountant_client_transfers_participant_read on public.accountant_client_transfers;
create policy accountant_client_transfers_participant_read
on public.accountant_client_transfers for select to authenticated
using (
  exists (
    select 1 from public.companies c
    where c.id=accountant_client_transfers.company_id and c.owner_user_id=(select auth.uid())
  )
  or private.has_company_role(accountant_client_transfers.company_id,array['owner','manager'])
  or (select private.kuvika_is_super_admin())
);

commit;
