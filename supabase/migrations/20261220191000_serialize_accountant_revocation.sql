-- Serialize revocation validation with the existing link mutation lock.
create or replace function public.revoke_accountant_access(org_id uuid, accountant_user_id uuid)
returns public.accountant_clients
language plpgsql
security invoker
set search_path = 'pg_catalog', 'public', 'private'
as $function$
declare
  v_link public.accountant_clients;
begin
  perform pg_advisory_xact_lock(hashtext(org_id::text), 871203);
  if not exists (
    select 1 from public.accountant_clients ac
    where ac.company_id = org_id
      and ac.accountant_user_id = revoke_accountant_access.accountant_user_id
      and ac.status = 'active'
  ) then
    raise exception 'Não existe vínculo activo para este contabilista nesta empresa.' using errcode = '22023';
  end if;
  select * into v_link
  from private.kuvika_revoke_accountant_link(org_id, 'Acesso revogado pela empresa');
  return v_link;
end;
$function$;
revoke all on function public.revoke_accountant_access(uuid, uuid) from public, anon;
grant execute on function public.revoke_accountant_access(uuid, uuid) to authenticated;
