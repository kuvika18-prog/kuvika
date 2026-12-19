import type { TemplateKey } from "@/types";

export const DEFAULT_TEMPLATES: Record<TemplateKey, string> = {
  rececao: `Olá! Recebemos o seu comprovativo de pagamento.

O Kuvika está a analisar as informações da transação.

Assim que a verificação estiver concluída, receberá uma confirmação.

Obrigado pela preferência!`,
  confirmacao: `Olá! O seu pagamento foi confirmado.

Já pode levantar o seu pedido ou aguardar a entrega.

Obrigado pela preferência!`,
  pendente: `Olá! O seu comprovativo foi recebido, mas o pagamento ainda não consta no nosso extrato bancário.

Voltaremos a contactá-lo assim que o movimento for identificado.`,
  suspeito: `Olá! Não foi possível validar o comprovativo enviado.

Por favor, contacte a nossa equipa ou envie um novo comprovativo emitido pelo seu banco.`,
};

export const TEMPLATE_LABELS: Record<TemplateKey, { title: string; description: string }> = {
  rececao: {
    title: "Receção do comprovativo",
    description: "Enviada assim que o cliente envia um comprovativo.",
  },
  confirmacao: {
    title: "Confirmação automática",
    description: "Enviada quando o pagamento é confirmado.",
  },
  pendente: {
    title: "Pagamento pendente",
    description: "Enviada quando o movimento ainda não consta no extrato.",
  },
  suspeito: {
    title: "Comprovativo suspeito",
    description: "Enviada quando o comprovativo não pôde ser validado.",
  },
};
