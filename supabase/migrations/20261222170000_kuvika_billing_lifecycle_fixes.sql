-- Correct upgrade/renewal expiry and protect newer paid subscriptions from an older sale cancellation.
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('private.kuvika_process_kursinha_event(jsonb)'::regprocedure);
  v_def := replace(v_def,
    'expires_at=greatest(coalesce(expires_at,now()),now())+interval ''30 days'',',
    'expires_at=case when status=''active'' and expires_at>now() then expires_at+interval ''30 days'' else now()+interval ''30 days'' end,');
  v_def := replace(v_def,
    'if v_tx.company_id is not null then',
    'if v_tx.company_id is not null and not exists(select 1 from public.billing_transactions newer where newer.company_id=v_tx.company_id and newer.event_type=''sale.approved'' and newer.external_sale_id<>v_sale and coalesce(newer.event_timestamp,newer.created_at)>coalesce(v_timestamp,now())) then');
  execute v_def;
end $$;
