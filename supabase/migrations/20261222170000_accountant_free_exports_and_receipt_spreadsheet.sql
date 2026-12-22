-- Accountant free-tier exports and secure receipt categorization.
-- Additive only: existing subscriptions, links and receipt evidence are preserved.

-- Export formats are included for every accountant plan. Access to the company
-- remains independently enforced by the authorization RPC and existing RLS.
update public.planos
set features = coalesce(features, '{}'::jsonb) || jsonb_build_object(
  'csv_export', true,
  'excel_reports', true,
  'pdf_reports', true,
  'fiscal_zip', true,
  'primavera_export', true,
  'sage_export', true,
  'advanced_excel_export', true,
  'erp_export', true
),
updated_at = now()
where audience = 'contabilista';

-- Server-side authorization for each accountant export. The selected company
-- is accepted only when the authenticated accountant has an active association.
create or replace function public.kuvika_authorize_accountant_export(
  p_company_id uuid,
  p_month date
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Autenticação obrigatória.' using errcode = '28000';
  end if;

  if p_company_id is null or p_month is null then
    raise exception 'Empresa e período são obrigatórios.' using errcode = '22004';
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.id = v_actor
      and p.role = 'contabilista'
      and p.is_active = true
  ) then
    raise exception 'Apenas contabilistas activos podem exportar.' using errcode = '42501';
  end if;

  if not (
    exists (
      select 1
      from public.accountant_clients ac
      where ac.accountant_user_id = v_actor
        and ac.company_id = p_company_id
        and ac.status = 'active'
    )
    or exists (
      select 1
      from public.company_members cm
      where cm.user_id = v_actor
        and cm.company_id = p_company_id
        and cm.role = 'accountant'
        and cm.link_status = 'ativo'
    )
  ) then
    raise exception 'O contabilista não tem acesso activo à empresa seleccionada.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'authorized', true,
    'company_id', p_company_id,
    'period_start', p_month
  );
end
$function$;

revoke all on function public.kuvika_authorize_accountant_export(uuid, date) from public, anon;
grant execute on function public.kuvika_authorize_accountant_export(uuid, date) to authenticated;

-- The privileged helper changes only the accounting category. It never changes
-- amount, identity, file, status, verification or forensic evidence fields.
create or replace function private.kuvika_update_accountant_receipt_category(
  p_company_id uuid,
  p_receipt_id uuid,
  p_category_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Autenticação obrigatória.' using errcode = '28000';
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.id = v_actor
      and p.role = 'contabilista'
      and p.is_active = true
  ) then
    raise exception 'Apenas contabilistas activos podem editar a planilha.' using errcode = '42501';
  end if;

  if not (
    exists (
      select 1
      from public.accountant_clients ac
      where ac.accountant_user_id = v_actor
        and ac.company_id = p_company_id
        and ac.status = 'active'
    )
    or exists (
      select 1
      from public.company_members cm
      where cm.user_id = v_actor
        and cm.company_id = p_company_id
        and cm.role = 'accountant'
        and cm.link_status = 'ativo'
    )
  ) then
    raise exception 'O contabilista não tem acesso activo à empresa seleccionada.' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.receipts r
    where r.id = p_receipt_id
      and r.company_id = p_company_id
      and r.status in ('approved', 'aprovado', 'confirmado')
      and coalesce(r.is_archived, false) = false
      and r.closing_id is null
  ) then
    raise exception 'O comprovativo não pertence à empresa seleccionada ou já está arquivado.' using errcode = '42501';
  end if;

  if p_category_id is not null and not exists (
    select 1
    from public.receipt_categories c
    where c.id = p_category_id
      and c.company_id = p_company_id
      and c.is_active = true
  ) then
    raise exception 'A categoria não pertence à empresa seleccionada ou está inactiva.' using errcode = '23514';
  end if;

  update public.receipts
  set category_id = p_category_id,
      updated_at = now()
  where id = p_receipt_id
    and company_id = p_company_id
    and status in ('approved', 'aprovado', 'confirmado')
    and coalesce(is_archived, false) = false
    and closing_id is null;

  if not found then
    raise exception 'O comprovativo deixou de estar disponível para edição.' using errcode = '42501';
  end if;
end
$function$;

revoke all on function private.kuvika_update_accountant_receipt_category(uuid, uuid, uuid) from public, anon;
grant execute on function private.kuvika_update_accountant_receipt_category(uuid, uuid, uuid) to authenticated;

-- Public RPC is an invoker wrapper; the private helper owns the narrow privileged operation.
create or replace function public.kuvika_accountant_update_receipt_category(
  p_company_id uuid,
  p_receipt_id uuid,
  p_category_id uuid
)
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.kuvika_update_accountant_receipt_category(
    p_company_id,
    p_receipt_id,
    p_category_id
  );
$function$;

revoke all on function public.kuvika_accountant_update_receipt_category(uuid, uuid, uuid) from public, anon;
grant execute on function public.kuvika_accountant_update_receipt_category(uuid, uuid, uuid) to authenticated;
