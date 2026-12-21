import type { BankCode, PaymentMethod } from "@/types";

export interface BankInfo {
  code: BankCode;
  name: string;
  short: string;
  channel: string;
  method: PaymentMethod;
}

export const BANKS: Record<BankCode, BankInfo> = {
  BAI: {
    code: "BAI",
    name: "Banco Angolano de Investimentos",
    short: "BAI",
    channel: "BAI Directo",
    method: "transferencia",
  },
  BFA: {
    code: "BFA",
    name: "Banco de Fomento Angola",
    short: "BFA",
    channel: "BFA Net",
    method: "transferencia",
  },
  ATL: {
    code: "ATL",
    name: "Banco Millennium Atlântico",
    short: "Atlântico",
    channel: "Banco Atlântico",
    method: "transferencia",
  },
  BIC: {
    code: "BIC",
    name: "Banco BIC",
    short: "BIC",
    channel: "BIC Net",
    method: "transferencia",
  },
  MCX: {
    code: "MCX",
    name: "Multicaixa Express",
    short: "Multicaixa Express",
    channel: "Multicaixa Express",
    method: "multicaixa_express",
  },
  OUTRO: {
    code: "OUTRO",
    name: "Outro banco",
    short: "Outro",
    channel: "Outro canal",
    method: "transferencia",
  },
};

export const BANK_CODES: BankCode[] = ["BAI", "BFA", "ATL", "BIC", "MCX", "OUTRO"];

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  transferencia: "Transferência bancária",
  multicaixa_express: "Multicaixa Express",
  deposito: "Depósito",
  outro: "Outro",
};

export const ACCOUNT_BANK_OPTIONS = ["BAI", "BFA", "Banco Millennium Atlântico", "BIC", "Outros"];

export const PROVINCES = [
  "Luanda",
  "Benguela",
  "Huambo",
  "Huíla",
  "Cabinda",
  "Malanje",
  "Namibe",
  "Bié",
  "Cuanza Sul",
  "Uíge",
  "Zaire",
  "Lunda Norte",
  "Lunda Sul",
  "Moxico",
  "Cunene",
  "Cuando Cubango",
  "Bengo",
  "Cuanza Norte",
];

export const BUSINESS_TYPES = [
  "Restauração",
  "Saúde",
  "Distribuição",
  "Comércio a retalho",
  "Construção",
  "Serviços",
  "Outro",
];
