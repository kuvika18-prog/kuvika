# Kuvika — Fase 1: auditoria final e preparação inbound email

Data: 23-12-2026  
Projecto Supabase: `kuvika`  
Estado: código preparado em branches; **nenhuma migração foi aplicada à produção**.

## Esquema de produção confirmado

- PostgreSQL 17.12; projecto `ACTIVE_HEALTHY`.
- 51 migrações registadas; última: `20261222155326_fix_retryable_reservations`.
- `public.receipts` já tem os campos forenses, hash SHA-256, metadados bancários, categoria, aprovação, reconciliação e `source`.
- O CHECK actual de `receipts.source` aceita `whatsapp` e `manual_upload`; o SQL final acrescenta `email` e expõe `source_channel` como coluna gerada a partir de `source`, evitando divergência entre os dois campos.
- O CHECK actual de `receipts.status` aceita `pendente`, `em_analise`, `confirmado`, `suspeito`, `fraude`, `rejeitado`; o SQL final acrescenta `duplicate` e `quota_exceeded`.
- A fila `private.receipt_processing_jobs` é específica de WhatsApp. O SQL final **não altera a fila nem as RPCs WhatsApp**: cria `private.email_receipt_processing_jobs` e RPCs próprias para e-mail.
- O worker Node actual usa `filterBankPdf`, `parseAngolaBankReceipt` e `auditReceipt`; o novo worker reutiliza estes mesmos componentes.
- O bucket `kuvika-receipts` é privado. O serviço usa `service_role` no servidor; os utilizadores obtêm acesso por RLS e URLs assinadas.
- `device_notifications` já existe e o sino do painel consultava apenas `system_notifications`. O branch frontend passa a consultar também `device_notifications`, escutar Realtime e abrir o comprovativo pelo seu `receipt_id`.

## Quota de e-mail independente

Valores actuais observados em `planos.max_receipts`:

- Trial: 20.
- Básico: 150.
- Pro: 500.
- Premium: ilimitado.

O SQL final cria `max_email_receipts` e define o inbound Pro em **1.000 comprovativos por período**, conforme a regra de negócio pedida. O contador `email_receipt_usage` é separado de `receipt_usage` e `credits_used`; o worker não chama a reserva WhatsApp. Trial continua sujeito ao limite e validade dos créditos da subscrição, mas usa contador separado para e-mail.

Comprovativos que excedem a quota são persistidos com `status='quota_exceeded'`, mantêm o PDF e a auditoria, e podem ser libertados após upgrade através de `release_quota_exceeded_email_receipts(company_id, limit)`.

## Duplicidade e idempotência

- `inbound_email_logs.email_id` é único por mensagem Resend.
- `inbound_email_attachments(email_id, attachment_id)` é único por anexo.
- `receipts(company_id, email_message_id, email_attachment_id)` é único por comprovativo inbound.
- A fila usa identidade por empresa + email_id + attachment_id.
- A persistência transaccional serializa SHA-256 e banco/referência com advisory locks.
- Um duplicado é persistido como `duplicate`; os outros anexos continuam.
- Falhas são isoladas por anexo e usam backoff/retry no worker.

## Notificações internas

O SQL final estende a tabela existente `device_notifications`, incluindo o tipo `duplicate`, e actualiza o trigger de estado da receipt. A inserção da receipt e da notificação ocorre na mesma transacção do banco. O sino do painel recebe actualizações Realtime, distingue verde/vermelho/amarelo e abre o `ReceiptDrawer`.

**Não existe chamada a `resend.emails.send()` no webhook nem no worker.** Não são enviadas respostas automáticas por comprovativo.

## Ficheiros finais

- SQL: `docs/database/drafts/20261223_inbound_email_phase1_final.sql`
- Edge Function: `supabase/functions/resend-inbound-webhook/index.ts`
- Deploy/secrets: `docs/database/drafts/20261223_resend_inbound_webhook_deploy.md`
- Checklist: `docs/database/drafts/20261223_inbound_email_phase1_validation_checklist.md`
- Worker: `kuvika-baiyler-whapp/src/queue/emailReceiptWorker.ts`
- Instruções worker: `kuvika-baiyler-whapp/docs/inbound-email-worker.md`

## Validação ainda obrigatória

O backend CI passou em Typecheck, Build e Parser tests. A migração SQL ainda não foi executada num staging, a Edge Function ainda não foi implantada e o frontend não tem uma execução de build CI registada nesta branch. Por isso, o código está preparado para validação em staging, mas a Fase 1 só pode ser considerada fechada após todos os testes do checklist passarem.

## Segurança e produção

- Não alterar nem substituir `kursinha-webhook` ou `dispatch-device-notification`.
- Não activar o worker até o SQL e a Edge Function estarem implantados.
- Não tornar o bucket público.
- Não colocar API keys, service-role keys ou webhook secrets no Git.
- Não aplicar esta migração directamente na produção sem validar staging.
