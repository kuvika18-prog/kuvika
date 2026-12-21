-- Allow the same accountant to be linked again after a revocation.
-- Revoked rows remain as immutable historical link records.
drop index if exists public.accountant_clients_accountant_company_uidx;

create unique index if not exists accountant_clients_active_accountant_company_uidx
  on public.accountant_clients (accountant_user_id, company_id)
  where status = 'active';

-- Keep the legacy company_members mirror compatible with the partial unique index.
create or replace function private.sync_company_member_to_accountant_client()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.role <> 'accountant' then
    return new;
  end if;

  if new.link_status = 'ativo' then
    insert into public.accountant_clients (
      accountant_user_id, company_id, status, linked_by, started_at, ended_at
    )
    values (
      new.user_id, new.company_id, 'active', new.invited_by,
      coalesce(new.started_at, now()), null
    )
    on conflict (accountant_user_id, company_id) where status = 'active'
    do update set
      linked_by = excluded.linked_by,
      started_at = excluded.started_at,
      ended_at = null,
      revoked_reason = null,
      updated_at = now();
  elsif new.link_status = 'revogado' then
    update public.accountant_clients
       set status = 'revoked',
           ended_at = coalesce(new.ended_at, now()),
           revoked_reason = coalesce(revoked_reason, 'Acesso revogado pela empresa'),
           updated_at = now()
     where accountant_user_id = new.user_id
       and company_id = new.company_id
       and status = 'active';
  end if;

  return new;
end;
$function$;

comment on index public.accountant_clients_active_accountant_company_uidx is
  'Prevents duplicate active links for an accountant/company pair while retaining revoked link history.';
