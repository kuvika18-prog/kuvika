begin;
revoke all on function private.prevent_archived_receipt_modification() from public,anon,authenticated;
revoke all on function private.mark_extemporaneous_receipt() from public,anon,authenticated;
revoke all on function private.prevent_monthly_closing_modification() from public,anon,authenticated;
commit;
