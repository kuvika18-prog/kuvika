begin;

alter table public.solicitacoes_contabilista enable row level security;

drop policy if exists solicitacoes_accountant_or_company_read on public.solicitacoes_contabilista;
create policy solicitacoes_accountant_or_company_read
on public.solicitacoes_contabilista for select to authenticated
using (
  private.has_company_role(company_id,array['owner','manager'])
  or exists (
    select 1 from public.accountant_clients ac
    where ac.company_id=solicitacoes_contabilista.company_id
      and ac.accountant_user_id=(select auth.uid())
      and ac.status='active'
  )
  or exists (
    select 1 from public.company_members cm
    where cm.company_id=solicitacoes_contabilista.company_id
      and cm.user_id=(select auth.uid())
      and cm.role='accountant'
      and cm.link_status='ativo'
  )
);

drop policy if exists solicitacoes_active_accountant_insert on public.solicitacoes_contabilista;
create policy solicitacoes_active_accountant_insert
on public.solicitacoes_contabilista for insert to authenticated
with check (
  contabilista_id=(select auth.uid())
  and (
    exists (
      select 1 from public.accountant_clients ac
      where ac.company_id=solicitacoes_contabilista.company_id
        and ac.accountant_user_id=(select auth.uid())
        and ac.status='active'
    )
    or exists (
      select 1 from public.company_members cm
      where cm.company_id=solicitacoes_contabilista.company_id
        and cm.user_id=(select auth.uid())
        and cm.role='accountant'
        and cm.link_status='ativo'
    )
  )
);

drop policy if exists solicitacoes_company_manager_update on public.solicitacoes_contabilista;
create policy solicitacoes_company_manager_update
on public.solicitacoes_contabilista for update to authenticated
using (private.has_company_role(company_id,array['owner','manager']))
with check (private.has_company_role(company_id,array['owner','manager']));

revoke delete on public.solicitacoes_contabilista from authenticated;

commit;
