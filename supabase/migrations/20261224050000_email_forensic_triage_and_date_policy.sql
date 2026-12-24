begin;

alter table public.inbound_email_attachments
  add column if not exists file_sha256 text,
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
  v_max_age_days integer := 7;
  v_operation_date date;
  v_date_reason text := 'Comprovativo com data fora do prazo permitido';
  v_reasons text[];
  v_certificate jsonb;
begin
  if new.source <> 'email' then return new; end if;
  new.source_channel := 'email';

  begin
    v_max_age_days := current_setting('app.receipt_max_age_days', true)::integer;
  exception when others then
    v_max_age_days := 7;
  end;
  if v_max_age_days < 1 or v_max_age_days > 3650 then v_max_age_days := 7; end if;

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
    if new.status not in ('fraude','rejeitado','rejected') then new.status := 'suspeito'; end if;
    if not (v_date_reason = any(v_reasons)) then v_reasons := array_append(v_reasons, v_date_reason); end if;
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
before insert or update of source, source_channel, status, transaction_at, received_at, operation_date, reasons
on public.receipts
for each row execute function private.apply_email_receipt_date_policy();

create index if not exists receipts_company_email_history_idx
  on public.receipts(company_id, received_at desc)
  where source='email';

CREATE OR REPLACE FUNCTION public.persist_email_receipt(p_company_id uuid, p_email_id text, p_attachment_id text, p_sender_email text, p_email_subject text, p_file_path text, p_file_name text, p_file_size_bytes bigint, p_received_at timestamp with time zone, p_parsed jsonb, p_audit jsonb, p_keyword_count integer)
 RETURNS TABLE(receipt_id uuid, final_status text, quota_exceeded boolean, duplicate boolean)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_existing public.receipts%rowtype;
  v_sub public.subscriptions%rowtype;
  v_plan public.planos%rowtype;
  v_bank text;
  v_reference text;
  v_sha text;
  v_forensic_status text;
  v_final_status text;
  v_cap integer;
  v_used integer;
  v_quota_exceeded boolean := false;
  v_duplicate boolean := false;
  v_period_start timestamptz;
  v_category_id uuid;
  v_amount numeric;
  v_certificate jsonb;
  v_metadata jsonb;
  v_receipt_id uuid;
  v_subscription_id uuid;
  v_quota_reason text;
begin
  if p_company_id is null or nullif(btrim(p_email_id),'') is null
     or nullif(btrim(p_attachment_id),'') is null
     or nullif(btrim(p_file_path),'') is null then
    raise exception 'INVALID_EMAIL_RECEIPT_PERSISTENCE_PAYLOAD';
  end if;

  select r.* into v_existing
  from public.receipts r
  where r.company_id=p_company_id
    and r.email_message_id=p_email_id
    and r.email_attachment_id=p_attachment_id
  limit 1;

  if v_existing.id is not null then
    return query select v_existing.id,v_existing.status,
      v_existing.status='quota_exceeded',v_existing.status='duplicate';
    return;
  end if;

  v_bank := case
    when p_parsed->>'bank_code' in ('BAI','BFA','ATL','BIC','MCX','OUTRO') then p_parsed->>'bank_code'
    else 'OUTRO'
  end;
  v_reference := nullif(btrim(p_parsed->>'reference'),'');
  v_sha := nullif(p_audit->>'sha256','');
  v_forensic_status := coalesce(p_audit->>'status','rejeitado');
  v_amount := case
    when nullif(p_parsed->>'amount','') is not null
      and (p_parsed->>'amount')::numeric > 0 then (p_parsed->>'amount')::numeric
    else null
  end;

  -- Serialize identical hashes and bank/reference pairs to close concurrent races.
  if v_sha is not null then
    perform pg_advisory_xact_lock(hashtextextended('kuvika-email-sha:'||p_company_id::text||':'||v_sha,0));
  end if;
  if v_reference is not null then
    perform pg_advisory_xact_lock(hashtextextended('kuvika-email-ref:'||p_company_id::text||':'||v_bank||':'||upper(v_reference),0));
  end if;

  -- Duplicate detection is tenant-scoped.
  select exists(
    select 1 from public.receipts r
    where r.company_id=p_company_id
      and (
        (v_sha is not null and r.file_sha256=v_sha)
        or (v_reference is not null and r.bank_code=v_bank
            and upper(btrim(r.reference))=upper(v_reference))
      )
  ) into v_duplicate;

  select cei.default_email_category_id into v_category_id
  from public.company_email_integrations cei
  where cei.company_id=p_company_id and cei.integration_status='active';

  if not v_duplicate then
    select s.* into v_sub
    from public.subscriptions s
    where s.subject_type='company' and s.company_id=p_company_id
    for update;

    if v_sub.id is null then
      v_quota_exceeded := true;
      v_quota_reason := 'SUBSCRIPTION_NOT_FOUND';
    else
      v_subscription_id := v_sub.id;
    end if;

    if v_sub.id is not null and (v_sub.status not in ('trial','active')
       or (v_sub.expires_at is not null and now()>v_sub.expires_at)) then
      v_quota_exceeded := true;
      v_quota_reason := 'SUBSCRIPTION_INACTIVE_OR_EXPIRED';
    elsif v_sub.id is not null then
      select p.* into v_plan from public.planos p where p.id=v_sub.plan_id;
      if v_sub.status <> 'trial' and v_plan.code <> 'empresa_free_trial'
     and v_sub.email_usage_period_start + make_interval(days=>v_sub.billing_period_days) <= now() then
        update public.subscriptions
        set email_receipt_usage=0,email_usage_period_start=now(),updated_at=now()
        where id=v_sub.id;
        v_sub.email_receipt_usage := 0;
        v_sub.email_usage_period_start := now();
      end if;

      if v_sub.status='trial' or v_plan.code='empresa_free_trial' then
        if v_sub.credits_expires_at is not null and now()>v_sub.credits_expires_at then
          v_quota_exceeded := true;
          v_quota_reason := 'FREE_TRIAL_EXPIRED';
        end if;
        v_cap := coalesce(v_plan.max_email_receipts,20);
      else
        v_cap := coalesce(v_plan.max_email_receipts,v_plan.max_receipts);
      end if;
      v_used := v_sub.email_receipt_usage;

      if not v_quota_exceeded and v_cap is not null and v_used >= v_cap then
        v_quota_exceeded := true;
        v_quota_reason := case
          when v_sub.status='trial' or v_plan.code='empresa_free_trial' then 'FREE_EMAIL_CREDITS_EXHAUSTED'
          else 'EMAIL_MONTHLY_LIMIT_REACHED'
        end;
      end if;

      if not v_quota_exceeded then
        update public.subscriptions
        set email_receipt_usage=email_receipt_usage+1,updated_at=now()
        where id=v_sub.id;
        v_period_start := v_sub.email_usage_period_start;
      end if;
    end if;
  end if;

  v_final_status := case
    when v_duplicate then 'duplicate'
    when v_quota_exceeded then 'quota_exceeded'
    when v_forensic_status='aprovado' then 'confirmado'
    when v_forensic_status='fraude' then 'fraude'
    when v_forensic_status='rejeitado' then 'rejeitado'
    when v_forensic_status='verificacao_bancaria' then 'em_analise'
    else 'suspeito'
  end;

  v_certificate := coalesce(p_audit->'certificate','{}'::jsonb);
  if v_duplicate then
    v_certificate := jsonb_set(
      v_certificate,'{warnings}',
      coalesce(v_certificate->'warnings','[]'::jsonb) || jsonb_build_array('Duplicidade bancária ou documental detectada no momento da gravação.'),
      true
    );
  elsif v_quota_exceeded then
    v_certificate := jsonb_set(
      v_certificate,'{warnings}',
      coalesce(v_certificate->'warnings','[]'::jsonb) || jsonb_build_array('Auditoria preservada; validação pendente por limite ou estado da subscrição de e-mail.'),
      true
    );
  end if;

  v_metadata := jsonb_build_object(
    'producer',p_audit#>>'{metadata,producer}',
    'creator',p_audit#>>'{metadata,creator}',
    'author',p_audit#>>'{metadata,author}',
    'creation_date',p_audit#>>'{metadata,creationDate}',
    'modification_date',p_audit#>>'{metadata,modificationDate}',
    'keyword_count',coalesce(p_keyword_count,0),
    'email_sender',lower(nullif(btrim(p_sender_email),'')),
    'email_subject',left(p_email_subject,998),
    'email_id',p_email_id,
    'email_attachment_id',p_attachment_id,
    'forensic_status',v_forensic_status,
    'quota_reason',v_quota_reason,
    'automatic_decision',jsonb_build_object(
      'status',v_final_status,
      'forensic_status',v_forensic_status,
      'score',nullif(p_audit->>'score','')::integer,
      'decided_at',now()
    )
  );

  insert into public.receipts(
    company_id,source,customer_name,bank_code,source_bank_code,destination_bank_code,
    payment_method,reference,amount,currency_code,transaction_at,received_at,
    status,reconciliation_status,file_path,file_name,mime_type,file_sha256,
    fraud_score,score_autenticidade,sinais_auditoria,template_banco,
    certificado_auditoria,metadata_analysis,parser_name,category_id,
    email_message_id,email_attachment_id,sender_email,email_subject,file_size_bytes,
    destination_iban,destination_phone,beneficiary_name,receipt_payer_name,
    originator_name,originator_phone,auto_approved,rejection_reason
  ) values (
    p_company_id,'email',
    coalesce(nullif(p_parsed->>'receipt_payer_name',''),lower(nullif(btrim(p_sender_email),''))),
    v_bank,
    nullif(p_parsed->>'source_bank_code',''),
    nullif(p_parsed->>'destination_bank_code',''),
    case when p_parsed->>'payment_method' in ('transferencia','multicaixa_express','deposito','outro')
      then p_parsed->>'payment_method' else 'outro' end,
    v_reference,v_amount,'AOA',nullif(p_parsed->>'transaction_at','')::timestamptz,
    coalesce(p_received_at,now()),v_final_status,
    case when v_final_status in ('confirmado','em_analise') then 'awaiting_statement' else 'por_conciliar' end,
    p_file_path,left(coalesce(p_file_name,'comprovativo.pdf'),255),'application/pdf',
    v_sha,nullif(p_audit->>'score','')::integer,nullif(p_audit->>'score','')::integer,
    coalesce(v_certificate->'signals','[]'::jsonb),v_bank,v_certificate,v_metadata,
    'kuvika-angola-bank-parser-v3',v_category_id,
    p_email_id,p_attachment_id,lower(nullif(btrim(p_sender_email),'')),left(p_email_subject,998),
    p_file_size_bytes,
    nullif(p_parsed->>'destination_iban',''),
    nullif(p_parsed->>'destination_phone',''),
    nullif(p_parsed->>'beneficiary_name',''),
    nullif(p_parsed->>'receipt_payer_name',''),
    nullif(p_parsed->>'originator_name',''),
    nullif(p_parsed->>'originator_phone',''),
    v_final_status='confirmado',
    case when v_duplicate then 'Referência bancária ou documento já registado.'
      when v_quota_exceeded then 'PDF preservado; validação aguarda disponibilidade de quota ou subscrição activa.'
      when v_final_status in ('fraude','rejeitado') then left(coalesce(v_certificate->'warnings'->>0,'Reprovado pelo motor forense.'),1000)
      else null end
  )
  returning id into v_receipt_id;

  insert into private.email_validation_events(
    company_id,subscription_id,email_id,attachment_id,state,usage_period_start,receipt_id
  ) values (
    p_company_id,v_subscription_id,p_email_id,p_attachment_id,
    case when v_duplicate then 'duplicate' when v_quota_exceeded then 'quota_exceeded' else 'consumed' end,
    v_period_start,v_receipt_id
  )
  on conflict(company_id,email_id,attachment_id) do update
    set state=excluded.state,receipt_id=excluded.receipt_id,updated_at=now();

  insert into public.audit_logs(company_id,event_type,entity_type,entity_id,description,metadata)
  values(
    p_company_id,
    case when v_final_status='duplicate' then 'receipt_duplicate'
      when v_final_status='quota_exceeded' then 'receipt_quota_exceeded'
      when v_final_status='confirmado' then 'receipt_approved'
      when v_final_status='fraude' then 'receipt_fraud_detected'
      when v_final_status='rejeitado' then 'receipt_rejected'
      else 'receipt_review_required' end,
    'receipt',v_receipt_id,
    case when v_final_status='duplicate' then 'Comprovativo recebido por e-mail identificado como duplicado.'
      when v_final_status='quota_exceeded' then 'Comprovativo recebido por e-mail preservado; validação aguarda quota/subscrição.'
      when v_final_status='confirmado' then 'Comprovativo recebido por e-mail validado pelo motor forense.'
      when v_final_status='fraude' then 'Comprovativo recebido por e-mail bloqueado por veto forense.'
      when v_final_status='rejeitado' then 'Comprovativo recebido por e-mail rejeitado pelo motor forense.'
      else 'Comprovativo recebido por e-mail encaminhado para revisão.' end,
    jsonb_build_object('source','email','email_id',p_email_id,'attachment_id',p_attachment_id,
      'status',v_final_status,'forensic_status',v_forensic_status,'sha256',v_sha)
  );

  select r.status into v_final_status from public.receipts r where r.id = v_receipt_id;
  if v_final_status = 'suspeito' then
    update public.audit_logs
    set event_type='receipt_review_required',
        description='Comprovativo recebido por e-mail encaminhado para revisão devido à data da operação.',
        metadata=jsonb_set(coalesce(metadata,'{}'::jsonb), '{status}', to_jsonb(v_final_status), true)
    where entity_type='receipt' and entity_id=v_receipt_id and event_type='receipt_approved';
  end if;
  return query select v_receipt_id,v_final_status,v_quota_exceeded,v_duplicate;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.fail_email_receipt_processing_job(p_job_id uuid, p_worker_id text, p_error text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_job record;
  v_receipt_id uuid;
  v_sha text;
  v_reason text := 'Erro na análise forense: rever manualmente';
begin
  update private.email_receipt_processing_jobs
  set status=case when attempts>=max_attempts then 'dead' else 'queued' end,
      available_at=clock_timestamp()+make_interval(secs=>least(900,(5*power(2,least(attempts,8)))::integer)),
      locked_by=null,locked_until=null,last_error=left(coalesce(p_error,'processing failed'),1000)
  where id=p_job_id and status='processing' and locked_by=p_worker_id
  returning status,company_id,email_id,attachment_id,sender_email,email_subject,
            file_name,received_at,storage_path,last_error
  into v_job;

  if not found then return false; end if;

  if v_job.status='dead' then
    select a.file_sha256 into v_sha
    from public.inbound_email_attachments a
    where a.company_id=v_job.company_id
      and a.email_id=v_job.email_id
      and a.attachment_id=v_job.attachment_id;

    insert into public.receipts(
      company_id,source,source_channel,currency_code,received_at,status,
      file_path,file_name,mime_type,file_sha256,metadata_analysis,
      certificado_auditoria,sinais_auditoria,reconciliation_status,
      auto_approved,rejection_reason,email_message_id,email_attachment_id,
      sender_email,email_subject,reasons,operation_date,parser_name
    ) values (
      v_job.company_id,'email','email','AOA',coalesce(v_job.received_at,now()),'suspeito',
      v_job.storage_path,left(coalesce(v_job.file_name,'comprovativo.pdf'),255),
      'application/pdf',v_sha,
      jsonb_build_object('source','email','forensic_error',left(coalesce(v_job.last_error,p_error,'processing failed'),1000),
        'manual_review_required',true,'email_id',v_job.email_id,'attachment_id',v_job.attachment_id),
      jsonb_build_object('status','revisao_manual','warnings',jsonb_build_array(v_reason),
        'findings','[]'::jsonb,'checked_at',now()),
      '[]'::jsonb,'por_conciliar',false,null,
      v_job.email_id,v_job.attachment_id,lower(v_job.sender_email),left(v_job.email_subject,998),
      array[v_reason],null,'email-forensic-worker-fallback'
    )
    on conflict (company_id,email_message_id,email_attachment_id)
      where email_message_id is not null and email_attachment_id is not null
    do nothing
    returning id into v_receipt_id;

    if v_receipt_id is null then
      select r.id into v_receipt_id from public.receipts r
      where r.company_id=v_job.company_id
        and r.email_message_id=v_job.email_id
        and r.email_attachment_id=v_job.attachment_id
      limit 1;
    end if;

    update public.inbound_email_attachments
    set processing_status='review_required',receipt_id=v_receipt_id,
        last_error=v_reason || ': ' || left(coalesce(v_job.last_error,p_error,'processing failed'),800),
        updated_at=now()
    where company_id=v_job.company_id and email_id=v_job.email_id
      and attachment_id=v_job.attachment_id;

    insert into public.audit_logs(company_id,event_type,entity_type,entity_id,description,metadata)
    select v_job.company_id,'receipt_review_required','receipt',v_receipt_id,
      'O Motor Forense não concluiu a análise após as tentativas automáticas; revisão manual necessária.',
      jsonb_build_object('source','email','email_id',v_job.email_id,
        'attachment_id',v_job.attachment_id,'status','suspeito','reason',v_reason)
    where v_receipt_id is not null
      and not exists (select 1 from public.audit_logs l
        where l.entity_type='receipt' and l.entity_id=v_receipt_id
          and l.event_type='receipt_review_required'
          and l.description like 'O Motor Forense não concluiu%');
  end if;

  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION private.refresh_inbound_email_log_counts()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_company_id uuid; v_email_id text; v_pdf integer := 0; v_approved integer := 0;
 v_rejected integer := 0; v_duplicate integer := 0; v_quota integer := 0;
 v_inconclusive integer := 0; v_ignored integer := 0; v_failed integer := 0;
 v_open integer := 0; v_status text; v_financial integer := 0;
begin
 v_company_id:=new.company_id; v_email_id:=new.email_id;
 select count(*)::integer,
  count(*) filter(where processing_status='approved')::integer,
  count(*) filter(where processing_status='rejected')::integer,
  count(*) filter(where processing_status='duplicate')::integer,
  count(*) filter(where processing_status='quota_exceeded')::integer,
  count(*) filter(where processing_status in ('inconclusive','review_required'))::integer,
  count(*) filter(where processing_status='ignored_non_financial')::integer,
  count(*) filter(where processing_status='failed')::integer,
  count(*) filter(where processing_status in ('ingesting','queued','processing'))::integer
 into v_pdf,v_approved,v_rejected,v_duplicate,v_quota,v_inconclusive,v_ignored,v_failed,v_open
 from public.inbound_email_attachments a
 where a.company_id=v_company_id and a.email_id=v_email_id;
 v_financial:=v_approved+v_rejected+v_duplicate+v_quota;
 v_status:=case
  when v_pdf=0 then 'no_pdf'
  when v_open>0 then 'processing'
  when v_failed>0 and (v_financial+v_ignored+v_inconclusive)>0 then 'partially_processed'
  when v_failed>0 then 'failed'
  when v_financial>0 and (v_ignored>0 or v_inconclusive>0) then 'partially_processed'
  when v_financial>0 then 'processed'
  when v_inconclusive>0 then 'inconclusive'
  when v_ignored>0 then 'ignored_no_payment_proof'
  else 'processed' end;
 update public.inbound_email_logs l set
  total_attachments_pdf=v_pdf,valid_proofs_count=v_approved,rejected_proofs_count=v_rejected,
  duplicate_proofs_count=v_duplicate,ignored_non_financial_count=v_ignored,inconclusive_count=v_inconclusive,
  pdf_found_count=v_pdf,approved_count=v_approved,rejected_count=v_rejected,duplicate_count=v_duplicate,
  quota_exceeded_count=v_quota,review_required_count=v_inconclusive,failed_count=v_failed,
  last_error=(select left(string_agg('PDF '||a.attachment_index::text||': '||a.last_error,'; ' order by a.attachment_index),1000)
   from public.inbound_email_attachments a where a.company_id=v_company_id and a.email_id=v_email_id
    and a.processing_status='failed' and a.last_error is not null),
  processing_status=v_status,
  processed_at=case when v_status in ('processed','partially_processed','ignored_no_payment_proof','inconclusive','failed','no_pdf') then now() else null end,
  updated_at=now()
 where l.company_id=v_company_id and l.email_id=v_email_id;
 return new;
end; $function$
;

commit;
