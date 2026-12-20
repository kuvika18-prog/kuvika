begin;

grant usage on schema private to authenticated;

create or replace function private.kuvika_link_accountant_by_code(p_company_id uuid,p_accountant_code text,p_reason text default null)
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
    set status='revoked',ended_at=now(),revoked_reason=coalesce(v_reason,'Substituição de contabilista'),updated_at=now()
    where id=v_old.id;
    update public.company_members set link_status='revogado'
    where company_id=p_company_id and user_id=v_old.accountant_user_id and role='accountant' and link_status='ativo';
  end if;
  insert into public.accountant_clients(accountant_user_id,company_id,status,linked_by,started_at,ended_at,created_at,updated_at)
  values(v_accountant,p_company_id,'active',v_actor,now(),null,now(),now()) returning * into v_new;
  insert into public.company_members(company_id,user_id,role,invited_by,link_status,linked_at,referral_code_used,created_at)
  values(p_company_id,v_accountant,'accountant',v_actor,'ativo',now(),btrim(p_accountant_code),now())
  on conflict(company_id,user_id) do update
    set role='accountant',invited_by=excluded.invited_by,link_status='ativo',linked_at=now(),referral_code_used=excluded.referral_code_used
    where public.company_members.role='accountant';
  if v_old.id is not null then
    insert into public.accountant_client_transfers(company_id,previous_accountant_client_id,new_accountant_client_id,changed_by,reason)
    values(p_company_id,v_old.id,v_new.id,v_actor,v_reason);
  end if;
  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(v_actor,'accountant_linked','accountant_client',v_new.id,
    jsonb_build_object('company_id',p_company_id,'accountant_user_id',v_accountant,'previous_accountant_client_id',v_old.id,'reason',v_reason));
  return v_new;
end;
$$;

create or replace function private.kuvika_revoke_accountant_link(p_company_id uuid,p_reason text default null)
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
  where company_id=p_company_id and status='active' returning * into v_link;
  if not found then raise exception 'Não existe contabilista activo nesta empresa.' using errcode='P0002'; end if;
  update public.company_members set link_status='revogado'
  where company_id=p_company_id and user_id=v_link.accountant_user_id and role='accountant' and link_status='ativo';
  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(v_actor,'accountant_link_revoked','accountant_client',v_link.id,
    jsonb_build_object('company_id',p_company_id,'accountant_user_id',v_link.accountant_user_id,'reason',v_reason));
  return v_link;
end;
$$;

create or replace function private.kuvika_get_company_accountant_history(p_company_id uuid)
returns table(link_id uuid,accountant_user_id uuid,accountant_name text,status text,started_at timestamptz,ended_at timestamptz,revoked_reason text,linked_by uuid)
language plpgsql
security definer
set search_path = pg_catalog,public,private
as $$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode='28000'; end if;
  if not exists(select 1 from public.companies c where c.id=p_company_id and c.owner_user_id=v_actor)
     and not private.has_company_role(p_company_id,array['owner','manager']) then
    raise exception 'Sem autorização para consultar o histórico desta empresa.' using errcode='42501';
  end if;
  return query
  select ac.id,ac.accountant_user_id,coalesce(nullif(p.professional_name,''),p.full_name,'Contabilista'),
         ac.status,ac.started_at,ac.ended_at,ac.revoked_reason,ac.linked_by
  from public.accountant_clients ac join public.profiles p on p.id=ac.accountant_user_id
  where ac.company_id=p_company_id order by ac.started_at desc;
end;
$$;

create or replace function private.kuvika_close_accounting_month(p_company_id uuid,p_period_start date)
returns public.monthly_closings
language plpgsql
security definer
set search_path = pg_catalog,public,private
as $$
declare
  v_actor uuid:=auth.uid();
  v_link public.accountant_clients%rowtype;
  v_close public.monthly_closings%rowtype;
  v_end date;
  v_start_ts timestamptz;
  v_end_ts timestamptz;
  v_count integer;
  v_total numeric(18,2);
  v_reconciled numeric(18,2);
  v_pending integer;
  v_manifest jsonb;
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode='28000'; end if;
  if p_period_start is null or p_period_start<>date_trunc('month',p_period_start)::date then
    raise exception 'O período deve ser o primeiro dia do mês.' using errcode='22023';
  end if;
  v_end:=(p_period_start+interval '1 month')::date;
  v_start_ts:=p_period_start::timestamp at time zone 'Africa/Luanda';
  v_end_ts:=v_end::timestamp at time zone 'Africa/Luanda';
  select * into v_link from public.accountant_clients
  where company_id=p_company_id and accountant_user_id=v_actor and status='active' for share;
  if not found then raise exception 'Só o contabilista actualmente vinculado pode fechar este mês.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtext(p_company_id::text),hashtext(p_period_start::text));
  if exists(select 1 from public.monthly_closings where company_id=p_company_id and period_start=p_period_start) then
    raise exception 'Este mês já foi fechado. O arquivo é imutável.' using errcode='23505';
  end if;
  select
    count(*)::integer,
    coalesce(sum(r.amount),0)::numeric(18,2),
    coalesce(sum(r.amount) filter(where r.reconciliation_status='conciliado'),0)::numeric(18,2),
    count(*) filter (
      where nullif(coalesce(r.fiscal_nif,r.metadata_analysis->>'nif',r.certificado_auditoria #>> '{extracted,nif}'),'') is null
         or nullif(coalesce(r.fiscal_invoice_number,r.metadata_analysis->>'invoice_number',r.certificado_auditoria #>> '{extracted,invoice_number}'),'') is null
    )::integer,
    coalesce(jsonb_agg(jsonb_build_object(
      'receipt_id',r.id,'transaction_at',coalesce(r.transaction_at,r.received_at),
      'customer_name',r.customer_name,'amount',r.amount,'currency_code',r.currency_code,
      'bank_code',r.bank_code,'reference',r.reference,
      'fiscal_nif',coalesce(r.fiscal_nif,r.metadata_analysis->>'nif',r.certificado_auditoria #>> '{extracted,nif}'),
      'invoice_number',coalesce(r.fiscal_invoice_number,r.metadata_analysis->>'invoice_number',r.certificado_auditoria #>> '{extracted,invoice_number}'),
      'reconciliation_status',r.reconciliation_status,'file_path',r.file_path,
      'file_name',r.file_name,'mime_type',r.mime_type,'file_sha256',r.file_sha256,
      'is_extemporaneous',r.is_extemporaneous
    ) order by coalesce(r.transaction_at,r.received_at),r.id),'[]'::jsonb)
  into v_count,v_total,v_reconciled,v_pending,v_manifest
  from public.receipts r
  where r.company_id=p_company_id and r.status='confirmado' and r.verified_at is not null and not r.is_archived
    and (
      (not r.is_extemporaneous and coalesce(r.transaction_at,r.received_at)>=v_start_ts and coalesce(r.transaction_at,r.received_at)<v_end_ts)
      or (r.is_extemporaneous and r.verified_at>=v_start_ts and r.verified_at<v_end_ts)
    );
  if v_count=0 then raise exception 'Não existem comprovativos confirmados elegíveis para este fecho.' using errcode='P0002'; end if;
  insert into public.monthly_closings(company_id,accountant_user_id,accountant_client_id,period_start,period_end,total_documents,total_amount,total_reconciled,pending_fiscal_count,manifest)
  values(p_company_id,v_actor,v_link.id,p_period_start,v_end,v_count,v_total,v_reconciled,v_pending,v_manifest)
  returning * into v_close;
  update public.receipts r set is_archived=true,closing_id=v_close.id
  where r.company_id=p_company_id and r.status='confirmado' and r.verified_at is not null and not r.is_archived
    and (
      (not r.is_extemporaneous and coalesce(r.transaction_at,r.received_at)>=v_start_ts and coalesce(r.transaction_at,r.received_at)<v_end_ts)
      or (r.is_extemporaneous and r.verified_at>=v_start_ts and r.verified_at<v_end_ts)
    );
  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(v_actor,'accounting_month_closed','monthly_closing',v_close.id,
    jsonb_build_object('company_id',p_company_id,'period_start',p_period_start,'documents',v_count,'total_amount',v_total));
  return v_close;
end;
$$;

-- Public PostgREST endpoints are invoker wrappers; privileged logic stays private.
create or replace function public.link_accountant_by_code(p_company_id uuid,p_accountant_code text,p_reason text default null)
returns public.accountant_clients language sql security invoker
set search_path = pg_catalog,public,private
as $$ select private.kuvika_link_accountant_by_code(p_company_id,p_accountant_code,p_reason) $$;

create or replace function public.revoke_accountant_link(p_company_id uuid,p_reason text default null)
returns public.accountant_clients language sql security invoker
set search_path = pg_catalog,public,private
as $$ select private.kuvika_revoke_accountant_link(p_company_id,p_reason) $$;

create or replace function public.get_company_accountant_history(p_company_id uuid)
returns table(link_id uuid,accountant_user_id uuid,accountant_name text,status text,started_at timestamptz,ended_at timestamptz,revoked_reason text,linked_by uuid)
language sql security invoker
set search_path = pg_catalog,public,private
as $$ select * from private.kuvika_get_company_accountant_history(p_company_id) $$;

create or replace function public.close_accounting_month(p_company_id uuid,p_period_start date)
returns public.monthly_closings language sql security invoker
set search_path = pg_catalog,public,private
as $$ select private.kuvika_close_accounting_month(p_company_id,p_period_start) $$;

revoke all on function private.kuvika_link_accountant_by_code(uuid,text,text) from public,anon;
revoke all on function private.kuvika_revoke_accountant_link(uuid,text) from public,anon;
revoke all on function private.kuvika_get_company_accountant_history(uuid) from public,anon;
revoke all on function private.kuvika_close_accounting_month(uuid,date) from public,anon;
grant execute on function private.kuvika_link_accountant_by_code(uuid,text,text) to authenticated;
grant execute on function private.kuvika_revoke_accountant_link(uuid,text) to authenticated;
grant execute on function private.kuvika_get_company_accountant_history(uuid) to authenticated;
grant execute on function private.kuvika_close_accounting_month(uuid,date) to authenticated;

revoke all on function public.link_accountant_by_code(uuid,text,text) from public,anon;
revoke all on function public.revoke_accountant_link(uuid,text) from public,anon;
revoke all on function public.get_company_accountant_history(uuid) from public,anon;
revoke all on function public.close_accounting_month(uuid,date) from public,anon;
grant execute on function public.link_accountant_by_code(uuid,text,text) to authenticated;
grant execute on function public.revoke_accountant_link(uuid,text) to authenticated;
grant execute on function public.get_company_accountant_history(uuid) to authenticated;
grant execute on function public.close_accounting_month(uuid,date) to authenticated;

commit;
