-- Publish only the agreed commercial tiers while keeping internal trial plans active
-- for signup and existing entitlements. No subscription or historical row is deleted.

alter table public.planos
  add column if not exists is_public boolean not null default true;

-- Internal trial/legacy tiers remain active where signup or existing subscriptions
-- depend on them, but are not exposed as commercial plan cards.
update public.planos
set is_public = false,
    updated_at = now()
where code in (
  'accountant_free',
  'accountant_solo',
  'empresa_free_trial',
  'empresa_arranque',
  'empresa_enterprise'
);

-- Exactly two paid accountant tiers: 35,000 Kz / 20 companies and
-- 75,000 Kz / 35 companies. Checkout URLs remain empty until the owner supplies them.
update public.planos
set nome = 'Gabinete Pro',
    preco_mensal = 35000,
    max_managed_companies = 20,
    is_active = true,
    is_public = true,
    updated_at = now()
where audience = 'contabilista'
  and code = 'accountant_pro';

update public.planos
set nome = 'Gabinete Enterprise',
    preco_mensal = 75000,
    max_managed_companies = 35,
    is_active = true,
    is_public = true,
    updated_at = now()
where audience = 'contabilista'
  and code = 'accountant_enterprise';

-- Public anonymous catalog: only active rows explicitly marked public.
drop policy if exists planos_public_active_read on public.planos;
create policy planos_public_active_read
on public.planos
for select
to anon
using (is_active = true and is_public = true);

-- Authenticated users see the same public catalog; super administrators retain
-- visibility of active internal tiers for support and entitlement investigations.
drop policy if exists planos_select_active_admin on public.planos;
create policy planos_select_active_admin
on public.planos
for select
to authenticated
using ((is_active = true and is_public = true) or private.is_super_admin());
