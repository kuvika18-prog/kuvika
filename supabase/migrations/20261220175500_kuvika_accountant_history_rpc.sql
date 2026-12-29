begin;
create or replace function public.get_company_accountant_history(p_company_id uuid)
returns table(
  link_id uuid,
  accountant_user_id uuid,
  accountant_name text,
  status text,
  started_at timestamptz,
  ended_at timestamptz,
  revoked_reason text,
  linked_by uuid
)
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare v_actor uuid := auth.uid();
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode = '28000'; end if;
  if not exists (select 1 from public.companies c where c.id = p_company_id and c.owner_user_id = v_actor)
     and not private.has_company_role(p_company_id, array['owner','manager']) then
    raise exception 'Sem autorização para consultar o histórico desta empresa.' using errcode = '42501';
  end if;
  return query
  select ac.id,ac.accountant_user_id,coalesce(nullif(p.professional_name,''),p.full_name,'Contabilista'),
         ac.status,ac.started_at,ac.ended_at,ac.revoked_reason,ac.linked_by
  from public.accountant_clients ac
  join public.profiles p on p.id=ac.accountant_user_id
  where ac.company_id=p_company_id
  order by ac.started_at desc;
end;
$$;
revoke all on function public.get_company_accountant_history(uuid) from public,anon;
grant execute on function public.get_company_accountant_history(uuid) to authenticated;
commit;
