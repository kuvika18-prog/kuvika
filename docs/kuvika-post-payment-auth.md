# Activação pós-pagamento e e-mails Kuvika

## URLs
- Entrega Kursinha: https://kuvika.online/ativar-acesso
- Definição de senha: https://kuvika.online/definir-senha
- Painel empresa: https://kuvika.online/app/dashboard (rota real actual do projecto)

## URLs de redireccionamento Supabase
No Dashboard Supabase > Authentication > URL Configuration:
- Site URL: `https://kuvika.online`
- Redirect URLs: `https://kuvika.online/definir-senha`, `https://kuvika.online/ativar-acesso`, `https://kuvika.online/login`, `https://kuvika.online/dashboard`, `https://kuvika.online/app/dashboard` e `https://kuvika.online/accountant`.

## Secrets das Edge Functions
Configurar no Supabase, sem os partilhar no GitHub ou no chat:
- `KURSINHA_WEBHOOK_SECRET`: o mesmo valor configurado na Kursinha.
- `RESEND_API_KEY`: chave privada da conta Resend.
- `EMAIL_FROM`: remetente verificado, por exemplo `Kuvika <notificacoes@kuvika.online>`.
- `KUVIKA_WHATSAPP_API_URL`: URL base do backend Railway Baileys.
- `KUVIKA_INTERNAL_API_TOKEN`: token interno partilhado apenas entre a Edge Function e o backend Railway.

O domínio kuvika.online deve ser verificado no Resend (SPF, DKIM e, recomendado, DMARC). O webhook mantém a validação HMAC-SHA256 do corpo bruto.

## E-mails
O webhook envia um e-mail transaccional personalizado conforme o plano comprado:
1. Básico — confirmação do plano Básico.
2. Pro — confirmação do plano Pro.
3. Premium — confirmação do plano Premium.
4. Gabinete Pro — confirmação do plano de contabilista.

Para uma conta criada pelo webhook, o CTA contém o link mágico individual para `/definir-senha`. Para uma conta já existente, o CTA encaminha para `/login`.

O quinto e-mail (boas-vindas/confirmar endereço do registo gratuito) continua a ser enviado pelo Supabase Auth no fluxo `signUp`. Personalizar no Dashboard Supabase > Authentication > Email Templates > Confirm signup. Manter o placeholder de confirmação Supabase e definir o redirect permitido para `https://kuvika.online/login`. Não substituir o URL de confirmação por um link estático.

## Reenvio
Na página `/ativar-acesso`, o botão usa `signInWithOtp` com `shouldCreateUser: false`, evitando criar contas a partir de endereços arbitrários. O Supabase aplica as suas protecções de envio; manter rate limits activos.

## Segurança
- O flag `profiles.needs_password_setup` é controlado no servidor.
- A função `kuvika_complete_password_setup()` só limpa o flag se existir uma password Auth gravada.
- O service role só existe nos secrets das Edge Functions.
- Não testar com pagamentos reais sem validar primeiro um payload de sandbox e o mapeamento do product ID.
