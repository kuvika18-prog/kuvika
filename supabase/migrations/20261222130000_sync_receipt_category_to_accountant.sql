-- Keep the accountant ledger in sync with the category selected on each receipt.
create or replace function private.sync_receipt_category_to_accountant()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_category public.receipt_categories%rowtype;
  v_accountant record;
  v_rate numeric(5,2);
  v_estimated_retention numeric(14,2);
begin
  if new.category_id is null or new.status not in ('confirmado','aprovado') or new.amount is null then
    update public.contabilista_lancamentos
    set pgc_account_code = null, pgc_account_name = null, tax_type = null,
        retencao_fonte = false, retencao_taxa = null, retencao_valor = null,
        valor_bruto = null, valor_liquido = null, retencao_confirmada = false,
        observacoes = 'Categoria removida ou comprovativo deixou de estar validado; classificação provisória limpa.',
        updated_at = now()
    where receipt_id = new.id and company_id = new.company_id;
    return new;
  end if;

  select * into v_category from public.receipt_categories c
  where c.id = new.category_id and c.company_id = new.company_id and c.is_active = true;

  if not found then
    update public.contabilista_lancamentos
    set pgc_account_code = null, pgc_account_name = null, tax_type = null,
        retencao_fonte = false, retencao_taxa = null, retencao_valor = null,
        valor_bruto = null, valor_liquido = null, retencao_confirmada = false,
        observacoes = 'Categoria inactiva; classificação provisória limpa.', updated_at = now()
    where receipt_id = new.id and company_id = new.company_id;
    return new;
  end if;

  v_rate := case when v_category.retention_enabled then v_category.retention_rate else 0 end;
  v_estimated_retention := round(new.amount * v_rate / 100, 2);

  for v_accountant in
    select ac.accountant_user_id as user_id from public.accountant_clients ac
    where ac.company_id = new.company_id and ac.status = 'active'
    union
    select cm.user_id from public.company_members cm
    where cm.company_id = new.company_id and cm.role = 'accountant' and cm.link_status = 'ativo'
  loop
    insert into public.contabilista_lancamentos (
      company_id, contabilista_id, receipt_id, pgc_account_code, pgc_account_name,
      tax_type, retencao_fonte, retencao_taxa, retencao_valor,
      valor_bruto, valor_liquido, retencao_confirmada, observacoes
    ) values (
      new.company_id, v_accountant.user_id, new.id,
      v_category.pgc_root_code, v_category.name,
      case when v_category.retention_enabled then 'RETENCAO_II_PROVISORIA' else null end,
      false,
      case when v_category.retention_enabled then v_rate else null end,
      case when v_category.retention_enabled then v_estimated_retention else null end,
      new.amount, new.amount - v_estimated_retention, false,
      case when v_category.retention_enabled
        then 'Estimativa provisória gerada pela categoria do comprovativo; não constitui retenção confirmada. Validar factura, natureza do serviço, NIF, regime e excepções legais.'
        else 'Classificação PGC herdada da categoria seleccionada pela empresa.'
      end
    )
    on conflict (contabilista_id, receipt_id) do update set
      company_id = excluded.company_id,
      pgc_account_code = excluded.pgc_account_code,
      pgc_account_name = excluded.pgc_account_name,
      tax_type = excluded.tax_type,
      retencao_fonte = false,
      retencao_taxa = excluded.retencao_taxa,
      retencao_valor = excluded.retencao_valor,
      valor_bruto = excluded.valor_bruto,
      valor_liquido = excluded.valor_liquido,
      retencao_confirmada = false,
      observacoes = excluded.observacoes,
      updated_at = now();
  end loop;
  return new;
end;
$$;

revoke all on function private.sync_receipt_category_to_accountant() from public, anon, authenticated;
drop trigger if exists trg_sync_receipt_category_to_accountant on public.receipts;
create trigger trg_sync_receipt_category_to_accountant
after insert or update of category_id, amount, status on public.receipts
for each row execute function private.sync_receipt_category_to_accountant();
