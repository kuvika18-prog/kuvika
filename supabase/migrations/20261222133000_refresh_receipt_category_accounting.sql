-- Recalculate accountant ledger entries when a company edits a category.
create or replace function private.refresh_receipt_category_accounting()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.receipts
  set category_id = new.id, updated_at = now()
  where company_id = new.company_id and category_id = new.id;
  return new;
end;
$$;
revoke all on function private.refresh_receipt_category_accounting() from public, anon, authenticated;
drop trigger if exists trg_refresh_receipt_category_accounting on public.receipt_categories;
create trigger trg_refresh_receipt_category_accounting
after update of name, pgc_root_code, pgc_root_name, retention_enabled, retention_rate, is_active
on public.receipt_categories
for each row
when (
  old.name is distinct from new.name
  or old.pgc_root_code is distinct from new.pgc_root_code
  or old.pgc_root_name is distinct from new.pgc_root_name
  or old.retention_enabled is distinct from new.retention_enabled
  or old.retention_rate is distinct from new.retention_rate
  or old.is_active is distinct from new.is_active
)
execute function private.refresh_receipt_category_accounting();
