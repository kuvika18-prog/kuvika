# Kuvika — roteiro controlado de reconexão WhatsApp e recepção por e-mail

Este roteiro deve ser executado por fases. Não activar o worker de e-mail nem a libertação global antes da autorização final.

## Fase 1 — recuperar a ligação WhatsApp da Nelta Mol

Pré-condições confirmadas:
- Serviço Railway principal `accurate-purpose / production / kuvika-baiyler-whapp` online.
- Plano da Nelta Mol Premium e subscrição activa.
- Credenciais WhatsApp persistidas em `whatsapp_auth_state`.
- Permissão `service_role SELECT public.profiles` corrigida.
- Trigger de limite WhatsApp corrigido para não contar a própria linha durante UPSERT/reconexão.

Passos:
1. Entrar no Kuvika com uma conta proprietária/gestora ou Super Admin autorizada.
2. Abrir a empresa Nelta Mol e a secção WhatsApp.
3. Carregar uma vez em **Conectar / Reconectar**.
4. Se aparecer QR Code, abrir WhatsApp no telefone → Dispositivos associados → Associar dispositivo e ler o QR.
5. Aguardar o estado **Conectado** e confirmar que o número é apresentado.
6. Actualizar a página e confirmar que o estado continua **Conectado**.

Resultado esperado:
- O pedido de reconexão já não devolve erro de permissão em `profiles`.
- O estado é gravado sem `WHATSAPP_NUMBER_LIMIT_REACHED`.
- O estado persiste depois de actualizar a página.

Se falhar:
- Não carregar em Reset, não limpar credenciais e não remover a sessão.
- Guardar a mensagem exacta apresentada e a hora do teste.
- Não enviar tokens, API keys, QR Code ou códigos de emparelhamento em capturas partilhadas.

## Fase 2 — preparar encaminhamento Gmail

O endereço exclusivo da empresa é apresentado no painel Kuvika.

1. No Gmail/Google Workspace, abrir Definições → Ver todas as definições → Encaminhamento e POP/IMAP.
2. Adicionar o endereço Kuvika apresentado no painel.
3. O Google enviará a mensagem de confirmação para esse endereço.
4. Com a integração ainda pausada, o webhook reconhece apenas a mensagem de confirmação Google autenticada e guarda o link temporariamente.
5. Actualizar o painel Kuvika. Se aparecer **Confirmação manual do Google disponível**, verificar o remetente e abrir o link manualmente.
6. Voltar às definições do Gmail, concluir a activação do encaminhamento e guardar as alterações.

Resultado esperado:
- O painel mostra o link Google válido por tempo limitado.
- O servidor não abre nem executa o link.
- A ligação só será considerada operacional depois de recebermos um e-mail de teste após a fase de activação controlada.

## Fase 3 — encaminhamento Outlook / Microsoft 365

1. Abrir Definições → Correio → Encaminhamento.
2. Introduzir o endereço exclusivo Kuvika e guardar.
3. Se a organização bloquear encaminhamento externo, pedir ao administrador Microsoft 365 que autorize a regra.
4. A confirmação é manual; o assistente automático de link nesta versão é específico para Google.

Não enviar PDFs nesta fase: o worker de e-mail permanece desligado.

## Fase 4 — libertação controlada do teste de e-mail

Esta fase só começa depois de:
- PR #32 integrado e publicado no Railway;
- confirmar que o worker usa o classificador partilhado;
- confirmar build e logs do serviço sem erros;
- autorização explícita para libertar o gate global e activar apenas a Nelta Mol;
- configurar `EMAIL_RECEIPT_WORKER_ENABLED=true` no serviço Railway.

A libertação global permite activar integrações elegíveis, mas só a Nelta Mol deverá ser activada para este teste. As outras integrações devem continuar pausadas.

## Fase 5 — testes de documentos PDF fictícios

Usar apenas documentos fictícios de teste, sem dados bancários reais, sem comprovativos de clientes e sem transacções reais.

1. **Comprovativo financeiro sintético válido**
   - Esperado: classificado como `PAYMENT_PROOF`, guardado no bucket privado, auditado pelo motor forense e registado com estado final; consome uma unidade da quota de e-mail se aprovado/rejeitado/duplicado.
2. **Comprovativo sintético com dados forenses inválidos**
   - Esperado: guardado, auditado e registado como rejeitado; consome uma unidade da quota de e-mail.
3. **Factura proforma / orçamento / contrato**
   - Esperado: `NON_FINANCIAL_DOCUMENT`; nenhum objecto permanente no Storage, nenhuma linha em `receipts`, nenhuma quota consumida e apenas contador técnico de ignorados.
4. **PDF corrompido, encriptado ou apenas imagem sem texto legível**
   - Esperado: `INCONCLUSIVE_DOCUMENT`; nenhum objecto permanente no Storage, nenhuma linha em `receipts`, nenhuma quota consumida e contador técnico inconclusivo.
5. **E-mail misto: um comprovativo e uma proforma**
   - Esperado: cada PDF é tratado individualmente; apenas o comprovativo segue para Storage/auditoria/quota. A proforma é ignorada sem travar o outro anexo.

Depois de cada envio:
- Esperar o processamento terminar.
- Verificar histórico de e-mail da Nelta Mol.
- Confirmar o estado individual de cada PDF.
- Confirmar contadores e consumo de quota.
- Confirmar que documentos ignorados/inconclusivos não têm caminho nem objecto no bucket privado.
- Confirmar que comprovativos financeiros aprovados/rejeitados permanecem no Storage privado.
- Confirmar que não foi enviado e-mail automático de resposta.

## Fase 6 — teste WhatsApp com classificador partilhado

Depois de o PR #32 estar publicado no Railway:
1. Enviar à sessão WhatsApp da Nelta Mol um PDF fictício de comprovativo válido.
2. Confirmar o fluxo forense e quota WhatsApp independente.
3. Enviar um PDF fictício não financeiro.
4. Confirmar resposta neutra, sem criar recibo e sem consumir quota.
5. Enviar um PDF fictício inconclusivo.
6. Confirmar resposta neutra, sem criar recibo e sem consumir quota.

## Registo de resultados

Para cada teste, registar: número do teste, hora UTC, resultado esperado, resultado observado, estado do anexo, recibo criado (sim/não), quota antes/depois e observações. Nunca registar API keys, tokens, QR Codes ou links de confirmação completos.
