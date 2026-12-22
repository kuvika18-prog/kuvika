update public.planos set is_active=false,updated_at=now()
where code in ('empresa_arranque','empresa_enterprise','accountant_solo','accountant_enterprise');
update public.planos set preco_anual=100000 where code='empresa_basico';
update public.planos set preco_anual=null where code='accountant_pro';
