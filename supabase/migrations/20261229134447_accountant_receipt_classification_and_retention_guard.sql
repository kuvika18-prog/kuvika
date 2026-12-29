-- Enforce service + amount + organisation eligibility for the 6.5% potential retention.
create or replace function private.sync_receipt_category_to_accountant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category public.receipt_categories%rowtype;
  v_accountant record;
  v_rate numeric(5,2);
  v_estimated_retention numeric(14,2);
  v_pgc_root_code text;
  v_pgc_root_name text;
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

  select * into v_category
  from public.receipt_categories c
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

  v_rate := case
    when new.categoria_pagamento = 'servico' and new.amount > 20000
      and coalesce(new.is_organizacao, false) = true then 6.5
    else 0
  end;
  v_estimated_retention := round(new.amount * v_rate / 100, 2);

  v_pgc_root_code := case
    when new.categoria_pagamento = 'produto' then '71'
    when new.categoria_pagamento = 'servico' then '72'
    else v_category.pgc_root_code
  end;
  v_pgc_root_name := case
    when new.categoria_pagamento = 'produto' then 'Vendas de Produtos'
    when new.categoria_pagamento = 'servico' then 'Prestações de Serviços'
    else v_category.name
  end;

  for v_accountant in
    select ac.accountant_user_id as user_id
    from public.accountant_clients ac
    where ac.company_id = new.company_id and ac.status = 'active'
    union
    select cm.user_id
    from public.company_members cm
    where cm.company_id = new.company_id and cm.role = 'accountant' and cm.link_status = 'ativo'
  loop
    insert into public.contabilista_lancamentos (
      company_id, contabilista_id, receipt_id, pgc_account_code, pgc_account_name,
      tax_type, retencao_fonte, retencao_taxa, retencao_valor,
      valor_bruto, valor_liquido, retencao_confirmada, observacoes
    ) values (
      new.company_id, v_accountant.user_id, new.id,
      v_pgc_root_code, v_pgc_root_name,
      case when v_rate > 0 then 'RETENCAO_II_PROVISORIA' else null end,
      false,
      case when v_rate > 0 then v_rate else null end,
      case when v_rate > 0 then v_estimated_retention else null end,
      new.amount, new.amount - v_estimated_retention, false,
      case when v_rate > 0
        then 'Estimativa provisória: Serviço, valor superior a 20.000 Kz e pagador organização. Confirmar factura, enquadramento do fornecedor, base tributável e exclusões legais; não constitui retenção confirmada.'
        else 'Classificação PGC provisória. Não elegível para indicação de retenção de 6,5% segundo os critérios cumulativos configurados.'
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
after insert or update of category_id, amount, status, categoria_pagamento, is_organizacao
on public.receipts for each row
execute function private.sync_receipt_category_to_accountant();

create or replace function public.kuvika_accountant_update_receipt_classification(
  p_company_id uuid,
  p_receipt_id uuid,
  p_categoria_pagamento text,
  p_is_organizacao boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sessão não autenticada.' using errcode = '42501';
  end if;
  if p_categoria_pagamento is not null
    and p_categoria_pagamento not in ('produto', 'servico', 'outro') then
    raise exception 'Natureza de pagamento inválida.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.accountant_clients ac
    where ac.company_id = p_company_id and ac.accountant_user_id = auth.uid() and ac.status = 'active'
    union all
    select 1 from public.company_members cm
    where cm.company_id = p_company_id and cm.user_id = auth.uid()
      and cm.role = 'accountant' and cm.link_status = 'ativo'
  ) then
    raise exception 'O contabilista não tem autorização activa para esta empresa.' using errcode = '42501';
  end if;

  update public.receipts
  set categoria_pagamento = p_categoria_pagamento,
      is_organizacao = coalesce(p_is_organizacao, false),
      aguardando_classificacao = false,
      updated_at = now()
  where id = p_receipt_id and company_id = p_company_id;
  if not found then
    raise exception 'Comprovativo não encontrado para esta empresa.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.kuvika_accountant_update_receipt_classification(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.kuvika_accountant_update_receipt_classification(uuid, uuid, text, boolean) to authenticated;
