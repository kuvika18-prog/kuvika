-- Kuvika: receipt payer separation, accountant visibility and notification outbox.
-- Additive and repeatable. No existing receipt data is reclassified.

create schema if not exists private;

alter table public.receipts
  add column if not exists whatsapp_sender_name text,
  add column if not exists receipt_payer_name text,
  add column if not exists auto_approved boolean not null default false,
  add column if not exists rejection_reason text,
  add column if not exists whatsapp_reply_status text not null default 'not_sent',
  add column if not exists whatsapp_reply_error text,
  add column if not exists whatsapp_replied_at timestamptz;

-- Preserve the legacy WhatsApp profile-name field without treating it as payer identity.
update public.receipts
set whatsapp_sender_name = sender_push_name
where whatsapp_sender_name is null and nullif(btrim(sender_push_name), '') is not null;

-- Existing device registry is kuvika_devices (there is no connected_devices table).
alter table public.kuvika_devices
  add column if not exists fcm_token text,
  add column if not exists fcm_token_updated_at timestamptz,
  add column if not exists platform text;

create index if not exists kuvika_devices_fcm_company_user_idx
  on public.kuvika_devices(company_id, user_id)
  where is_active = true and fcm_token is not null;

create table if not exists public.device_notifications (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  receipt_id uuid not null references public.receipts(id) on delete cascade,
  type text not null check (type in ('approved','rejected')),
  title text not null,
  message text not null,
  amount numeric(14,2),
  currency_code text not null default 'AOA',
  sound text not null,
  read_at timestamptz,
  delivery_status text not null default 'pending'
    check (delivery_status in ('pending','processing','sent','failed','no_device')),
  delivery_attempts integer not null default 0,
  delivery_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique(receipt_id,user_id,type)
);

create index if not exists device_notifications_user_created_idx
  on public.device_notifications(user_id,created_at desc);
create index if not exists device_notifications_delivery_idx
  on public.device_notifications(delivery_status,created_at)
  where delivery_status in ('pending','failed');

alter table public.device_notifications enable row level security;
drop policy if exists device_notifications_read_own on public.device_notifications;
create policy device_notifications_read_own
  on public.device_notifications for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.device_notifications from anon, authenticated;
grant select on public.device_notifications to authenticated;
-- Inserts and delivery-state changes are service-role/trigger-only.

create or replace function private.enqueue_receipt_status_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text;
  v_title text;
  v_message text;
  v_sound text;
begin
  if new.status not in ('approved','rejected')
     or old.status is not distinct from new.status then
    return new;
  end if;

  v_type := new.status;
  if v_type = 'approved' then
    v_title := 'Comprovativo aprovado';
    v_message := 'Pagamento de ' ||
      to_char(coalesce(new.amount,0), 'FM999G999G999G990D00') ||
      ' Kz validado com sucesso.';
    v_sound := 'cash_register';
  else
    v_title := 'Comprovativo recusado';
    v_message := 'Comprovativo recusado: ' ||
      coalesce(nullif(btrim(new.rejection_reason),''), 'verifique os dados e envie novamente.');
    v_sound := 'alert';
  end if;

  -- Notify the company owner and active operational users with Kuvika devices.
  insert into public.device_notifications
    (company_id,user_id,receipt_id,type,title,message,amount,currency_code,sound)
  select new.company_id, recipients.user_id, new.id, v_type, v_title,
         v_message, new.amount, coalesce(new.currency_code,'AOA'), v_sound
  from (
    select c.owner_user_id as user_id
    from public.companies c
    where c.id = new.company_id
    union
    select cm.user_id
    from public.company_members cm
    where cm.company_id = new.company_id
      and cm.link_status = 'ativo'
      and cm.role in ('owner','manager','operator')
  ) recipients
  where recipients.user_id is not null
  on conflict (receipt_id,user_id,type) do nothing;

  return new;
end;
$$;

revoke all on function private.enqueue_receipt_status_notification() from public, anon, authenticated;

drop trigger if exists trg_receipt_status_device_notification on public.receipts;
create trigger trg_receipt_status_device_notification
after update of status on public.receipts
for each row
when (old.status is distinct from new.status)
execute function private.enqueue_receipt_status_notification();

-- Accountants may only read approved receipts, including preserved monthly-close history.
drop policy if exists receipts_accountant_active_or_archived_history on public.receipts;
create policy receipts_accountant_active_or_archived_history
on public.receipts for select to authenticated
using (
  receipts.status = 'approved'
  and (
    exists (
      select 1 from public.accountant_clients ac
      where ac.company_id = receipts.company_id
        and ac.accountant_user_id = (select auth.uid())
        and ac.status = 'active'
    )
    or (
      receipts.is_archived = true
      and receipts.closing_id is not null
      and exists (
        select 1
        from public.monthly_closings mc
        join public.accountant_clients ac on ac.id = mc.accountant_client_id
        where mc.id = receipts.closing_id
          and mc.accountant_user_id = (select auth.uid())
          and mc.retention_until >= now()
          and ac.accountant_user_id = (select auth.uid())
          and ac.started_at <= mc.created_at
          and (ac.ended_at is null or ac.ended_at >= mc.created_at)
      )
    )
  )
);

-- The generic company-member policy must not bypass the accountant status restriction.
drop policy if exists receipts_select_members_admin on public.receipts;
create policy receipts_select_members_admin
on public.receipts for select to authenticated
using (
  exists (
    select 1 from public.companies c
    where c.id = receipts.company_id and c.owner_user_id = (select auth.uid())
  )
  or private.has_company_role(company_id, array['owner','manager','operator']::text[])
  or (select private.is_super_admin())
);

comment on column public.receipts.whatsapp_sender_name is
  'WhatsApp profile/push name of the sender; not the payer identity.';
comment on column public.receipts.receipt_payer_name is
  'Payer/ordering party extracted from the receipt; NULL when the document does not identify the payer.';
comment on column public.kuvika_devices.fcm_token is
  'FCM registration token for this app installation. Store only on the server-facing device registry.';
