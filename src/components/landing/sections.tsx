import { Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Calculator,
  CloudCog,
  FileSearch,
  FileSpreadsheet,
  FolderSync,
  Landmark,
  Lock,
  type LucideIcon,
  MessageCircle,
  MousePointerClick,
  Percent,
  Receipt,
  ScanSearch,
  Scale,
  ShieldCheck,
  Store,
  TrafficCone,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { cn } from "@/lib/utils";

const EASE = [0.22, 1, 0.36, 1] as const;

/** Entrada suave quando o bloco chega ao ecrã. */
export function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -80px 0px" }}
      transition={{ duration: 0.6, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

function Eyebrow({ children, onDark }: { children: ReactNode; onDark?: boolean }) {
  return (
    <p
      className={cn(
        "text-[0.6875rem] font-semibold uppercase tracking-[0.16em]",
        onDark ? "text-success" : "text-brand",
      )}
    >
      {children}
    </p>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <Reveal className="mx-auto max-w-3xl text-center">
      {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
      <h2 className={cn("text-balance text-3xl font-semibold leading-tight tracking-[-0.02em] text-foreground sm:text-4xl", eyebrow && "mt-3")}>
        {title}
      </h2>
      {subtitle && <p className="mt-4 text-pretty text-base leading-7 text-muted-foreground">{subtitle}</p>}
    </Reveal>
  );
}

function IconTile({ icon: Icon, onDark }: { icon: LucideIcon; onDark?: boolean }) {
  return (
    <span
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-xl",
        onDark ? "bg-success/15 text-success" : "bg-brand text-primary-foreground",
      )}
    >
      <Icon className="size-5" aria-hidden />
    </span>
  );
}

/* ---------- Secção 2: a dor ---------- */

const PAINS: { icon: LucideIcon; tag: string; title: string; items: { title: string; text: string }[] }[] = [
  {
    icon: Store,
    tag: "O Balcão",
    title: "Para quem vende todos os dias",
    items: [
      {
        title: "O golpe do PDF editado na hora da pressa",
        text: "O cliente manda o comprovativo no WhatsApp, o motoboy já está à porta para sair com a mercadoria e o vendedor olha rápido para o ecrã. Horas depois, o dinheiro nunca cai — o PDF era uma montagem perfeita.",
      },
      {
        title: "O mesmo comprovativo usado duas vezes",
        text: "Com dezenas de mensagens a chegar ao mesmo tempo, clientes mal-intencionados reenviam um comprovativo de ontem (ou mandam para dois vendedores diferentes) e levam produtos em dobro sem ninguém notar.",
      },
      {
        title: "A armadilha dos bancos diferentes (BAI → BFA / Atlântico)",
        text: "Sem saber distinguir na hora o que é transferência imediata do que exige compensação interbancária, a equipa libera pedidos antes do tempo — ou bloqueia clientes honestos por falta de clareza.",
      },
    ],
  },
  {
    icon: Calculator,
    tag: "O Escritório",
    title: "Para quem assina e responde pela contabilidade",
    items: [
      {
        title: "O interrogatório mensal no WhatsApp do cliente",
        text: "Chega o dia do fecho e o cliente manda 80 PDFs soltos sem NIF, sem fatura vinculada e sem dizer o que foi vendido. O contabilista perde dias inteiros a ligar: \"Chefe, estes 120.000 Kz do dia 14 foram venda de produto ou serviço?\".",
      },
      {
        title: "O risco oculto da Retenção de 6,5% (Imposto Industrial)",
        text: "Misturar vendas de mercadorias com prestações de serviços numa folha de cálculo manual faz escapar retenções provisórias obrigatórias — deixando a empresa exposta a coimas e notificações da AGT.",
      },
      {
        title: "Digitação manual repetitiva para o Primavera ou Sage",
        text: "Passar horas a abrir PDF por PDF, conferir IBANs, procurar a conta certa do PGC e digitar tudo à mão no Excel antes de importar para o ERP, sabendo que um único zero errado estraga a reconciliação bancária.",
      },
    ],
  },
];

export function PainSection() {
  return (
    <section className="px-5 md:px-8">
      <div className="mx-auto max-w-7xl rounded-[2rem] border border-border bg-secondary px-5 py-14 sm:px-10 lg:py-20">
        <SectionHeading
          eyebrow="O custo invisível do processo manual"
          title="O WhatsApp virou o seu caixa, mas o fecho do mês virou um campo minado."
          subtitle="Seja no balcão da loja ou na mesa do escritório de contabilidade, confiar na conferência manual de PDFs está a custar dinheiro, horas perdidas e risco fiscal."
        />
        <div className="mt-12 grid gap-6 lg:grid-cols-2">
          {PAINS.map((block, i) => (
            <Reveal key={block.tag} delay={i * 0.1}>
              <motion.article
                className="h-full rounded-2xl border border-border bg-card p-6 shadow-card sm:p-8"
                whileHover={{ y: -4 }}
                transition={{ duration: 0.3, ease: EASE }}
              >
                <div className="flex items-center gap-4">
                  <IconTile icon={block.icon} />
                  <div className="min-w-0">
                    <Eyebrow>{block.tag}</Eyebrow>
                    <h3 className="mt-1 text-lg font-semibold tracking-tight text-foreground">{block.title}</h3>
                  </div>
                </div>
                <ol className="mt-7 space-y-6">
                  {block.items.map((item, n) => (
                    <li key={item.title} className="grid grid-cols-[auto_minmax(0,1fr)] gap-4">
                      <span className="tnum grid size-7 place-items-center rounded-full bg-danger-soft text-xs font-semibold text-danger-strong">
                        {n + 1}
                      </span>
                      <div>
                        <p className="text-sm font-semibold leading-6 text-foreground">{item.title}</p>
                        <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{item.text}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </motion.article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------- Secção 3: como funciona ---------- */

const STEPS: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: MessageCircle,
    title: "Receba no WhatsApp",
    text: "O seu cliente envia o comprovativo em PDF normalmente no número conectado da sua empresa.",
  },
  {
    icon: ScanSearch,
    title: "Auditoria Instantânea",
    text: "A Kuvika analisa a integridade do documento, identifica se é mesmo banco ou compensação interbancária e bloqueia tentativas de fraude.",
  },
  {
    icon: FolderSync,
    title: "Classificação e Envio ao Contabilista",
    text: "Com um toque, define-se se é Produto, Serviço ou Adiantamento, e tudo chega organizado no portal do seu contabilista.",
  },
];

export function HowItWorksSection() {
  return (
    <section id="como-funciona" className="mx-auto max-w-7xl scroll-mt-8 px-5 py-20 md:px-8 lg:py-28">
      <SectionHeading eyebrow="Como funciona" title="Do envio no WhatsApp ao fecho contábil em 3 passos automáticos." />
      <ol className="relative mt-14 grid gap-12 md:grid-cols-3 md:gap-8">
        <span aria-hidden className="absolute inset-x-[16.6%] top-9 hidden border-t border-dashed border-border md:block" />
        {STEPS.map((step, i) => (
          <li key={step.title}>
            <Reveal delay={i * 0.12} className="relative flex flex-col items-center text-center">
              <span className="grid size-18 place-items-center rounded-full border border-border bg-card text-brand shadow-float">
                <step.icon className="size-7" aria-hidden />
              </span>
              <div className="mt-6 flex items-center gap-2.5">
                <span className="tnum grid size-6 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                  {i + 1}
                </span>
                <h3 className="text-base font-semibold tracking-tight text-foreground">{step.title}</h3>
              </div>
              <p className="mt-3 max-w-xs text-sm leading-6 text-muted-foreground">{step.text}</p>
            </Reveal>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ---------- Secção 4: duplo valor ---------- */

type Feature = { icon: LucideIcon; title: string; text: string };

const COMPANY_FEATURES: Feature[] = [
  {
    icon: ShieldCheck,
    title: "Escudo Anti-Fraude no WhatsApp",
    text: "Validação forense automática da estrutura do PDF bancário antes de liberar qualquer entrega ou serviço.",
  },
  {
    icon: TrafficCone,
    title: "Semáforo de Compensação Interbancária",
    text: "Identificação imediata de transferências do mesmo banco (confirmação na hora) versus bancos diferentes (alerta claro do prazo bancário de compensação).",
  },
  {
    icon: MousePointerClick,
    title: "Categorização em 1 Clique (Sem Termos Técnicos)",
    text: "O vendedor ou gestor apenas escolhe se o pagamento é Venda de Mercadoria, Prestação de Serviço ou Adiantamento — sem precisar entender códigos do PGC.",
  },
  {
    icon: CloudCog,
    title: "Histórico Auditável na Nuvem",
    text: "Todos os comprovativos ficam salvos com ID único e vínculo ao cliente, mesmo que o telemóvel da loja seja trocado ou formatado.",
  },
];

const ACCOUNTANT_FEATURES: Feature[] = [
  {
    icon: Landmark,
    title: "Mapeamento Automático de IBANs para o PGC",
    text: "Associe cada conta bancária da empresa à respetiva conta do Plano Geral de Contabilidade (ex: Classe 43) e automatize a classificação via Motor de Regras PGC.",
  },
  {
    icon: Percent,
    title: "Apuramento Automático da Retenção de 6,5%",
    text: "O sistema separa automaticamente vendas de serviços e calcula a retenção provisória do Imposto Industrial com alertas de prazos legais da AGT.",
  },
  {
    icon: FileSpreadsheet,
    title: "Planilha Viva Estilo Excel + Cruzamento de Extrato",
    text: "Visualize todos os recebimentos numa tabela contábil com totais calculados ao vivo, cruze com o extrato bancário oficial e exporte em CSV/XLSX pronto para Primavera ou Sage.",
  },
  {
    icon: Receipt,
    title: "PDF Original a 1 Clique e Gestão de Pendências",
    text: "Abra o comprovativo original ao lado de cada lançamento para auditoria fiscal e dispare cobranças de NIF ou faturas em falta sem sair do painel.",
  },
];

function ValueCard({
  tag,
  headline,
  features,
  dark,
}: {
  tag: string;
  headline: string;
  features: Feature[];
  dark?: boolean;
}) {
  return (
    <motion.article
      className={cn(
        "h-full rounded-3xl border p-7 shadow-float sm:p-9",
        dark ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-card-foreground",
      )}
      whileHover={{ y: -4 }}
      transition={{ duration: 0.3, ease: EASE }}
    >
      <Eyebrow onDark={dark}>{tag}</Eyebrow>
      <h3 className="mt-3 text-balance text-2xl font-semibold leading-snug tracking-tight">{headline}</h3>
      <ul className="mt-8 space-y-6">
        {features.map((f) => (
          <li key={f.title} className="grid grid-cols-[auto_minmax(0,1fr)] gap-4">
            <IconTile icon={f.icon} onDark={dark} />
            <div>
              <p className="text-sm font-semibold leading-6">{f.title}</p>
              <p className={cn("mt-1 text-sm leading-6", dark ? "text-sidebar-foreground" : "text-muted-foreground")}>
                {f.text}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </motion.article>
  );
}

export function DualValueSection() {
  return (
    <section id="funcionalidades" className="scroll-mt-8 border-y border-border bg-card">
      <div className="mx-auto max-w-7xl px-5 py-20 md:px-8 lg:py-28">
        <SectionHeading
          eyebrow="Ecossistema integrado"
          title="Duas visões conectadas. Zero ruído entre o balcão e a contabilidade."
          subtitle="O empresário opera com simplicidade no dia a dia enquanto o contabilista recebe todos os dados fiscais estruturados em tempo real."
        />
        <div className="mt-12 grid gap-6 lg:grid-cols-2">
          <Reveal>
            <ValueCard
              tag="Painel da Empresa · Operação e Blindagem"
              headline="Venda com segurança total e sem burocracia contábil."
              features={COMPANY_FEATURES}
            />
          </Reveal>
          <Reveal delay={0.1}>
            <ValueCard
              dark
              tag="Portal do Contabilista · Auditoria, PGC e Fecho AGT"
              headline="Receba o movimento do mês classificado e pronto para exportar."
              features={ACCOUNTANT_FEATURES}
            />
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ---------- Secção 5: autoridade ---------- */

const PILLARS: Feature[] = [
  {
    icon: FileSearch,
    title: "Auditoria Forense de Documentos",
    text: "Verificação estrutural de PDFs dos principais bancos nacionais (BAI, BFA, Atlântico, BIC, Sol e Multicaixa Express).",
  },
  {
    icon: Scale,
    title: "Conformidade AGT & PGC",
    text: "Regras fiscais alinhadas aos regimes Geral, Simplificado e de Exclusão de Angola.",
  },
  {
    icon: Lock,
    title: "Privacidade e Rastreabilidade",
    text: "Cada transação recebe um identificador único e fica protegida com criptografia e histórico auditável.",
  },
];

export function AuthoritySection() {
  return (
    <section className="mx-auto max-w-7xl px-5 py-20 md:px-8 lg:py-28">
      <SectionHeading title="Rigor bancário e conformidade fiscal desenhados para o mercado angolano." />
      <div className="mt-12 grid gap-5 md:grid-cols-3">
        {PILLARS.map((p, i) => (
          <Reveal key={p.title} delay={i * 0.1}>
            <motion.article
              className="h-full rounded-2xl border border-border bg-card p-7 shadow-card"
              whileHover={{ y: -4 }}
              transition={{ duration: 0.3, ease: EASE }}
            >
              <IconTile icon={p.icon} />
              <h3 className="mt-5 text-base font-semibold tracking-tight text-foreground">{p.title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{p.text}</p>
            </motion.article>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ---------- Secção 7: FAQ + fecho ---------- */

const FAQ = [
  {
    q: "Preciso instalar algum aplicativo no telemóvel para começar?",
    a: "Não. Basta conectar o WhatsApp da empresa via QR Code no painel e começar a validar imediatamente.",
  },
  {
    q: "O sistema funciona com transferências entre bancos diferentes?",
    a: "Sim. A Kuvika valida a autenticidade do documento e sinaliza automaticamente o prazo de compensação interbancária.",
  },
  {
    q: "O meu contabilista precisa pagar à parte?",
    a: "Não. Você pode vincular o seu contabilista diretamente à sua empresa para ele acessar os relatórios prontos.",
  },
];

export function FaqSection() {
  return (
    <section id="faq" className="mx-auto max-w-3xl scroll-mt-8 px-5 py-20 md:px-8 lg:py-24">
      <SectionHeading eyebrow="FAQ rápido" title="Perguntas frequentes" />
      <Reveal className="mt-10">
        <Accordion type="single" collapsible className="rounded-2xl border border-border bg-card px-6 shadow-card">
          {FAQ.map((item) => (
            <AccordionItem key={item.q} value={item.q} className="last:border-b-0">
              <AccordionTrigger className="py-5 text-left text-base font-semibold text-foreground">
                {item.q}
              </AccordionTrigger>
              <AccordionContent className="text-sm leading-6 text-muted-foreground">{item.a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </Reveal>
    </section>
  );
}

export function FinalBanner() {
  return (
    <section className="px-5 md:px-8">
      <Reveal className="relative mx-auto max-w-7xl overflow-hidden rounded-[2rem] bg-primary px-6 py-14 text-center text-primary-foreground shadow-float sm:px-12 lg:py-20">
        <div aria-hidden className="hero-mesh absolute inset-0 opacity-70" />
        <div className="relative mx-auto max-w-2xl">
          <h2 className="text-balance text-3xl font-semibold leading-tight tracking-[-0.02em] sm:text-4xl">
            Pronto para eliminar comprovativos falsos e organizar a sua empresa?
          </h2>
          <motion.div className="mt-9 inline-block" whileHover={{ y: -2 }} whileTap={{ scale: 0.98 }} transition={{ duration: 0.25, ease: EASE }}>
            <Link
              to="/register"
              className="inline-flex h-14 items-center gap-3 rounded-xl bg-brand px-8 text-base font-semibold text-primary-foreground shadow-brand transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-foreground"
            >
              Começar agora
              <ArrowRight className="size-5" aria-hidden />
            </Link>
          </motion.div>
        </div>
      </Reveal>
    </section>
  );
}
