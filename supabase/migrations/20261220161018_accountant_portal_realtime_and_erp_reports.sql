
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='company_members') then
    alter publication supabase_realtime add table public.company_members;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='accountant_clients') then
    alter publication supabase_realtime add table public.accountant_clients;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='bank_transactions') then
    alter publication supabase_realtime add table public.bank_transactions;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='subscriptions') then
    alter publication supabase_realtime add table public.subscriptions;
  end if;
end $$;

update public.planos
set features = features || '{"pdf_reports":true}'::jsonb
where code in ('accountant_pro','accountant_enterprise')
  and audience='contabilista';
