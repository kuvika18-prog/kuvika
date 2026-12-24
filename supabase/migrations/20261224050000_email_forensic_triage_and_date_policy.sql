begin;

alter table public.inbound_email_attachments
  add column if not exists triage_classification text,
  add column if not exists triage_reason text,
  add column if not exists triage_anchors text[] not null default '{}';

alter table public.inbound_email_attachments
  drop constraint if exists inbound_email_attachments_triage_classification_check;
alter table public.inbound_email_attachments
  add constraint inbound_email_attachments_triage_classification_check
  check (triage_classification is null or triage_classification in (
    'PAYMENT_PROOF','NON_FINANCIAL_DOCUMENT','INCONCLUSIVE_DOCUMENT'
  ));

alter table public.receipts
  add column if not exists reasons text[] not null default '{}',
  add column if not exists operation_date date;

create or replace function private.apply_email_receipt_date_policy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_max_age_days integer;
  v_operation_date date;
  v_date_reason text := 'Comprovativo com data fora do prazo permitido';
  v_reasons text[];
  v_certificate jsonb;
begin
  if new.source <> 'email' then
    return new;
  end if;
  new.source_channel := 'email';

  v_max_age_days := case
    when coalesce(current_setting('app.receipt_max_age_days', true), '') ~ '^[0-9]+
  if v_max_age_days < 1 or v_max_age_days > 3650 then
    v_max_age_days := 7;
  end if;

  v_operation_date := coalesce(new.operation_date, new.transaction_at::date);
  new.operation_date := v_operation_date;

  v_certificate := coalesce(new.certificado_auditoria, '{}'::jsonb);
  v_reasons := coalesce(new.reasons, '{}'::text[]);

  select coalesce(array_agg(distinct value), '{}'::text[])
    into v_reasons
  from (
    select unnest(v_reasons) as value
    union all
    select jsonb_array_elements_text(case when jsonb_typeof(v_certificate->'warnings') = 'array' then v_certificate->'warnings' else '[]'::jsonb end)
    union all
    select jsonb_array_elements_text(case when jsonb_typeof(v_certificate->'reasons') = 'array' then v_certificate->'reasons' else '[]'::jsonb end)
    union all
    select jsonb_array_elements_text(case when jsonb_typeof(v_certificate->'findings') = 'array' then v_certificate->'findings' else '[]'::jsonb end)
  ) reasons_union;

  if v_operation_date is not null
     and (v_operation_date < (coalesce(new.received_at, now())::date - v_max_age_days)
       or v_operation_date > (coalesce(new.received_at, now())::date + 1)) then
    if new.status not in ('fraude','rejeitado','rejected') then
      new.status := 'suspeito';
    end if;
    if not (v_date_reason = any(v_reasons)) then
      v_reasons := array_append(v_reasons, v_date_reason);
    end if;
    v_certificate := jsonb_set(
      v_certificate,
      '{warnings}',
      coalesce(v_certificate->'warnings','[]'::jsonb) || jsonb_build_array(v_date_reason),
      true
    );
    new.certificado_auditoria := v_certificate;
    new.auto_approved := false;
    new.metadata_analysis := jsonb_set(
      coalesce(new.metadata_analysis,'{}'::jsonb),
      '{automatic_decision,status}',
      to_jsonb(new.status),
      true
    );
  end if;

  new.reasons := v_reasons;
  return new;
end;
$function$;

drop trigger if exists trg_apply_email_receipt_date_policy on public.receipts;
create trigger trg_apply_email_receipt_date_policy
before insert or update of source, source_channel, status, transaction_at, received_at, operation_date, reasons
on public.receipts
for each row execute function private.apply_email_receipt_date_policy();

create index if not exists receipts_company_email_history_idx
  on public.receipts(company_id, received_at desc)
  where source = 'email';

commit;

      then current_setting('app.receipt_max_age_days', true)::integer
    else 7
  end;
  if v_max_age_days < 1 or v_max_age_days > 3650 then
    v_max_age_days := 7;
  end if;

  v_operation_date := coalesce(new.operation_date, new.transaction_at::date);
  new.operation_date := v_operation_date;

  v_certificate := coalesce(new.certificado_auditoria, '{}'::jsonb);
  v_reasons := coalesce(new.reasons, '{}'::text[]);

  select coalesce(array_agg(distinct value), '{}'::text[])
    into v_reasons
  from (
    select unnest(v_reasons) as value
    union all
    select jsonb_array_elements_text(v_certificate->'warnings')
      where jsonb_typeof(v_certificate->'warnings') = 'array'
    union all
    select jsonb_array_elements_text(v_certificate->'reasons')
      where jsonb_typeof(v_certificate->'reasons') = 'array'
    union all
    select jsonb_array_elements_text(v_certificate->'findings')
      where jsonb_typeof(v_certificate->'findings') = 'array'
  ) reasons_union;

  if v_operation_date is not null
     and (v_operation_date < (coalesce(new.received_at, now())::date - v_max_age_days)
       or v_operation_date > (coalesce(new.received_at, now())::date + 1)) then
    if new.status not in ('fraude','rejeitado','rejected') then
      new.status := 'suspeito';
    end if;
    if not (v_date_reason = any(v_reasons)) then
      v_reasons := array_append(v_reasons, v_date_reason);
    end if;
    v_certificate := jsonb_set(
      v_certificate,
      '{warnings}',
      coalesce(v_certificate->'warnings','[]'::jsonb) || jsonb_build_array(v_date_reason),
      true
    );
    new.certificado_auditoria := v_certificate;
    new.auto_approved := false;
    new.metadata_analysis := jsonb_set(
      coalesce(new.metadata_analysis,'{}'::jsonb),
      '{automatic_decision,status}',
      to_jsonb(new.status),
      true
    );
  end if;

  new.reasons := v_reasons;
  return new;
end;
$function$;

drop trigger if exists trg_apply_email_receipt_date_policy on public.receipts;
create trigger trg_apply_email_receipt_date_policy
before insert or update of source, status, transaction_at, received_at, operation_date, reasons
on public.receipts
for each row execute function private.apply_email_receipt_date_policy();

create index if not exists receipts_company_email_history_idx
  on public.receipts(company_id, received_at desc)
  where source = 'email';

commit;
