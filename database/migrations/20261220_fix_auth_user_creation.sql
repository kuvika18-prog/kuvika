-- Fix Auth user creation on Supabase.
-- gen_random_bytes() is not available in the empty search_path used by these
-- trigger functions. Generate referral suffixes with pg_catalog.gen_random_uuid().
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text;
  v_company_id uuid;
  v_meta jsonb;
begin
  v_meta := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_role := case when v_meta->>'role' = 'contabilista' then 'contabilista' else 'empresa' end;

  insert into public.profiles (id, full_name, email, phone, role, professional_name, office, referral_code)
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
  );

  if v_role = 'empresa' and nullif(trim(v_meta->>'company_name'), '') is not null then
    insert into public.companies (owner_user_id, trade_name, nif, email, phone, province, municipality, address, sector)
    values (
      new.id,
      trim(v_meta->>'company_name'),
      coalesce(nullif(trim(v_meta->>'nif'), ''), 'PENDENTE'),
      new.email,
      nullif(v_meta->>'phone', ''),
      coalesce(nullif(v_meta->>'province', ''), 'Por definir'),
      nullif(v_meta->>'municipality', ''),
      nullif(v_meta->>'address', ''),
      coalesce(nullif(v_meta->>'sector', ''), 'Por definir')
    ) returning id into v_company_id;

    insert into public.company_members(company_id, user_id, role) values (v_company_id, new.id, 'owner');
    insert into public.company_settings(company_id) values (v_company_id);
    insert into public.whatsapp_connections(company_id) values (v_company_id);
  end if;
  return new;
end;
$function$;

create or replace function public.set_accountant_referral_code()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.role = 'contabilista' and coalesce(new.referral_code,'') = '' then
    new.referral_code := 'CONT-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 8));
  end if;
  return new;
end;
$function$;