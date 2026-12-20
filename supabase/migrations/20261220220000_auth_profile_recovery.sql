-- Kuvika: recuperação idempotente de perfis, empresas e subscrições.
-- Executar no SQL Editor do projeto externo zthrmxltbntzxtsfkfwj.
-- Usa companies (não existe tabela organizations neste schema).
-- Não concede aos utilizadores capacidade de criar memberships ou alterar planos/roles.

begin;

create schema if not exists private;

create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text;
  v_meta jsonb;
  v_company_id uuid;
  v_company_name text;
begin
  v_meta := coalesce(new.raw_user_meta_data, '{}'::jsonb);

  -- Super Admin só pode ser identificado por metadados geridos no servidor.
  v_role := case
    when coalesce(new.raw_app_meta_data->>'role', '') = 'super_admin' then 'super_admin'
    when v_meta->>'role' = 'contabilista' then 'contabilista'
    else 'empresa'
  end;

  insert into public.profiles
    (id, full_name, email, phone, role, professional_name, office, referral_code)
  values (
    new.id,
    coalesce(v_meta->>'full_name', ''),
    coalesce(new.email, ''),
    nullif(coalesce(v_meta->>'phone', v_meta->>'professional_phone'), ''),
    v_role,
    nullif(v_meta->>'professional_name', ''),
    nullif(v_meta->>'office', ''),
    case when v_role = 'contabilista'
      then 'CONT-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 8))
      else null end
  )
  on conflict (id) do nothing;

  if v_role = 'empresa' then
    v_company_name := coalesce(
      nullif(pg_catalog.btrim(v_meta->>'company_name'), ''),
      'Empresa por configurar'
    );

    select c.id into v_company_id
    from public.companies c
    where c.owner_user_id = new.id
    order by c.created_at
    limit 1;

    if v_company_id is null then
      insert into public.companies
        (owner_user_id, trade_name, nif, email, phone, province, municipality, address, sector)
      values (
        new.id,
        v_company_name,
        coalesce(nullif(pg_catalog.btrim(v_meta->>'nif'), ''), 'PENDENTE'),
        new.email,
        nullif(v_meta->>'phone', ''),
        coalesce(nullif(pg_catalog.btrim(v_meta->>'province'), ''), 'Por definir'),
        nullif(pg_catalog.btrim(v_meta->>'municipality'), ''),
        nullif(pg_catalog.btrim(v_meta->>'address'), ''),
        coalesce(nullif(pg_catalog.btrim(v_meta->>'sector'), ''), 'Por definir')
      )
      returning id into v_company_id;
    end if;

    insert into public.company_members(company_id, user_id, role)
    values (v_company_id, new.id, 'owner')
    on conflict (company_id, user_id) do nothing;

    insert into public.company_settings(company_id)
    values (v_company_id)
    on conflict (company_id) do nothing;

    insert into public.whatsapp_connections(company_id)
    values (v_company_id)
    on conflict (company_id) do nothing;
  end if;

  return new;
end;
$function$;

revoke all on function private.handle_new_auth_user() from public, anon, authenticated;

-- Um único trigger canónico para novas contas. Mantém os triggers de bootstrap
-- administrativo já existentes (por exemplo, promoção do Super Admin inicial).
drop trigger if exists on_auth_user_created_kuvika on auth.users;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.handle_new_auth_user();

-- Backfill 1: perfis ausentes. Super Admin apenas a partir de app_metadata,
-- nunca a partir de user_metadata que o próprio utilizador pode alterar.
insert into public.profiles
  (id, full_name, email, phone, role, professional_name, office, referral_code)
select
  u.id,
  coalesce(u.raw_user_meta_data->>'full_name', ''),
  coalesce(u.email, ''),
  nullif(coalesce(u.raw_user_meta_data->>'phone', u.raw_user_meta_data->>'professional_phone'), ''),
  case
    when coalesce(u.raw_app_meta_data->>'role', '') = 'super_admin' then 'super_admin'
    when u.raw_user_meta_data->>'role' = 'contabilista' then 'contabilista'
    else 'empresa'
  end,
  nullif(u.raw_user_meta_data->>'professional_name', ''),
  nullif(u.raw_user_meta_data->>'office', ''),
  case when u.raw_user_meta_data->>'role' = 'contabilista'
    then 'CONT-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 8))
    else null end
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;

-- Backfill 2: empresas sem registo empresarial. Cria um registo mínimo marcado
-- como pendente, sem inventar NIF/dados fiscais. O utilizador conclui o onboarding.
insert into public.companies
  (owner_user_id, trade_name, nif, email, phone, province, municipality, address, sector)
select
  p.id,
  coalesce(nullif(pg_catalog.btrim(u.raw_user_meta_data->>'company_name'), ''), 'Empresa por configurar'),
  coalesce(nullif(pg_catalog.btrim(u.raw_user_meta_data->>'nif'), ''), 'PENDENTE'),
  u.email,
  nullif(u.raw_user_meta_data->>'phone', ''),
  coalesce(nullif(pg_catalog.btrim(u.raw_user_meta_data->>'province'), ''), 'Por definir'),
  nullif(pg_catalog.btrim(u.raw_user_meta_data->>'municipality'), ''),
  nullif(pg_catalog.btrim(u.raw_user_meta_data->>'address'), ''),
  coalesce(nullif(pg_catalog.btrim(u.raw_user_meta_data->>'sector'), ''), 'Por definir')
from public.profiles p
join auth.users u on u.id = p.id
where p.role = 'empresa'
  and not exists (select 1 from public.companies c where c.owner_user_id = p.id);

-- Backfill 3: relações e configurações mínimas da empresa.
insert into public.company_members(company_id, user_id, role)
select c.id, c.owner_user_id, 'owner'
from public.companies c
on conflict (company_id, user_id) do nothing;

insert into public.company_settings(company_id)
select c.id from public.companies c
on conflict (company_id) do nothing;

insert into public.whatsapp_connections(company_id)
select c.id from public.companies c
on conflict (company_id) do nothing;

-- Backfill 4: perfil auxiliar e trial de contabilistas existentes.
insert into public.accountants(profile_id, professional_name, office_name)
select p.id, p.professional_name, p.office
from public.profiles p
where p.role = 'contabilista'
on conflict (profile_id) do nothing;

insert into public.subscriptions
  (subject_type, user_id, plan_id, status, started_at, expires_at, grace_until)
select
  'accountant',
  p.id,
  (select pl.id from public.planos pl
   where pl.code = 'accountant_solo' and pl.audience = 'contabilista' and pl.is_active = true
   limit 1),
  'trial',
  now(),
  now() + make_interval(days => greatest(1, coalesce(
    (select (ss.value->>'trial_days')::integer from public.system_settings ss where ss.key = 'free_offer'),
    30
  ))),
  now() + make_interval(days => greatest(1, coalesce(
    (select (ss.value->>'trial_days')::integer from public.system_settings ss where ss.key = 'free_offer'),
    30
  )) + 3)
from public.profiles p
where p.role = 'contabilista'
on conflict (user_id) where subject_type = 'accountant' do nothing;

-- Backfill 5: trial para empresas que já existiam sem subscrição.
insert into public.subscriptions
  (subject_type, company_id, status, started_at, expires_at, trial_receipt_limit)
select
  'company',
  c.id,
  'trial',
  now(),
  case
    when coalesce((select ss.value->>'mode' from public.system_settings ss where ss.key = 'free_offer'), 'days') = 'days'
    then now() + make_interval(days => greatest(1, coalesce(
      (select (ss.value->>'trial_days')::integer from public.system_settings ss where ss.key = 'free_offer'),
      30
    )))
    else null
  end,
  case
    when (select ss.value->>'mode' from public.system_settings ss where ss.key = 'free_offer') = 'volume'
    then greatest(1, coalesce(
      (select (ss.value->>'receipt_limit')::integer from public.system_settings ss where ss.key = 'free_offer'),
      15
    ))
    else null
  end
from public.companies c
on conflict (company_id) where subject_type = 'company' do nothing;

-- RLS: o utilizador pode actualizar os seus dados de apresentação, mas não
-- pode alterar role/is_active/is_super_admin. O Super Admin mantém a política
-- administrativa existente (super_admin_full_access).
create or replace function private.kuvika_profile_update_guard(
  p_user_id uuid,
  p_role text,
  p_is_active boolean,
  p_is_super_admin boolean
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_current record;
begin
  if (select auth.uid()) is null then return false; end if;
  if private.kuvika_is_super_admin() then return true; end if;
  if p_user_id <> (select auth.uid()) then return false; end if;

  select p.role, p.is_active, p.is_super_admin
    into v_current
  from public.profiles p
  where p.id = p_user_id;

  return found
    and p_role = v_current.role
    and p_is_active = v_current.is_active
    and p_is_super_admin = v_current.is_super_admin;
end;
$function$;

revoke all on function private.kuvika_profile_update_guard(uuid,text,boolean,boolean) from public, anon;
grant execute on function private.kuvika_profile_update_guard(uuid,text,boolean,boolean) to authenticated;

alter table public.profiles enable row level security;
drop policy if exists profiles_self_update_safe on public.profiles;
create policy profiles_self_update_safe
on public.profiles
for update to authenticated
using (id = (select auth.uid()))
with check (private.kuvika_profile_update_guard(id, role, is_active, is_super_admin));

-- Acesso a empresas permanece limitado pelas políticas owner/member/admin já existentes.
alter table public.companies enable row level security;
-- A membership é criada por trigger/fluxo administrativo; utilizadores não podem
-- inserir-se arbitrariamente como owner/accountant em empresas de terceiros.
alter table public.company_members enable row level security;
-- Subscrições são criadas por triggers e geridas pelo backend/admin/billing.
alter table public.subscriptions enable row level security;

commit;

-- Verificação pós-execução:
-- select p.role, count(*) from public.profiles p group by p.role;
-- select 'profiles_missing' as check_name, count(*) from auth.users u left join public.profiles p on p.id=u.id where p.id is null;
-- select 'company_subscriptions_missing' as check_name, count(*) from public.companies c left join public.subscriptions s on s.company_id=c.id and s.subject_type='company' where s.id is null;
-- select 'accountant_subscriptions_missing' as check_name, count(*) from public.profiles p left join public.subscriptions s on s.user_id=p.id and s.subject_type='accountant' where p.role='contabilista' and s.id is null;
