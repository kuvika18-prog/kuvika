-- Receipt classification and interbank compensation metadata (additive V1).
create table if not exists public.receipt_categories (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 100),
  pgc_root_code text not null,
  pgc_root_name text not null,
  retention_enabled boolean not null default false,
  retention_rate numeric(5,2) not null default 0 check (retention_rate >= 0 and retention_rate <= 100),
  is_system boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, company_id)
);
create unique index if not exists receipt_categories_company_name_uidx
  on public.receipt_categories (company_id, lower(name));
create index if not exists receipt_categories_company_active_idx
  on public.receipt_categories (company_id, is_active, sort_order);

alter table public.receipts
  add column if not exists category_id uuid,
  add column if not exists source_bank_code text,
  add column if not exists destination_bank_code text,
  add column if not exists compensation_status text not null default 'unknown',
  add column if not exists estimated_settlement_from timestamptz,
  add column if not exists estimated_settlement_until timestamptz;

alter table public.receipts drop constraint if exists receipts_category_company_fk;
alter table public.receipts add constraint receipts_category_company_fk
  foreign key (category_id, company_id)
  references public.receipt_categories(id, company_id)
  on delete set null (category_id);

alter table public.receipts drop constraint if exists receipts_compensation_status_check;
alter table public.receipts add constraint receipts_compensation_status_check
  check (compensation_status = any (array['unknown','not_applicable','pending_compensation','settled']));
alter table public.receipts drop constraint if exists receipts_source_bank_code_check;
alter table public.receipts add constraint receipts_source_bank_code_check
  check (source_bank_code is null or source_bank_code = any (array['BAI','BFA','ATL','BIC','SOL','MCX','OUTRO']));
alter table public.receipts drop constraint if exists receipts_destination_bank_code_check;
alter table public.receipts add constraint receipts_destination_bank_code_check
  check (destination_bank_code is null or destination_bank_code = any (array['BAI','BFA','ATL','BIC','SOL','MCX','OUTRO']));

create index if not exists receipts_company_category_idx on public.receipts(company_id, category_id);
create index if not exists receipts_company_compensation_idx on public.receipts(company_id, compensation_status, received_at desc);

alter table public.receipt_categories enable row level security;
grant select, insert, update, delete on public.receipt_categories to authenticated;

drop policy if exists receipt_categories_company_read on public.receipt_categories;
create policy receipt_categories_company_read on public.receipt_categories
for select to authenticated
using (
  exists (
    select 1 from public.companies c
    where c.id = receipt_categories.company_id and c.owner_user_id = (select auth.uid())
  )
  or private.has_company_role(company_id, array['owner','manager','operator'])
  or exists (
    select 1 from public.accountant_clients ac
    where ac.company_id = receipt_categories.company_id
      and ac.accountant_user_id = (select auth.uid())
      and ac.status = 'active'
  )
  or exists (
    select 1 from public.company_members cm
    where cm.company_id = receipt_categories.company_id
      and cm.user_id = (select auth.uid())
      and cm.role = 'accountant' and cm.link_status = 'ativo'
  )
  or (select private.is_super_admin())
);

drop policy if exists receipt_categories_company_manage on public.receipt_categories;
create policy receipt_categories_company_manage on public.receipt_categories
for all to authenticated
using (
  exists (
    select 1 from public.companies c
    where c.id = receipt_categories.company_id and c.owner_user_id = (select auth.uid())
  )
  or private.has_company_role(company_id, array['owner','manager'])
  or (select private.is_super_admin())
)
with check (
  exists (
    select 1 from public.companies c
    where c.id = receipt_categories.company_id and c.owner_user_id = (select auth.uid())
  )
  or private.has_company_role(company_id, array['owner','manager'])
  or (select private.is_super_admin())
);

create or replace function private.seed_receipt_categories_for_company()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.receipt_categories
    (company_id,name,pgc_root_code,pgc_root_name,retention_enabled,retention_rate,is_system,sort_order)
  values
    (new.id,'Venda de Mercadoria / Produto','61','Vendas',false,0,true,10),
    (new.id,'Prestação de Serviço','62','Serviços',true,6.5,true,20),
    (new.id,'Adiantamento / Sinal de Cliente','21.8','Adiantamentos',false,0,true,30)
  on conflict (company_id, lower(name)) do nothing;
  return new;
end;
$;

revoke all on function private.seed_receipt_categories_for_company() from public, anon, authenticated;

drop trigger if exists trg_seed_receipt_categories on public.companies;
create trigger trg_seed_receipt_categories after insert on public.companies
for each row execute function private.seed_receipt_categories_for_company();

insert into public.receipt_categories
  (company_id,name,pgc_root_code,pgc_root_name,retention_enabled,retention_rate,is_system,sort_order)
select c.id, defaults.name, defaults.pgc_root_code, defaults.pgc_root_name,
       defaults.retention_enabled, defaults.retention_rate, true, defaults.sort_order
from public.companies c
cross join (values
  ('Venda de Mercadoria / Produto','61','Vendas',false,0::numeric,10),
  ('Prestação de Serviço','62','Serviços',true,6.5::numeric,20),
  ('Adiantamento / Sinal de Cliente','21.8','Adiantamentos',false,0::numeric,30)
) as defaults(name,pgc_root_code,pgc_root_name,retention_enabled,retention_rate,sort_order)
on conflict (company_id, lower(name)) do nothing;

comment on column public.receipts.compensation_status is
  'Estado da compensação interbancária, separado da autenticidade documental e da conciliação com extracto.';
comment on column public.receipts.estimated_settlement_from is
  'Início estimado da janela de liquidação; estimativa operacional, não confirmação bancária.';
comment on column public.receipts.estimated_settlement_until is
  'Fim estimado da janela de liquidação; estimativa operacional, não confirmação bancária.';
