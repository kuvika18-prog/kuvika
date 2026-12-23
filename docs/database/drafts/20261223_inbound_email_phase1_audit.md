# Kuvika — Fase 1: auditoria e preparação de migração inbound email

Data da auditoria: 2026-12-23  
Projecto Supabase: `kuvika` (`zthrmxltbntzxtsfkfwj`)  
Estado: **rascunho preparado; nenhuma alteração aplicada à base de dados de produção**.

## Estado confirmado

- PostgreSQL 17.12; projecto `ACTIVE_HEALTHY`.
- Histórico de migrações: 51 entradas; a mais recente observada é `20261222155326_fix_retryable_reservations`.
- `public.companies`, `public.receipts`, `public.receipt_categories` e `public.accountant_clients` já existem e têm RLS activa.
- `public.receipts.source` é obrigatório, default `whatsapp`, e o CHECK actual aceita apenas `whatsapp` e `manual_upload`.
- `public.receipts` já tem `whatsapp_message_id`, `file_path`, `file_sha256`, `fraud_score`, `sinais_auditoria`, `certificado_auditoria`, `category_id`, estados de aprovação e conciliação.
- A fila `private.receipt_processing_jobs` tem 9 registos observados: 8 concluídos e 1 em dead-letter. Tem unicidade por `(company_id, whatsapp_message_id)`, campos WhatsApp obrigatórios e RPCs de enqueue/claim/complete/fail.
- O worker actual chama `claim_receipt_processing_job` e assume `whatsapp_message_id`, `remote_jid` e envio de resposta WhatsApp.
- A publicação `supabase_realtime` já inclui `public.receipts`; não é necessário alterar a publicação nesta fase.
- O bucket `kuvika-receipts` já tem políticas de acesso por empresa e contabilista. O inbound deve usar credenciais server-side e paths segregados por empresa; não alterar políticas existentes sem uma necessidade comprovada.
- Edge Functions activas observadas: `kursinha-webhook` e `dispatch-device-notification`. Não foram alteradas.

## Decisões de compatibilidade

1. **Não reutilizar a fila sem isolamento por canal.** Acrescentar `source_channel` e `source_message_id`; manter os identificadores WhatsApp legados e torná-los opcionais apenas para os novos registos email.
2. Manter a assinatura da RPC `enqueue_receipt_processing_job`; a sua implementação passa a marcar explicitamente `source_channel='whatsapp'`.
3. Restringir `claim_receipt_processing_job` a WhatsApp. Adicionar `enqueue_email_receipt_processing_job` e `claim_email_receipt_processing_job`, acessíveis apenas a `service_role`.
4. Manter as RPCs de conclusão e falha partilhadas; não alterar a estratégia de lease, retry ou dead-letter nesta fase.
5. Alargar `receipts.source` para aceitar `email`, sem renomear a coluna nem mexer nos dados existentes. Adicionar `email_message_id`, `sender_email` e `email_subject`, com índice de idempotência por empresa.
6. Guardar configuração de inbound numa tabela própria `public.company_email_integrations`, em vez de acrescentar campos editáveis a `companies`. Os clientes autenticados apenas lêem a configuração da sua empresa; endereço e estado são escritos pelo backend. A categoria padrão é alterada por RPC com validação de pertença à empresa.
7. Guardar logs de webhook em `private.inbound_email_logs`, sem corpo bruto do email, tokens ou conteúdo de autenticação. A tabela é server-only.
8. Não alterar RLS de `receipts`, políticas de Storage, publicação Realtime, billing ou Edge Functions existentes nesta fase.

## Riscos identificados

### Bloqueador de desenho do worker

O worker actual processa exclusivamente WhatsApp. Inserir jobs de email antes de filtrar a função de claim pode fazer o worker WhatsApp reclamar jobs que não consegue processar. O rascunho resolve isto filtrando a claim actual para `whatsapp` e criando uma claim exclusiva para `email`.

### Reserva de utilização / billing

O WhatsApp reserva e liberta validações através de `kuvika_reserve_company_validation` e `kuvika_release_company_validation`, usando `whatsapp_message_id`. Não se deve chamar essas funções com IDs de email sem extensão deliberada do modelo de billing. A regra de quota para email precisa de decisão explícita antes da Fase 2; o rascunho não altera billing.

### Segurança RLS em private

O advisor do Supabase sinaliza `private.subscription_validation_events` com RLS desactivada. A verificação de privilégios mostrou que `anon` e `authenticated` não têm SELECT directo, enquanto as funções internas SECURITY DEFINER acedem à tabela. É uma lacuna de defesa em profundidade; não activar RLS sem mapear todas as funções e políticas necessárias. O rascunho não toca nessa tabela.

### Reprocessamento e idempotência

O ID da mensagem do fornecedor deve ser preservado e usado na chave única. Cada anexo precisa de um identificador determinístico adicional ou de uma política clara de um comprovativo por mensagem; a decisão deve ser tomada antes de aceitar múltiplos PDFs na mesma mensagem.

### Ficheiros e armazenamento

Os PDFs devem ser guardados no bucket privado `kuvika-receipts`, com paths próprios por empresa e canal. Não tornar o bucket público nem alargar políticas de Storage para o webhook.

## Conteúdo do rascunho SQL

O ficheiro `20261223_inbound_email_foundation.sql` contém apenas DDL e RPCs propostos. Foi escrito como proposta de migração, não como migration já registada no Supabase. **Não executar antes de rever a integração do worker, quota/billing, testes de RLS e fluxo de múltiplos anexos.**

## Fora do âmbito da Fase 1

- Aplicar migrações na produção.
- Criar/deployar Edge Function de webhook.
- Alterar o worker Node/WhatsApp.
- Alterar UI ou portal do contabilista.
- Configurar Resend, SMTP ou DNS.
- Enviar emails ou alterar templates transaccionais.
