begin;

-- The close record itself is immutable, including for privileged application roles.
create or replace function private.prevent_monthly_closing_modification()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Fecho fiscal imutável: não é permitido alterar ou eliminar o registo %.', old.id
    using errcode = '55000';
end;
$$;

drop trigger if exists trg_prevent_monthly_closing_modification on public.monthly_closings;
create trigger trg_prevent_monthly_closing_modification
before update or delete on public.monthly_closings
for each row execute function private.prevent_monthly_closing_modification();

-- Historical accountants must also be able to download the files referenced by
-- their own closed manifests after their operational link has been revoked.
drop policy if exists kuvika_receipts_accountant_archive_read on storage.objects;
create policy kuvika_receipts_accountant_archive_read
on storage.objects for select to authenticated
using (
  bucket_id = 'kuvika-receipts'
  and exists (
    select 1
    from public.receipts r
    where r.file_path = storage.objects.name
      and r.is_archived = true
      and exists (
        select 1 from public.monthly_closings mc
        where mc.id = r.closing_id
          and mc.accountant_user_id = (select auth.uid())
      )
  )
);

-- Serialize transfers for the same company to avoid concurrent active-link races.
create or replace function public.link_accountant_by_code(p_company_id uuid, p_accountant_code text, p_reason text default null)
returns public.accountant_clients
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_actor uuid := auth.uid();
  v_accountant uuid;
  v_old public.accountant_clients%rowtype;
  v_new public.accountant_clients%rowtype;
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode = '28000'; end if;
  if not exists (select 1 from public.companies c where c.id = p_company_id and c.owner_user_id = v_actor)
     and not private.has_company_role(p_company_id, array['owner','manager']) then
    raise exception 'Sem autorização para gerir o contabilista desta empresa.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_company_id::text), 871203);
  select p.id into v_accountant
  from public.profiles p
  where p.role = 'contabilista'
    and lower(btrim(p.referral_code)) = lower(btrim(p_accountant_code))
    and p.is_active = true
  limit 1;
  if v_accountant is null then raise exception 'Código de contabilista inválido ou conta inactiva.' using errcode = '22023'; end if;
  select * into v_old from public.accountant_clients
  where company_id = p_company_id and status = 'active'
  for update;
  if found and v_old.accountant_user_id = v_accountant then return v_old; end if;
  if found then
    update public.accountant_clients
    set status = 'revoked', ended_at = now(),
        revoked_reason = coalesce(nullif(btrim(p_reason),''), 'Substituição de contabilista'),
        updated_at = now()
    where id = v_old.id;
  end if;
  insert into public.accountant_clients(accountant_user_id,company_id,status,linked_by,started_at,ended_at,created_at,updated_at)
  values(v_accountant,p_company_id,'active',v_actor,now(),null,now(),now())
  returning * into v_new;
  if v_old.id is not null then
    insert into public.accountant_client_transfers(company_id,previous_accountant_client_id,new_accountant_client_id,changed_by,reason)
    values(p_company_id,v_old.id,v_new.id,v_actor,nullif(btrim(p_reason),''));
  end if;
  return v_new;
end;
$$;

revoke all on function public.link_accountant_by_code(uuid,text,text) from public, anon;
grant execute on function public.link_accountant_by_code(uuid,text,text) to authenticated;

commit;
