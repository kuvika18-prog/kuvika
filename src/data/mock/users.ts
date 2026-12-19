import type { Accountant, Company, User } from "@/types";

/** Contas de demonstração. Não existem credenciais reais nesta aplicação. */
export const DEMO_USERS: User[] = [
  {
    id: "usr-demo-empresa",
    fullName: "Pedro António",
    email: "empresa@kuvika.ao",
    phone: "+244 923 000 100",
    roles: ["empresa", "contabilista"],
    professionalName: "Pedro António",
    office: "Santos & Associados — Contabilidade",
  },
  {
    id: "usr-demo-contabilista",
    fullName: "Maria dos Santos",
    email: "contabilista@kuvika.ao",
    phone: "+244 924 000 200",
    roles: ["contabilista", "empresa"],
    professionalName: "Maria dos Santos",
    office: "Santos & Associados — Contabilidade",
  },
];

export const DEFAULT_COMPANY: Company = {
  id: "emp-kamba",
  tradeName: "Restaurante Kamba",
  nif: "5417089234",
  email: "geral@restaurantekamba.ao",
  phone: "+244 923 000 100",
  province: "Luanda",
  municipality: "Maianga",
  address: "Rua da Missão, n.º 42",
  sector: "Restauração",
};

export const DEMO_ACCOUNTANT: Accountant = {
  id: "ctb-82941",
  professionalName: "Maria dos Santos",
  phone: "+244 924 000 200",
  office: "Santos & Associados — Contabilidade",
  referralCode: "KUV-CTB-82941",
};
