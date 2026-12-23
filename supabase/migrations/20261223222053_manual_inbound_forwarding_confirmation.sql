create table if not exists public.inbound_email_forwarding_verifications (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  email_id text not null unique,
  provider text not null check (provider = 'google'),
  sender_email text not null,
  email_subject text not null default '',
  confirmation_url text not null,
  expires_at timestamptz not null default (now() + interval '1 hour'),
  created_at timestamptz not null default now()
);

create index if not exists inbound_email_forwarding_verifications_company_created_idx
  on public.inbound_email_forwarding_verifications(company_id, created_at desc);

alter table public.inbound_email_forwarding_verifications enable row level security;
revoke all on table public.inbound_email_forwarding_verifications from public, anon, authenticated;
grant all on table public.inbound_email_forwarding_verifications to service_role;

create or replace function public.get_company_inbound_email_verification(p_company_id uuid)
returns table (
  provider text,
  sender_email text,
  email_subject text,
  confirmation_url text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.companies c
    where c.id = p_company_id
      and (
        c.owner_user_id = (select auth.uid())
        or private.has_company_role(c.id, array['owner','manager','operator']::text[])
        or private.is_super_admin()
      )
  ) then
    raise exception 'Not authorized to view this company forwarding confirmation' using errcode = '42501';
  end if;

  return query
    select v.provider, v.sender_email, v.email_subject, v.confirmation_url, v.expires_at
    from public.inbound_email_forwarding_verifications v
    where v.company_id = p_company_id
      and v.expires_at > now()
    order by v.created_at desc
    limit 1;
end;
$function$;

revoke all on function public.get_company_inbound_email_verification(uuid) from public, anon;
grant execute on function public.get_company_inbound_email_verification(uuid) to authenticated;