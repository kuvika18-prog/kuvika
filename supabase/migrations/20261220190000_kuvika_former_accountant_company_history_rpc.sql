begin;

create or replace function private.kuvika_get_accountant_companies()
returns table(company_id uuid,trade_name text,nif text,sector text,province text,can_operate boolean)
language plpgsql
security definer
set search_path = pg_catalog,public,private
as $$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode='28000'; end if;
  if not exists(select 1 from public.profiles p where p.id=v_actor and p.role='contabilista' and p.is_active=true) then
    raise exception 'Esta função está disponível apenas para contabilistas activos.' using errcode='42501';
  end if;
  return query
  select c.id,c.trade_name,c.nif,c.sector,c.province,bool_or(a.can_operate)
  from (
    select ac.company_id,true as can_operate
    from public.accountant_clients ac
    where ac.accountant_user_id=v_actor and ac.status='active'
    union all
    select cm.company_id,true as can_operate
    from public.company_members cm
    where cm.user_id=v_actor and cm.role='accountant' and cm.link_status='ativo'
    union all
    select mc.company_id,false as can_operate
    from public.monthly_closings mc
    where mc.accountant_user_id=v_actor
  ) a
  join public.companies c on c.id=a.company_id
  group by c.id,c.trade_name,c.nif,c.sector,c.province
  order by c.trade_name;
end;
$$;

create or replace function public.get_accountant_companies()
returns table(company_id uuid,trade_name text,nif text,sector text,province text,can_operate boolean)
language sql
security invoker
set search_path = pg_catalog,public,private
as $$ select * from private.kuvika_get_accountant_companies() $$;

revoke all on function private.kuvika_get_accountant_companies() from public,anon;
grant execute on function private.kuvika_get_accountant_companies() to authenticated;
revoke all on function public.get_accountant_companies() from public,anon;
grant execute on function public.get_accountant_companies() to authenticated;

commit;
