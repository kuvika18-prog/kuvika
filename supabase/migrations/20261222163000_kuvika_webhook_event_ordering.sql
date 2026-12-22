do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('private.kuvika_process_kursinha_event(jsonb)'::regprocedure);
  v_def := replace(v_def,
    'if v_event=''sale.approved'' then',
    'if v_event=''sale.approved'' then if exists(select 1 from public.billing_transactions cancelled where cancelled.gateway_provider=''kursinha'' and cancelled.external_sale_id=v_sale and cancelled.event_type=''sale.cancelled'' and (cancelled.event_timestamp is null or v_timestamp is null or cancelled.event_timestamp>=v_timestamp)) then update public.billing_transactions set status=''cancelled'',processed_at=now(),updated_at=now() where id=v_tx.id; return jsonb_build_object(''ok'',true,''cancelled'',true,''out_of_order'',true,''sale_id'',v_sale); end if;');
  execute v_def;
end $$;
