-- Keep the shared entitlement RPC consistent with the atomic WhatsApp reservation path.
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('private.kuvika_entitlement_check(text,uuid,text)'::regprocedure);
  v_def := replace(v_def,
    'if s.status in (''trial'',''past_due'',''expired'') and v_grace_until is not null and now()>v_grace_until then',
    'if (s.credits_expires_at is not null and now()>s.credits_expires_at) or (s.status in (''trial'',''past_due'',''expired'') and v_grace_until is not null and now()>v_grace_until) then');
  v_def := replace(v_def,
    'now()>s.expires_at+interval ''3 days''',
    'now()>s.expires_at');
  v_def := replace(v_def,
    'receipt_cap := coalesce(s.trial_receipt_limit,pl.max_receipts);',
    'receipt_cap := case when pl.code=''empresa_free_trial'' or s.status=''trial'' then coalesce(s.credits_limit,20) else coalesce(s.trial_receipt_limit,pl.max_receipts) end;');
  v_def := replace(v_def,
    'used_count := case when s.usage_period_start<date_trunc(''month'',now()) then 0 else s.receipt_usage end;',
    'used_count := case when pl.code=''empresa_free_trial'' or s.status=''trial'' then s.credits_used else case when s.usage_period_start+make_interval(days=>s.billing_period_days)<=now() then 0 else s.receipt_usage end end;');
  v_def := replace(v_def,
    'company_cap := pl.max_managed_companies;',
    'company_cap := coalesce(s.max_companies_override,pl.max_managed_companies,5);');
  v_def := replace(v_def,
    '''receipt_usage'',s.receipt_usage,''receipt_limit'',receipt_cap,''expires_at'',s.expires_at,',
    '''receipt_usage'',s.receipt_usage,''receipt_limit'',receipt_cap,''credits_used'',s.credits_used,''credits_limit'',s.credits_limit,''max_companies'',company_cap,''expires_at'',s.expires_at,');
  execute v_def;
end $$;
