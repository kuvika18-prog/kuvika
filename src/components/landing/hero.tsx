import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Pause, Play, ShieldAlert, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type Verdict = "autentico" | "fraude";

const SCENARIO_MS = 5600;
const EASE = [0.22, 1, 0.36, 1] as const;

const SCENARIOS: Record<
  Verdict,
  { amount: string; seal: string; status: string; tags: string[]; reference: string }
> = {
  autentico: {
    amount: "250.000,00 Kz",
    seal: "PDF Autêntico • 100% Íntegro",
    status: "Confirmado & Conciliado",
    tags: ["Assinatura Bancária Válida", "Sem Duplicidade", "Pronto para PGC / AGT"],
    reference: "0048217391",
  },
  fraude: {
    amount: "2.500.000,00 Kz",
    seal: "Fraude Bloqueada • PDF Adulterado",
    status: "Aprovação Impedida",
    tags: ["Metadados Inconsistentes", "Aprovação Impedida"],
    reference: "0048217391",
  },
};

/** Luz ambiente e grelha por trás do cabeçalho e da primeira dobra. */
export function HeroBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[56rem] overflow-hidden">
      <div className="hero-mesh absolute inset-0" />
      <div className="hero-grid absolute inset-0" />
      <div className="absolute inset-x-0 bottom-0 h-40 bg-linear-to-b from-transparent to-background" />
    </div>
  );
}

export function Hero() {
  return (
    <section className="mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-10 md:px-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)] lg:gap-10 lg:pb-28 lg:pt-16">
      <div className="relative z-10">
        <p className="inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3.5 py-1.5 text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground shadow-card backdrop-blur-sm">
          <span className="size-1.5 rounded-full bg-brand" aria-hidden />
          AUTOMAÇÃO FINANCEIRA &amp; AUDITORIA • ANGOLA
        </p>
        <h1 className="mt-7 max-w-2xl text-balance text-4xl font-semibold leading-[1.06] tracking-[-0.03em] text-foreground sm:text-5xl xl:text-6xl">
          Valide comprovativos do WhatsApp e feche a contabilidade{" "}
          <span className="text-brand">sem erros.</span>
        </h1>
        <p className="mt-6 max-w-xl text-pretty text-lg leading-8 text-muted-foreground">
          Auditoria automática de PDFs bancários, proteção contra fraudes e conciliação direta com
          PGC e AGT em segundos.
        </p>
        <motion.div
          className="mt-9 inline-block"
          initial="rest"
          animate="rest"
          whileHover="hover"
          whileTap="tap"
          variants={{ rest: { y: 0, scale: 1 }, hover: { y: -2, scale: 1 }, tap: { y: 0, scale: 0.98 } }}
          transition={{ duration: 0.25, ease: EASE }}
        >
          <Link
            to="/register"
            className="inline-flex h-14 items-center gap-3 rounded-xl bg-brand px-8 text-base font-semibold text-primary-foreground shadow-brand transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Começar agora
            <motion.span
              className="inline-flex"
              variants={{ rest: { x: 0 }, hover: { x: 5 }, tap: { x: 2 } }}
              transition={{ duration: 0.25, ease: EASE }}
            >
              <ArrowRight className="size-5" aria-hidden />
            </motion.span>
          </Link>
        </motion.div>
        <p className="mt-6 max-w-xl text-xs leading-5 text-muted-foreground">
          Compatível com BAI, BFA, Atlântico, BIC &amp; Multicaixa Express • Pronto para PGC &amp; AGT
        </p>
      </div>

      <AuditShowcase />
    </section>
  );
}

function AuditShowcase() {
  const [verdict, setVerdict] = useState<Verdict>("autentico");
  const [playing, setPlaying] = useState(false);

  // Decidido depois de montar: o servidor não conhece a preferência de movimento do visitante.
  useEffect(() => {
    setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(
      () => setVerdict((v) => (v === "autentico" ? "fraude" : "autentico")),
      SCENARIO_MS,
    );
    return () => clearInterval(id);
  }, [playing]);

  const fraud = verdict === "fraude";

  return (
    <div className="relative mx-auto w-full max-w-xl lg:max-w-none" aria-label="Demonstração da auditoria de um comprovativo">
      <div
        aria-hidden
        className={cn(
          "absolute -inset-4 -z-10 rounded-[2.5rem] opacity-70 blur-3xl transition-colors duration-700",
          fraud ? "bg-danger/10" : "bg-brand/10",
        )}
      />
      <div className="grid items-center gap-5 sm:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] sm:gap-0">
        <ReceiptCard fraud={fraud} playing={playing} />
        <div className="relative sm:-ml-3 sm:pl-9">
          <Connector fraud={fraud} />
          <VerdictCard verdict={verdict} />
        </div>
      </div>
      <div className="mt-5 flex justify-center sm:justify-end">
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/70 px-3 py-1.5 text-xs font-medium text-muted-foreground backdrop-blur-sm transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {playing ? <Pause className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
          {playing ? "Pausar animação" : "Retomar animação"}
        </button>
      </div>
    </div>
  );
}

function Connector({ fraud }: { fraud: boolean }) {
  return (
    <div aria-hidden className="absolute left-0 top-1/2 hidden w-9 -translate-y-1/2 items-center sm:flex">
      <span className={cn("h-px flex-1 border-t border-dashed transition-colors duration-500", fraud ? "border-danger/60" : "border-brand/60")} />
      <span className={cn("size-2 rounded-full ring-4 transition-colors duration-500", fraud ? "bg-danger ring-danger/15" : "bg-brand ring-brand/15")} />
    </div>
  );
}

function ReceiptCard({ fraud, playing }: { fraud: boolean; playing: boolean }) {
  const data = SCENARIOS[fraud ? "fraude" : "autentico"];
  return (
    <motion.div
      className="relative overflow-hidden rounded-lg border border-border bg-card shadow-float"
      animate={{ rotate: fraud ? -0.6 : -1.4 }}
      transition={{ duration: 0.8, ease: EASE }}
    >
      <div className="px-5 pb-5 pt-4 text-[0.6875rem] leading-4 text-card-foreground">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[0.625rem] font-semibold tracking-[0.16em] text-muted-foreground">MULTICAIXA EXPRESS</p>
            <p className="mt-1 text-sm font-semibold tracking-tight">Comprovativo de Operação</p>
          </div>
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary text-[0.5625rem] font-bold tracking-wider text-primary-foreground">
            PDF
          </span>
        </div>
        <div className="mt-3 border-t border-dashed border-border" />
        <dl className="mt-3 space-y-2.5">
          <Row label="Operação" value="Transferência Interbancária" />
          <Row label="Ordenante" value="Carlos Manuel" />
          <Row label="IBAN Destino" value="AO06.0040.0000.4821.7391.1015.3" mono />
          <div
            className={cn(
              "-mx-2 rounded-md px-2 py-1.5 transition-colors duration-500",
              fraud ? "bg-danger-soft" : "bg-secondary",
            )}
          >
            <dt className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">Montante</dt>
            <dd className="tnum mt-0.5 h-6 overflow-hidden">
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={data.amount}
                  className={cn("block text-base font-semibold tracking-tight", fraud ? "text-danger-strong" : "text-foreground")}
                  initial={{ y: 8, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: -8, opacity: 0 }}
                  transition={{ duration: 0.35, ease: EASE }}
                >
                  {data.amount}
                </motion.span>
              </AnimatePresence>
            </dd>
          </div>
          <Row label="Data/Hora" value="18/12/2026 · 14:32:07" mono />
          <Row label="Nº de Transação" value={data.reference} mono />
        </dl>
        <div className="mt-4 flex items-end justify-between gap-3 border-t border-border pt-3">
          <p className="text-[0.5625rem] leading-3.5 text-muted-foreground">
            Documento processado por computador.
            <br />
            Rede Multicaixa · EMIS · Luanda
          </p>
          <QrCode />
        </div>
      </div>

      {playing && (
        <motion.div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 h-20"
          initial={{ top: "-25%" }}
          animate={{ top: ["-25%", "100%"] }}
          transition={{ duration: 2.8, ease: "linear", repeat: Infinity, repeatDelay: 0.25 }}
        >
          <div
            className={cn(
              "h-full bg-linear-to-t to-transparent transition-colors duration-500",
              fraud ? "from-warning/25" : "from-brand/20",
            )}
          />
          <div
            className={cn(
              "h-0.5 transition-all duration-500",
              fraud
                ? "bg-danger shadow-[0_0_14px_2px_var(--warning)]"
                : "bg-brand shadow-[0_0_14px_2px_var(--success)]",
            )}
          />
        </motion.div>
      )}
    </motion.div>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 truncate font-medium", mono && "tnum font-mono text-[0.65rem]")}>{value}</dd>
    </div>
  );
}

/** Padrão fixo (sem aleatoriedade) que imita o código QR do rodapé bancário. */
function QrCode() {
  const size = 11;
  const cells: boolean[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const corner = (x < 3 && y < 3) || (x > size - 4 && y < 3) || (x < 3 && y > size - 4);
      cells.push(corner || (x * 7 + y * 13 + x * y) % 3 === 0);
    }
  }
  return (
    <div aria-hidden className="grid size-11 shrink-0 grid-cols-11 gap-px rounded-sm border border-border bg-card p-0.5">
      {cells.map((on, i) => (
        <span key={i} className={on ? "bg-foreground" : "bg-transparent"} />
      ))}
    </div>
  );
}

function VerdictCard({ verdict }: { verdict: Verdict }) {
  const fraud = verdict === "fraude";
  const data = SCENARIOS[verdict];
  const Icon = fraud ? ShieldAlert : ShieldCheck;
  return (
    <div className="relative overflow-hidden rounded-2xl border border-card bg-card/55 p-5 shadow-float backdrop-blur-xl">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[0.625rem] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Motor Kuvika</p>
        <span className="inline-flex items-center gap-1.5 text-[0.625rem] font-medium text-muted-foreground">
          <span className={cn("size-1.5 rounded-full transition-colors duration-500", fraud ? "bg-danger" : "bg-brand")} aria-hidden />
          Tempo real
        </span>
      </div>
      <div className="mt-4 min-h-[13.5rem]">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={verdict}
            initial={{ opacity: 0, y: 10, filter: "blur(4px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -8, filter: "blur(4px)" }}
            transition={{ duration: 0.45, ease: EASE }}
          >
            <span
              className={cn(
                "grid size-11 place-items-center rounded-xl",
                fraud ? "bg-danger-soft text-danger-strong" : "bg-success-soft text-brand",
              )}
            >
              <Icon className="size-6" aria-hidden />
            </span>
            <p className={cn("mt-4 text-sm font-semibold leading-5 tracking-tight", fraud ? "text-danger-strong" : "text-foreground")}>
              {data.seal}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              Estado: <span className="font-semibold text-foreground">{data.status}</span>
            </p>
            <ul className="mt-4 flex flex-wrap gap-1.5">
              {data.tags.map((tag) => (
                <li
                  key={tag}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[0.6875rem] font-medium",
                    fraud
                      ? "border-danger/20 bg-danger-soft text-danger-strong"
                      : "border-brand/20 bg-success-soft text-brand-hover",
                  )}
                >
                  {tag}
                </li>
              ))}
            </ul>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
