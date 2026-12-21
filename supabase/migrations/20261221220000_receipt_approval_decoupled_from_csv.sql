-- Decouple forensic approval from end-of-day CSV reconciliation.
-- The receipts table uses confirmed as its canonical approved status.
alter table public.receipts drop constraint if exists receipts_reconciliation_status_check;
alter table public.receipts add constraint receipts_reconciliation_status_check
check (reconciliation_status = any (array['por_conciliar','awaiting_statement','conciliado','parcial','nao_encontrado','divergencia']));

create or replace function private.enqueue_receipt_status_notification()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_type text; v_title text; v_message text; v_sound text;
begin
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then return new; end if;
  v_type := case
    when new.status in ('confirmado','aprovado','approved') then 'approved'
    when new.status in ('rejeitado','rejected') then 'rejected'
    else null end;
  if v_type is null then return new; end if;
  if v_type = 'approved' then
    v_title := 'Comprovativo aprovado';
    v_message := 'Pagamento de ' || to_char(coalesce(new.amount,0), 'FM999G999G999G990D00') ||
      ' Kz validado. Referência: ' || coalesce(nullif(btrim(new.reference),''),'não identificada') || '.';
    v_sound := 'cash_register';
  else
    v_title := 'Comprovativo recusado';
    v_message := 'Comprovativo recusado: ' || coalesce(nullif(btrim(new.rejection_reason),''),'verifique os dados e envie novamente.');
    v_sound := 'alert';
  end if;
  insert into public.device_notifications (company_id,user_id,receipt_id,type,title,message,amount,currency_code,sound)
  select new.company_id, recipients.user_id, new.id, v_type, v_title, v_message, new.amount, coalesce(new.currency_code,'AOA'), v_sound
  from (
    select c.owner_user_id as user_id from public.companies c where c.id = new.company_id
    union
    select cm.user_id from public.company_members cm where cm.company_id = new.company_id
      and cm.link_status = 'ativo' and cm.role in ('owner','manager','operator')
  ) recipients
  where recipients.user_id is not null
  on conflict (receipt_id,user_id,type) do nothing;
  return new;
end;
$function$;

drop trigger if exists trg_receipt_status_device_notification on public.receipts;
create trigger trg_receipt_status_device_notification
after insert or update of status on public.receipts
for each row execute function private.enqueue_receipt_status_notification();
