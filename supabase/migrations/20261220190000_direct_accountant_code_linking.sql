-- Direct company <-> accountant code linking. Safe to re-run.
alter table public.profiles add column if not exists accountant_code text;

update public.profiles
set accountant_code = coalesce(nullif(btrim(accountant_code), ''), nullif(btrim(referral_code), ''))
where role = 'contabilista'
  and coalesce(nullif(btrim(accountant_code), ''), nullif(btrim(referral_code), '')) is not null;

create or replace function public.set_accountant_referral_code()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_code text;
begin
  if new.role = 'contabilista' then
    v_code := coalesce(nullif(upper(btrim(new.accountant_code)), ''), nullif(upper(btrim(new.referral_code)), ''));
    if v_code is null then
      loop
        v_code := 'KUV-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 6));
        exit when not exists (
          select 1 from public.profiles p
          where p.accountant_code = v_code or p.referral_code = v_code
        );
      end loop;
    end if;
    new.accountant_code := v_code;
    new.referral_code := v_code;
  end if;
  return new;
end;
$function$;

drop trigger if exists set_accountant_referral_code on public.profiles;
drop trigger if exists trg_set_accountant_referral_code on public.profiles;
create trigger set_accountant_referral_code
before insert or update of role, accountant_code, referral_code on public.profiles
for each row execute function public.set_accountant_referral_code();

update public.profiles
set accountant_code = coalesce(nullif(btrim(accountant_code), ''), nullif(btrim(referral_code), '')),
    referral_code = coalesce(nullif(btrim(referral_code), ''), nullif(btrim(accountant_code), ''))
where role = 'contabilista'
  and (accountant_code is null or btrim(accountant_code) = '' or referral_code is null or btrim(referral_code) = '');

create unique index if not exists profiles_accountant_code_unique
on public.profiles (upper(accountant_code))
where role = 'contabilista' and accountant_code is not null;

create or replace function private.kuvika_verify_accountant_code(code_input text)
returns table(accountant_user_id uuid, full_name text, email text, ocpca_number text)
language plpgsql
security definer
set search_path = 'pg_catalog', 'public', 'private'
as $function$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Autenticação obrigatória.' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.companies c where c.owner_user_id = v_actor
    union all
    select 1 from public.company_members cm
    where cm.user_id = v_actor and cm.role in ('owner','manager') and cm.link_status = 'ativo'
  ) then
    raise exception 'Apenas uma conta empresarial autorizada pode validar um código.' using errcode = '42501';
  end if;
  return query
  select p.id, coalesce(nullif(p.professional_name, ''), p.full_name), p.email, p.ocpca_number
  from public.profiles p
  where p.role = 'contabilista'
    and p.is_active = true
    and upper(coalesce(p.accountant_code, p.referral_code, '')) = upper(btrim(code_input))
  limit 1;
end;
$function$;

create or replace function public.verify_accountant_code(code_input text)
returns table(accountant_user_id uuid, full_name text, email text, ocpca_number text)
language sql
security invoker
set search_path = 'pg_catalog', 'public', 'private'
as $function$
  select * from private.kuvika_verify_accountant_code(code_input);
$function$;

create or replace function public.link_company_to_accountant(org_id uuid, code_input text)
returns public.accountant_clients
language plpgsql
security invoker
set search_path = 'pg_catalog', 'public', 'private'
as $function$
declare
  v_link public.accountant_clients;
begin
  -- Existing private linker validates company ownership, active subscription,
  -- Solo/Pro/Enterprise entitlements and mirrors the legacy company_members row.
  select * into v_link
  from private.kuvika_link_accountant_by_code(org_id, code_input, null);
  return v_link;
end;
$function$;

create or replace function public.revoke_accountant_access(org_id uuid, accountant_user_id uuid)
returns public.accountant_clients
language plpgsql
security invoker
set search_path = 'pg_catalog', 'public', 'private'
as $function$
declare
  v_link public.accountant_clients;
begin
  if not exists (
    select 1 from public.accountant_clients ac
    where ac.company_id = org_id
      and ac.accountant_user_id = revoke_accountant_access.accountant_user_id
      and ac.status = 'active'
  ) then
    raise exception 'Não existe vínculo activo para este contabilista nesta empresa.' using errcode = '22023';
  end if;
  select * into v_link
  from private.kuvika_revoke_accountant_link(org_id, 'Acesso revogado pela empresa');
  return v_link;
end;
$function$;

revoke all on function private.kuvika_verify_accountant_code(text) from public, anon;
grant execute on function private.kuvika_verify_accountant_code(text) to authenticated;
revoke all on function public.verify_accountant_code(text) from public, anon;
revoke all on function public.link_company_to_accountant(uuid, text) from public, anon;
revoke all on function public.revoke_accountant_access(uuid, uuid) from public, anon;
grant execute on function public.verify_accountant_code(text) to authenticated;
grant execute on function public.link_company_to_accountant(uuid, text) to authenticated;
grant execute on function public.revoke_accountant_access(uuid, uuid) to authenticated;
