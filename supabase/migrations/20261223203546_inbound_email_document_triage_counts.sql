-- Applied in production as Kuvika inbound email document triage counters.
begin;
alter table public.inbound_email_attachments drop constraint if exists inbound_email_attachments_status_check;
alter table public.inbound_email_attachments add constraint inbound_email_attachments_status_check
 check (processing_status = any (array['ingesting','queued','processing','approved','rejected','duplicate','quota_exceeded','review_required','failed','ignored_non_financial','inconclusive']::text[]));
alter table public.inbound_email_logs
 add column if not exists total_attachments_pdf integer not null default 0,
 add column if not exists valid_proofs_count integer not null default 0,
 add column if not exists rejected_proofs_count integer not null default 0,
 add column if not exists duplicate_proofs_count integer not null default 0,
 add column if not exists ignored_non_financial_count integer not null default 0,
 add column if not exists inconclusive_count integer not null default 0;
alter table public.inbound_email_logs drop constraint if exists inbound_email_logs_status_check;
alter table public.inbound_email_logs add constraint inbound_email_logs_status_check
 check (processing_status = any (array['received','processing','processed','partially_processed','ignored_no_payment_proof','inconclusive','failed','no_pdf','partial_failed','rejected']::text[]));
alter table public.inbound_email_logs drop constraint if exists inbound_email_logs_counts_check;
alter table public.inbound_email_logs add constraint inbound_email_logs_counts_check check (
 pdf_found_count >= 0 and approved_count >= 0 and rejected_count >= 0 and duplicate_count >= 0
 and quota_exceeded_count >= 0 and review_required_count >= 0 and failed_count >= 0
 and total_attachments_pdf >= 0 and valid_proofs_count >= 0 and rejected_proofs_count >= 0
 and duplicate_proofs_count >= 0 and ignored_non_financial_count >= 0 and inconclusive_count >= 0
);
create or replace function private.refresh_inbound_email_log_counts()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare
 v_company_id uuid; v_email_id text; v_pdf integer := 0; v_approved integer := 0;
 v_rejected integer := 0; v_duplicate integer := 0; v_quota integer := 0;
 v_inconclusive integer := 0; v_ignored integer := 0; v_failed integer := 0;
 v_open integer := 0; v_status text; v_financial integer := 0;
begin
 v_company_id := coalesce(new.company_id, old.company_id);
 v_email_id := coalesce(new.email_id, old.email_id);
 select count(*)::integer,
  count(*) filter(where processing_status='approved')::integer,
  count(*) filter(where processing_status='rejected')::integer,
  count(*) filter(where processing_status='duplicate')::integer,
  count(*) filter(where processing_status='quota_exceeded')::integer,
  count(*) filter(where processing_status='inconclusive')::integer,
  count(*) filter(where processing_status='ignored_non_financial')::integer,
  count(*) filter(where processing_status='failed')::integer,
  count(*) filter(where processing_status in ('ingesting','queued','processing'))::integer
 into v_pdf,v_approved,v_rejected,v_duplicate,v_quota,v_inconclusive,v_ignored,v_failed,v_open
 from public.inbound_email_attachments a
 where a.company_id=v_company_id and a.email_id=v_email_id;
 v_financial := v_approved+v_rejected+v_duplicate+v_quota;
 v_status := case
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
  total_attachments_pdf=v_pdf, valid_proofs_count=v_approved, rejected_proofs_count=v_rejected,
  duplicate_proofs_count=v_duplicate, ignored_non_financial_count=v_ignored, inconclusive_count=v_inconclusive,
  pdf_found_count=v_pdf, approved_count=v_approved, rejected_count=v_rejected, duplicate_count=v_duplicate,
  quota_exceeded_count=v_quota, review_required_count=v_inconclusive, failed_count=v_failed,
  last_error=(select left(string_agg('PDF '||a.attachment_index::text||': '||a.last_error,'; ' order by a.attachment_index),1000)
   from public.inbound_email_attachments a where a.company_id=v_company_id and a.email_id=v_email_id
    and a.processing_status='failed' and a.last_error is not null),
  processing_status=v_status,
  processed_at=case when v_status in ('processed','partially_processed','ignored_no_payment_proof','inconclusive','failed','no_pdf') then now() else null end,
  updated_at=now()
 where l.company_id=v_company_id and l.email_id=v_email_id;
 return coalesce(new,old);
end; $function$;
update public.inbound_email_logs l set
 total_attachments_pdf=x.pdf, valid_proofs_count=x.approved, rejected_proofs_count=x.rejected,
 duplicate_proofs_count=x.duplicate, ignored_non_financial_count=x.ignored, inconclusive_count=x.inconclusive,
 pdf_found_count=x.pdf, approved_count=x.approved, rejected_count=x.rejected, duplicate_count=x.duplicate,
 review_required_count=x.inconclusive
from (select company_id,email_id,count(*)::integer pdf,
 count(*) filter(where processing_status='approved')::integer approved,
 count(*) filter(where processing_status='rejected')::integer rejected,
 count(*) filter(where processing_status='duplicate')::integer duplicate,
 count(*) filter(where processing_status='ignored_non_financial')::integer ignored,
 count(*) filter(where processing_status='inconclusive')::integer inconclusive
 from public.inbound_email_attachments group by company_id,email_id) x
where l.company_id=x.company_id and l.email_id=x.email_id;
commit;
