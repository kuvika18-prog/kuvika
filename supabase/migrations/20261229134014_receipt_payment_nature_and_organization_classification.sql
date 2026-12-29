-- Adds the WhatsApp payment-nature workflow and the payer's legal-person flag.
-- This migration has already been applied to the external Kuvika Supabase project.
alter table public.receipts
  add column if not exists categoria_pagamento text,
  add column if not exists aguardando_classificacao boolean not null default false,
  add column if not exists is_organizacao boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'receipts_categoria_pagamento_check'
      and conrelid = 'public.receipts'::regclass
  ) then
    alter table public.receipts
      add constraint receipts_categoria_pagamento_check
      check (categoria_pagamento is null or categoria_pagamento in ('produto', 'servico', 'outro'));
  end if;
end $$;

create index if not exists idx_receipts_pending_payment_classification
  on public.receipts (company_id, whatsapp_remote_jid, created_at desc)
  where aguardando_classificacao = true;
