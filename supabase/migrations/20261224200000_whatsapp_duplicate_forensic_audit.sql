-- Keep forensic duplicate attempts visible without consuming a paid/free validation.
-- A duplicate receipt is an audit artifact, not a second payment.

create or replace function private.kuvika_increment_receipt_usage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_event private.subscription_validation_events%rowtype;
  v_sub public.subscriptions%rowtype;
  v_plan_code text;
begin
  if new.source='email' or new.status='duplicate' then
    return new;
  end if;

  if new.source='whatsapp' and new.whatsapp_message_id is not null then
    select * into v_event
    from private.subscription_validation_events
    where company_id=new.company_id and whatsapp_message_id=new.whatsapp_message_id
    for update;

    if v_event.id is not null and v_event.state='reserved' then
      update private.subscription_validation_events
      set state='consumed',updated_at=now()
      where id=v_event.id;
      return new;
    end if;
  end if;

  select * into v_sub
  from public.subscriptions
  where subject_type='company' and company_id=new.company_id
  for update;

  if v_sub.id is null then return new; end if;
  select code into v_plan_code from public.planos where id=v_sub.plan_id;

  if v_plan_code='empresa_free_trial' or v_sub.status='trial' then
    update public.subscriptions
    set credits_used=credits_used+1,updated_at=now()
    where id=v_sub.id;
  else
    update public.subscriptions
    set receipt_usage=receipt_usage+1,updated_at=now()
    where id=v_sub.id;
  end if;
  return new;
end;
$function$;
