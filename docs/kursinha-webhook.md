# Integração Kursinha — Kuvika

## Endpoint

`POST https://zthrmxltbntzxtsfkfwj.supabase.co/functions/v1/kursinha-webhook`

A função só deve ser ativada depois de configurar o secret `KURSINHA_WEBHOOK_SECRET` nos secrets das Edge Functions do Supabase e usar exatamente o mesmo secret no painel Kursinha.

## Configuração na Kursinha

- Nome: Kuvika — subscrições
- URL: o endpoint acima
- Eventos: `sale.pending`, `sale.approved`, `sale.cancelled`
- Secret: gerar uma chave aleatória forte e guardar nos secrets do Supabase como `KURSINHA_WEBHOOK_SECRET`
- Timeout: 30.000 ms
- Tentativas: 3 (ou o padrão da plataforma)

## Regras de processamento

- HMAC-SHA256 é validado sobre o corpo bruto, antes do parse JSON.
- A idempotência é `gateway_provider + event_type + saleId`.
- `sale.pending` só regista o pagamento pendente.
- `sale.approved` ativa/renova o plano e sincroniza a empresa.
- `sale.cancelled` cancela a subscrição da venda aprovada associada.
- Um evento válido sem correspondência de plano ou conta é registado como `unmatched` e não concede acesso.
- O produto deve ser mapeado em `planos.kursinha_product_id` após obter o `product.id` real do primeiro payload de teste. Como alternativa, o backend só usa correspondência por valor quando existe exatamente um plano empresarial com esse preço e checkout configurado.

## IDs dos checkouts

- Básico: `https://pay.kursinha.com/c/6b27d37e3cefb185a3fa6d8c` — 9.000 Kz/mês
- Pro: `https://pay.kursinha.com/c/6b27e646d4192df6561f5b33` — 26.000 Kz/mês
- Premium: `https://pay.kursinha.com/c/6b27e76f3cefb185a3fa6dc2` — 60.000 Kz/mês

A Kursinha documenta `product.id`, `product.price`, `buyer.email`, `saleId` e `payment.transactionId` no payload. Não documenta `offer_code`; esse campo é preenchido internamente a partir do código do plano Kuvika.
