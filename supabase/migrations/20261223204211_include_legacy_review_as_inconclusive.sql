-- Preserve legacy review_required attachment rows as inconclusive in email history totals.
create or replace function private.refresh_inbound_email_log_counts()
returns trigger language plpgsql security definer set search_path = '' as $function$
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
end; $function$;
