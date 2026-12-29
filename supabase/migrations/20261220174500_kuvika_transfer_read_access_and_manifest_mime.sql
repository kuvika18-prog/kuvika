begin;

-- A replacement accountant can read prior company closings, but cannot mutate them.
drop policy if exists monthly_closings_participant_read on public.monthly_closings;
create policy monthly_closings_participant_read
on public.monthly_closings for select to authenticated
using (
  accountant_user_id = (select auth.uid())
  or exists (select 1 from public.companies c where c.id = company_id and c.owner_user_id = (select auth.uid()))
  or private.has_company_role(company_id, array['owner','manager'])
  or (select private.kuvika_is_super_admin())
  or exists (
    select 1 from public.accountant_clients ac
    where ac.company_id = monthly_closings.company_id
      and ac.accountant_user_id = (select auth.uid())
      and ac.status = 'active'
  )
);

-- Current accountants can download all company documents; former accountants
-- remain limited to archived objects from closings they personally signed.
drop policy if exists kuvika_receipts_accountant_active_read on storage.objects;
create policy kuvika_receipts_accountant_active_read
on storage.objects for select to authenticated
using (
  bucket_id = 'kuvika-receipts'
  and exists (
    select 1 from public.receipts r
    join public.accountant_clients ac on ac.company_id = r.company_id
    where r.file_path = storage.objects.name
      and ac.accountant_user_id = (select auth.uid())
      and ac.status = 'active'
  )
);

-- Include MIME metadata in immutable manifests for correct ZIP extensions.
create or replace function public.close_accounting_month(p_company_id uuid, p_period_start date)
returns public.monthly_closings
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_actor uuid := auth.uid();
  v_link public.accountant_clients%rowtype;
  v_close public.monthly_closings%rowtype;
  v_end date;
  v_count integer;
  v_total numeric(18,2);
  v_reconciled numeric(18,2);
  v_pending integer;
  v_manifest jsonb;
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode = '28000'; end if;
  if p_period_start is null or p_period_start <> date_trunc('month', p_period_start)::date then
    raise exception 'O período deve ser o primeiro dia do mês.' using errcode = '22023';
  end if;
  v_end := (p_period_start + interval '1 month')::date;
  select * into v_link from public.accountant_clients
  where company_id = p_company_id and accountant_user_id = v_actor and status = 'active'
  for share;
  if not found then raise exception 'Só o contabilista actualmente vinculado pode fechar este mês.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext(p_company_id::text), hashtext(p_period_start::text));
  if exists (select 1 from public.monthly_closings where company_id = p_company_id and period_start = p_period_start) then
    raise exception 'Este mês já foi fechado. O arquivo é imutável.' using errcode = '23505';
  end if;
  select
    count(*)::integer,
    coalesce(sum(r.amount),0)::numeric(18,2),
    coalesce(sum(r.amount) filter (where r.reconciliation_status = 'conciliado'),0)::numeric(18,2),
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
  where r.company_id = p_company_id and r.status = 'confirmado' and r.verified_at is not null
    and not r.is_archived
    and (
      (not r.is_extemporaneous and coalesce(r.transaction_at,r.received_at) >= p_period_start and coalesce(r.transaction_at,r.received_at) < v_end)
      or (r.is_extemporaneous and r.verified_at >= p_period_start and r.verified_at < v_end)
    );
  if v_count = 0 then raise exception 'Não existem comprovativos confirmados elegíveis para este fecho.' using errcode = 'P0002'; end if;
  insert into public.monthly_closings(company_id,accountant_user_id,accountant_client_id,period_start,period_end,total_documents,total_amount,total_reconciled,pending_fiscal_count,manifest)
  values(p_company_id,v_actor,v_link.id,p_period_start,v_end,v_count,v_total,v_reconciled,v_pending,v_manifest)
  returning * into v_close;
  update public.receipts r set is_archived = true, closing_id = v_close.id
  where r.company_id = p_company_id and r.status = 'confirmado' and r.verified_at is not null
    and not r.is_archived
    and (
      (not r.is_extemporaneous and coalesce(r.transaction_at,r.received_at) >= p_period_start and coalesce(r.transaction_at,r.received_at) < v_end)
      or (r.is_extemporaneous and r.verified_at >= p_period_start and r.verified_at < v_end)
    );
  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(v_actor,'accounting_month_closed','monthly_closing',v_close.id,
    jsonb_build_object('company_id',p_company_id,'period_start',p_period_start,'documents',v_count,'total_amount',v_total));
  return v_close;
end;
$$;

revoke all on function public.close_accounting_month(uuid,date) from public, anon;
grant execute on function public.close_accounting_month(uuid,date) to authenticated;

commit;
