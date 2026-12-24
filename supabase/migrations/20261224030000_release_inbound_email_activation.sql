-- Release the temporary production lock for inbound email activation.
-- The RPC still enforces each company's plan eligibility and configured receipt quota.
insert into private.inbound_email_runtime_settings (singleton, activation_released, updated_at)
values (true, true, now())
on conflict (singleton) do update
set activation_released = true,
    updated_at = now();
