# Kuvika — Checklist de validação da Fase 1 (Inbound Email)

**O utilizador optou por não criar staging devido ao custo.** A migração foi aplicada directamente na produção de forma transaccional. Executar esta checklist antes de activar o worker e antes de aceitar tráfego real.

## A. Migração e integridade

- [x] Aplicar a migração transaccional na produção e confirmar o registo em `supabase_migrations.schema_migrations`.
- [ ] Confirmar criação de `company_email_integrations`, `inbound_email_logs`, `inbound_email_attachments`, `private.email_receipt_processing_jobs` e `private.email_validation_events`.
- [ ] Confirmar que `receipts.source` aceita `email`, que `source_channel` reflecte automaticamente `email`, e que os estados `duplicate` e `quota_exceeded` são aceites.
- [x] Confirmar que a fila WhatsApp original e as RPCs existentes continuam presentes; validar também o arranque do worker WhatsApp nos logs Railway.
- [ ] Confirmar que `device_notifications.type` aceita `approved`, `rejected` e `duplicate`.
- [x] Confirmar a publicação `supabase_realtime` com `device_notifications` e `inbound_email_logs`.

## B. Segurança e RLS

- [ ] Utilizador da Empresa A não consegue consultar logs, configurações ou comprovativos da Empresa B.
- [ ] Utilizador autenticado não consegue inserir/alterar directamente a configuração inbound ou os logs.
- [ ] Contabilista não consegue consultar `inbound_email_logs` nem anexos em processamento.
- [ ] Contabilista activo consegue consultar comprovativos confirmados da empresa vinculada.
- [ ] Contabilista não consegue descarregar comprovativos `duplicate`, `quota_exceeded`, `fraude` ou `rejeitado`.
- [ ] URL assinada expira e não torna o bucket público.
- [ ] `anon` não consegue consultar notificações, comprovativos ou logs.
- [ ] `service_role` consegue operar nas tabelas/RPCs e no bucket privado.

## C. Resend webhook

- [ ] Webhook `email.received` com assinatura válida é aceite.
- [ ] Assinatura inválida devolve HTTP 401.
- [ ] Timestamp fora da janela de 5 minutos é rejeitado.
- [ ] Email sem endereço inbound activo é registado como rejeitado, sem associar a uma empresa errada.
- [ ] O mesmo `email_id` reenviado não cria logs/jobs/receipts duplicados.
- [ ] O webhook não chama `resend.emails.send()` e não envia respostas automáticas.

## D. Múltiplos PDFs e isolamento de falhas

- [ ] Um email com 3 PDFs cria 3 registos de anexo, 3 paths diferentes e 3 jobs.
- [ ] Cada path fica sob `<company_id>/email-inbox/<email_id>/...` no bucket privado.
- [ ] Anexos que não sejam exactamente `application/pdf` são ignorados.
- [ ] Um PDF corrompido fica `failed`, com mensagem clara, sem impedir os outros PDFs.
- [ ] Um PDF bancário ilegível/rejeitado fica registado como rejeitado, quando o parser consegue abrir o PDF.
- [ ] `inbound_email_logs` reflecte PDF encontrados, aprovados, rejeitados, duplicados, quota excedida e falhados.
- [ ] O retry usa backoff, não apaga ficheiros e não cria segunda receipt.
- [ ] Um job dead pode ser reactivado por replay do evento Resend.

## E. Duplicidade bancária e quota

- [ ] Mesmo SHA-256 já existente é marcado `duplicate`.
- [ ] Mesmo banco + referência já existente é marcado `duplicate`.
- [ ] Num email com vários PDFs, o duplicado não interrompe os outros anexos.
- [ ] Repetição do mesmo job não incrementa `email_receipt_usage` duas vezes.
- [ ] Consumo de email não chama `kuvika_reserve_company_validation` nem altera `receipt_usage`/ `credits_used` do WhatsApp.
- [ ] Plano Pro recebe limite inbound de email de 1.000 comprovativos por período; o limite WhatsApp actual permanece independente.
- [ ] Ao atingir o limite, receipt fica `quota_exceeded`, o PDF permanece no Storage e o contador não aumenta.
- [ ] Após upgrade, `release_quota_exceeded_email_receipts(company_id, limit)` liberta apenas os itens cobertos pela nova quota e actualiza logs/notificações.

## F. Notificações internas e painel

- [ ] Receipt aprovado cria `device_notifications.type='approved'` (badge verde).
- [ ] Receipt rejeitado/adulterado cria `device_notifications.type='rejected'` (badge vermelho).
- [ ] Receipt duplicado cria `device_notifications.type='duplicate'` (badge amarelo).
- [ ] Notificações são visíveis apenas ao utilizador destinatário.
- [ ] O sino actualiza por Realtime sem refresh manual.
- [ ] Clicar numa notificação abre o `ReceiptDrawer` do comprovativo correcto.
- [ ] Marcar como lida actualiza `device_notifications.read_at`.
- [ ] Nenhum email é enviado para aprovado, rejeitado, fraude, duplicado ou quota excedida.

## G. Regressão WhatsApp e rollout

- [ ] Executar os testes existentes do parser e auditoria WhatsApp.
- [ ] Receber e processar um comprovativo WhatsApp de teste, confirmando reserva, auditoria, persistência e resposta existentes.
- [x] Confirmar que o worker inbound foi publicado na Railway com a flag ausente e permanece desactivado.
- [ ] Executar os testes controlados com empresa de teste e PDFs fictícios directamente na produção, sem dados de clientes.
- [ ] Activar `EMAIL_RECEIPT_WORKER_ENABLED=true` apenas depois dos testes controlados e da confirmação do utilizador.
- [ ] Não activar a recepção de empresas reais antes de o worker e os testes passarem.

## Limites de plano confirmados no esquema actual

- Trial: 20 inbound no período total de trial; WhatsApp mantém a sua quota independente de 20.
- Básico: 150 inbound; WhatsApp mantém 150.
- Pro: 1.000 inbound; WhatsApp mantém 500.
- Premium: ilimitado (`NULL`) em ambos.
- Arranque e Enterprise: excluídos da quota inbound (0); registos comerciais históricos não foram apagados.
