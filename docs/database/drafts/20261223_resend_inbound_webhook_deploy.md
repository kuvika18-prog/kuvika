# Deploy — Resend inbound webhook (Kuvika)

## Edge Function

Function source:
`supabase/functions/resend-inbound-webhook/index.ts`

The endpoint accepts only POST requests, verifies the raw body against the Resend Svix signature, resolves the destination address to one active company integration, downloads only PDF attachments from the Resend CDN, stores each PDF in the private `kuvika-receipts` bucket, and enqueues each attachment independently.

The function never calls `resend.emails.send()` and never replies to the sender.

## Supabase function configuration

A auditoria do repositório não encontrou actualmente `supabase/config.toml`. Antes do deploy, recupera/cria a configuração Supabase do projecto na cópia de trabalho e acrescenta este bloco; não substituas configurações existentes por um ficheiro parcial:

```toml
[functions.resend-inbound-webhook]
verify_jwt = false
```

JWT verification is disabled only because Resend is an external webhook caller. The function performs its own mandatory signature verification using `RESEND_WEBHOOK_SECRET`.

## Secrets

Set these secrets in the Supabase project; do not commit them:

- `RESEND_API_KEY`
- `RESEND_WEBHOOK_SECRET` (the webhook signing secret beginning with `whsec_`)
- `SUPABASE_URL` (usually already injected by Supabase Edge Functions)
- `SUPABASE_SERVICE_ROLE_KEY` (use the server-side secret; never expose it in browser code)

## Node worker

The separate worker lives in `kuvika-baiyler-whapp/src/queue/emailReceiptWorker.ts`. It reuses the existing PDF filter, Angola bank parser and forensic audit engine. It does not share the WhatsApp queue and does not send email.

Required existing backend environment:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `WHATSAPP_AUTH_ENCRYPTION_KEY`

Enable the email worker only after the SQL migration and Edge Function are deployed:

- `EMAIL_RECEIPT_WORKER_ENABLED=true`

Keep it unset or false until then. This prevents the backend from polling RPCs that do not yet exist.

## Webhook registration

Register the deployed function URL in Resend and subscribe to `email.received`. Keep the Resend signing secret in Supabase secrets. Do not place API keys or signing secrets in this repository.

## Private file access

The bucket remains private. The Edge Function and Node worker use service_role on the server. The panel should request short-lived signed URLs only through the authenticated Supabase client after RLS authorizes the company member or linked accountant. The SQL draft narrows active accountant object reads to receipts in confirmed/approved states; archived-history policy remains unchanged.

## Rollout order — direct production (no paid staging)

1. Apply the reviewed SQL migration transactionally to production and verify every created object and policy.
2. Confirm the deployed Edge Function, Resend webhook, domain and secrets.
3. Deploy the backend worker code with `EMAIL_RECEIPT_WORKER_ENABLED` unset; the WhatsApp worker must remain online.
4. Run controlled tests using a dedicated test company and fictitious PDFs only. Do not use customer receipts for tests.
5. Verify webhook signature, tenant routing, private Storage, queue insertion, retry/backoff, idempotency, quota and in-app notifications.
6. Enable `EMAIL_RECEIPT_WORKER_ENABLED=true` only after all controlled tests pass and the operator explicitly authorizes activation.
7. Activate inbound addresses for real companies only after the worker is live and the panel permissions have been verified.

No paid Supabase staging branch is required for this rollout. The worker remains disabled until the controlled production tests are complete.
