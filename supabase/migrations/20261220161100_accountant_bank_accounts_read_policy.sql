drop policy if exists bank_accounts_select_accountant on public.bank_accounts;
create policy bank_accounts_select_accountant on public.bank_accounts
for select to authenticated
using (private.has_company_role(company_id, array['accountant']));