begin;

create or replace function public.link_accountant_by_code(p_company_id uuid,p_accountant_code text,p_reason text default null)
returns public.accountant_clients
language plpgsql
security definer
set search_path = pg_catalog,public,private
as $$
declare
  v_actor uuid:=auth.uid();
  v_accountant uuid;
  v_old public.accountant_clients%rowtype;
  v_new public.accountant_clients%rowtype;
  v_reason text:=nullif(btrim(p_reason),'');
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode='28000'; end if;
  if not exists(select 1 from public.companies c where c.id=p_company_id and c.owner_user_id=v_actor)
     and not private.has_company_role(p_company_id,array['owner','manager']) then
    raise exception 'Sem autorização para gerir o contabilista desta empresa.' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_company_id::text),871203);

  select p.id into v_accountant from public.profiles p
  where p.role='contabilista' and lower(btrim(p.referral_code))=lower(btrim(p_accountant_code))
    and p.is_active=true limit 1;
  if v_accountant is null then raise exception 'Código de contabilista inválido ou conta inactiva.' using errcode='22023'; end if;

  select * into v_old from public.accountant_clients
  where company_id=p_company_id and status='active' for update;

  if found and v_old.accountant_user_id=v_accountant then return v_old; end if;

  if found then
    update public.accountant_clients
    set status='revoked',ended_at=now(),
        revoked_reason=coalesce(v_reason,'Substituição de contabilista'),updated_at=now()
    where id=v_old.id;

    -- Revoke the legacy membership too; otherwise older company-member RLS
    -- policies could continue granting the former accountant operational access.
    update public.company_members
    set link_status='revogado'
    where company_id=p_company_id and user_id=v_old.accountant_user_id
      and role='accountant' and link_status='ativo';
  end if;

  insert into public.accountant_clients(accountant_user_id,company_id,status,linked_by,started_at,ended_at,created_at,updated_at)
  values(v_accountant,p_company_id,'active',v_actor,now(),null,now(),now())
  returning * into v_new;

  -- Keep the legacy membership mirror synchronized until all legacy RLS and
  -- backend consumers have been migrated to accountant_clients.
  insert into public.company_members(company_id,user_id,role,invited_by,link_status,linked_at,referral_code_used,created_at)
  values(p_company_id,v_accountant,'accountant',v_actor,'ativo',now(),btrim(p_accountant_code),now())
  on conflict(company_id,user_id) do update
    set role='accountant',invited_by=excluded.invited_by,link_status='ativo',
        linked_at=now(),referral_code_used=excluded.referral_code_used
    where public.company_members.role='accountant';

  if v_old.id is not null then
    insert into public.accountant_client_transfers(company_id,previous_accountant_client_id,new_accountant_client_id,changed_by,reason)
    values(p_company_id,v_old.id,v_new.id,v_actor,v_reason);
  end if;

  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(v_actor,'accountant_linked','accountant_client',v_new.id,
    jsonb_build_object('company_id',p_company_id,'accountant_user_id',v_accountant,
      'previous_accountant_client_id',v_old.id,'reason',v_reason));
  return v_new;
end;
$$;

create or replace function public.revoke_accountant_link(p_company_id uuid,p_reason text default null)
returns public.accountant_clients
language plpgsql
security definer
set search_path = pg_catalog,public,private
as $$
declare
  v_actor uuid:=auth.uid();
  v_link public.accountant_clients%rowtype;
  v_reason text:=coalesce(nullif(btrim(p_reason),''),'Acesso revogado pela empresa');
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode='28000'; end if;
  if not exists(select 1 from public.companies c where c.id=p_company_id and c.owner_user_id=v_actor)
     and not private.has_company_role(p_company_id,array['owner','manager']) then
    raise exception 'Sem autorização para revogar o contabilista.' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_company_id::text),871203);
  update public.accountant_clients
  set status='revoked',ended_at=now(),revoked_reason=v_reason,updated_at=now()
  where company_id=p_company_id and status='active'
  returning * into v_link;
  if not found then raise exception 'Não existe contabilista activo nesta empresa.' using errcode='P0002'; end if;

  update public.company_members
  set link_status='revogado'
  where company_id=p_company_id and user_id=v_link.accountant_user_id
    and role='accountant' and link_status='ativo';

  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(v_actor,'accountant_link_revoked','accountant_client',v_link.id,
    jsonb_build_object('company_id',p_company_id,'accountant_user_id',v_link.accountant_user_id,'reason',v_reason));
  return v_link;
end;
$$;

revoke all on function public.link_accountant_by_code(uuid,text,text) from public,anon;
revoke all on function public.revoke_accountant_link(uuid,text) from public,anon;
grant execute on function public.link_accountant_by_code(uuid,text,text) to authenticated;
grant execute on function public.revoke_accountant_link(uuid,text) to authenticated;

commit;
