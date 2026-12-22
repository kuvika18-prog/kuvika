do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('private.kuvika_reserve_company_validation(uuid,text)'::regprocedure);
  v_def := replace(v_def,
    'and e.whatsapp_message_id=p_whatsapp_message_id) then',
    'and e.whatsapp_message_id=p_whatsapp_message_id and e.state<>''released'') then');
  v_def := replace(v_def,
    'values(p_company_id,v_sub.id,p_whatsapp_message_id,v_kind);',
    'values(p_company_id,v_sub.id,p_whatsapp_message_id,v_kind) on conflict(company_id,whatsapp_message_id) do update set subscription_id=excluded.subscription_id,usage_kind=excluded.usage_kind,state=''reserved'',updated_at=now();');
  execute v_def;
end $$;
