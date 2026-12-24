-- Repair inbound email retry failures caused by writes to a generated column.
-- Also preserve duplicate email receipts without violating the tenant-scoped reference index.

create or replace function private.apply_email_receipt_date_policy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_max_age_days integer := 7;
  v_operation_date date;
  v_date_reason text := 'Comprovativo com data fora do prazo permitido';
  v_reasons text[];
  v_certificate jsonb;
begin
  if new.source is distinct from 'email' then
    return new;
  end if;

  -- source_channel is GENERATED ALWAYS from source. Never assign it in a trigger.

  begin
    v_max_age_days := current_setting('app.receipt_max_age_days', true)::integer;
  exception when others then
    v_max_age_days := 7;
  end;
  if v_max_age_days < 1 or v_max_age_days > 3650 then
    v_max_age_days := 7;
  end if;

  v_operation_date := coalesce(new.operation_date, (new.transaction_at at time zone 'Africa/Luanda')::date);
  new.operation_date := v_operation_date;
  v_certificate := coalesce(new.certificado_auditoria, '{}'::jsonb);
  v_reasons := coalesce(new.reasons, '{}'::text[]);

  select coalesce(array_agg(distinct value), '{}'::text[])
    into v_reasons
  from (
    select unnest(v_reasons) as value
    union all
    select jsonb_array_elements_text(
      case when jsonb_typeof(v_certificate->'warnings')='array'
        then v_certificate->'warnings' else '[]'::jsonb end)
    union all
    select jsonb_array_elements_text(
      case when jsonb_typeof(v_certificate->'reasons')='array'
        then v_certificate->'reasons' else '[]'::jsonb end)
    union all
    select jsonb_array_elements_text(
      case when jsonb_typeof(v_certificate->'findings')='array'
        then v_certificate->'findings' else '[]'::jsonb end)
  ) reason_rows;

  if v_operation_date is not null
     and (v_operation_date < ((coalesce(new.received_at, now()) at time zone 'Africa/Luanda')::date - v_max_age_days)
       or v_operation_date > ((coalesce(new.received_at, now()) at time zone 'Africa/Luanda')::date + 1)) then
    if new.status not in ('fraude','rejeitado','rejected','duplicate') then
      new.status := 'suspeito';
    end if;
    if not (v_date_reason = any(v_reasons)) then
      v_reasons := array_append(v_reasons, v_date_reason);
    end if;
    v_certificate := jsonb_set(
      v_certificate, '{warnings}',
      coalesce(v_certificate->'warnings','[]'::jsonb) || jsonb_build_array(v_date_reason), true
    );
    new.certificado_auditoria := v_certificate;
    new.auto_approved := false;
    new.metadata_analysis := jsonb_set(
      coalesce(new.metadata_analysis,'{}'::jsonb),
      '{automatic_decision,status}', to_jsonb(new.status), true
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

-- persist_email_receipt already classifies duplicate documents. Keep the incoming
-- event as a duplicate audit row, but clear its indexed reference so the unique index
-- continues to protect the canonical receipt.
create or replace function private.preserve_email_duplicate_reference()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_existing_id uuid;
begin
  if new.source is distinct from 'email'
     or new.status is distinct from 'duplicate'
     or new.reference is null then
    return new;
  end if;

  select r.id
    into v_existing_id
  from public.receipts r
  where r.company_id = new.company_id
    and (
      (new.file_sha256 is not null and r.file_sha256 = new.file_sha256)
      or (
        new.bank_code is not null
        and r.bank_code = new.bank_code
        and upper(btrim(r.reference)) = upper(btrim(new.reference))
      )
    )
  order by r.created_at asc
  limit 1;

  if v_existing_id is not null then
    new.metadata_analysis := coalesce(new.metadata_analysis, '{}'::jsonb)
      || jsonb_build_object(
        'duplicate_detected', true,
        'duplicate_reference', new.reference,
        'duplicate_of_receipt_id', v_existing_id
      );
    new.reference := null;
  end if;

  return new;
end;
$function$;

drop trigger if exists trg_preserve_email_duplicate_reference on public.receipts;
create trigger trg_preserve_email_duplicate_reference
before insert on public.receipts
for each row execute function private.preserve_email_duplicate_reference();

-- The dead-letter fallback must not write source_channel: it is a generated column.
create or replace function public.fail_email_receipt_processing_job(
  p_job_id uuid,
  p_worker_id text,
  p_error text
)
returns boolean
language plpgsql
set search_path = ''
as $function$
declare
  v_job record;
  v_receipt_id uuid;
  v_sha text;
  v_reason text := 'Erro na análise forense: rever manualmente';
begin
  update private.email_receipt_processing_jobs
  set status = case when attempts >= max_attempts then 'dead' else 'queued' end,
      available_at = clock_timestamp() + make_interval(secs => least(900, (5 * power(2, least(attempts, 8)))::integer)),
      locked_by = null,
      locked_until = null,
      last_error = left(coalesce(p_error, 'processing failed'), 1000)
  where id = p_job_id and status = 'processing' and locked_by = p_worker_id
  returning status, company_id, email_id, attachment_id, sender_email, email_subject,
            file_name, received_at, storage_path, last_error
  into v_job;

  if not found then
    return false;
  end if;

  if v_job.status = 'dead' then
    select a.file_sha256 into v_sha
    from public.inbound_email_attachments a
    where a.company_id = v_job.company_id
      and a.email_id = v_job.email_id
      and a.attachment_id = v_job.attachment_id;

    insert into public.receipts(
      company_id, source, currency_code, received_at, status,
      file_path, file_name, mime_type, file_sha256, metadata_analysis,
      certificado_auditoria, sinais_auditoria, reconciliation_status,
      auto_approved, rejection_reason, email_message_id, email_attachment_id,
      sender_email, email_subject, reasons, operation_date, parser_name
    ) values (
      v_job.company_id, 'email', 'AOA', coalesce(v_job.received_at, now()), 'suspeito',
      v_job.storage_path, left(coalesce(v_job.file_name, 'comprovativo.pdf'), 255),
      'application/pdf', v_sha,
      jsonb_build_object(
        'source', 'email',
        'forensic_error', left(coalesce(v_job.last_error, p_error, 'processing failed'), 1000),
        'manual_review_required', true,
        'email_id', v_job.email_id,
        'attachment_id', v_job.attachment_id
      ),
      jsonb_build_object(
        'status', 'revisao_manual',
        'warnings', jsonb_build_array(v_reason),
        'findings', '[]'::jsonb,
        'checked_at', now()
      ),
      '[]'::jsonb, 'por_conciliar', false, null,
      v_job.email_id, v_job.attachment_id, lower(v_job.sender_email),
      left(v_job.email_subject, 998), array[v_reason], null, 'email-forensic-worker-fallback'
    )
    on conflict (company_id, email_message_id, email_attachment_id)
      where email_message_id is not null and email_attachment_id is not null
    do nothing
    returning id into v_receipt_id;

    if v_receipt_id is null then
      select r.id into v_receipt_id
      from public.receipts r
      where r.company_id = v_job.company_id
        and r.email_message_id = v_job.email_id
        and r.email_attachment_id = v_job.attachment_id
      limit 1;
    end if;

    update public.inbound_email_attachments
    set processing_status = 'review_required',
        receipt_id = v_receipt_id,
        last_error = v_reason || ': ' || left(coalesce(v_job.last_error, p_error, 'processing failed'), 800),
        updated_at = now()
    where company_id = v_job.company_id
      and email_id = v_job.email_id
      and attachment_id = v_job.attachment_id;

    insert into public.audit_logs(company_id, event_type, entity_type, entity_id, description, metadata)
    select v_job.company_id, 'receipt_review_required', 'receipt', v_receipt_id,
      'O Motor Forense não concluiu a análise após as tentativas automáticas; revisão manual necessária.',
      jsonb_build_object(
        'source', 'email',
        'email_id', v_job.email_id,
        'attachment_id', v_job.attachment_id,
        'status', 'suspeito',
        'reason', v_reason
      )
    where v_receipt_id is not null
      and not exists (
        select 1 from public.audit_logs l
        where l.entity_type = 'receipt'
          and l.entity_id = v_receipt_id
          and l.event_type = 'receipt_review_required'
          and l.description like 'O Motor Forense não concluiu%'
      );
  end if;

  return true;
end;
$function$;
