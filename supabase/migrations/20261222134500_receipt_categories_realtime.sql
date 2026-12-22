-- Publish category changes so company/accountant dashboards recalculate in real time.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='receipt_categories'
  ) then
    alter publication supabase_realtime add table public.receipt_categories;
  end if;
end $$;
