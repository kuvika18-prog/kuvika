begin;

-- Existing permissive manager-delete rules remain in place for unarchived files.
-- Restrictive rules additionally require that archived fiscal objects are never
-- deleted or replaced through the authenticated Storage API.
drop policy if exists kuvika_receipts_no_archived_delete on storage.objects;
create policy kuvika_receipts_no_archived_delete
on storage.objects as restrictive for delete to authenticated
using (
  bucket_id <> 'kuvika-receipts'
  or not exists (
    select 1 from public.receipts r
    where r.file_path=storage.objects.name and r.is_archived=true
  )
);

drop policy if exists kuvika_receipts_no_archived_update on storage.objects;
create policy kuvika_receipts_no_archived_update
on storage.objects as restrictive for update to authenticated
using (
  bucket_id <> 'kuvika-receipts'
  or not exists (
    select 1 from public.receipts r
    where r.file_path=storage.objects.name and r.is_archived=true
  )
)
with check (
  bucket_id <> 'kuvika-receipts'
  or not exists (
    select 1 from public.receipts r
    where r.file_path=storage.objects.name and r.is_archived=true
  )
);

commit;
