-- Allow a WhatsApp delivery to retry after its earlier reservation was safely released.
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('private.kuvika_reserve_company_validation(uuid,text)'::regprocedure);
  v_def := replace(v_def,
    'if exists(select 1 from private.subscription_validation_events e\n    where e.company_id=p_company_id and e.whatsapp_message_id=p_whatsapp_message_id) then',
    'if exists(select 1 from private.subscription_validation_events e\n    where e.company_id=p_company_id and e.whatsapp_message_id=p_whatsapp_message_id and e.state<>''released'') then');
  v_def := replace(v_def,
    'values(p_company_id,v_sub.id,p_whatsapp_message_id,v_kind);',
    'values(p_company_id,v_sub.id,p_whatsapp_message_id,v_kind) on conflict(company_id,whatsapp_message_id) do update set subscription_id=excluded.subscription_id,usage_kind=excluded.usage_kind,state=''reserved'',updated_at=now();');
  execute v_def;

  v_def := pg_get_functiondef('private.kuvika_release_company_validation(uuid,text)'::regprocedure);
  v_def := replace(v_def,
    'credits_used=case when v_event.usage_kind=''credits'' then greatest(0,credits_used-1) else credits_used end,',
    'credits_used=case when v_event.usage_kind=''credits'' then greatest(0,credits_used-1) else credits_used end,credit_warning_sent=case when v_event.usage_kind=''credits'' and credits_used-1<17 then false else credit_warning_sent end,');
  execute v_def;
end $$;
