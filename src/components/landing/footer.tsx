import { Link } from "@tanstack/react-router";
import { Facebook, Instagram, Linkedin, type LucideIcon, Mail, MapPin, Phone } from "lucide-react";
import { BrandLogo } from "@/components/shared/brand-logo";

/** Contactos por confirmar: enquanto `href` estiver vazio, o item aparece sem ligação. */
const CONTACTS: { icon: LucideIcon; label: string; value: string; href: string }[] = [
  { icon: Mail, label: "E-mail", value: "e-mail por definir", href: "" },
  { icon: Phone, label: "Telefone / WhatsApp", value: "+244 9XX XXX XXX", href: "" },
  { icon: MapPin, label: "Localização", value: "Luanda, Angola", href: "" },
];

const SOCIALS: { icon: LucideIcon; label: string; href: string }[] = [
  { icon: Instagram, label: "Instagram", href: "" },
  { icon: Facebook, label: "Facebook", href: "" },
  { icon: Linkedin, label: "LinkedIn", href: "" },
];

const SECTION_LINKS = [
  { hash: "como-funciona", label: "Como funciona" },
  { hash: "funcionalidades", label: "Funcionalidades" },
  { hash: "precos", label: "Planos e preços" },
  { hash: "faq", label: "Perguntas frequentes" },
];

const linkClass = "text-sm text-muted-foreground transition-colors hover:text-foreground";
const titleClass = "text-xs font-semibold uppercase tracking-[0.14em] text-foreground";

export function SiteFooter() {
  return (
    <footer className="mt-20 border-t border-border bg-card">
      <div className="mx-auto max-w-7xl px-5 py-14 md:px-8">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
          <div>
            <BrandLogo size="md" />
            <p className="mt-4 max-w-xs text-sm leading-6 text-muted-foreground">
              Auditoria automática de comprovativos bancários, proteção contra fraudes e conciliação pronta para PGC e
              AGT.
            </p>
            <ul className="mt-6 flex gap-2.5" aria-label="Redes sociais">
              {SOCIALS.map((s) => {
                const tile =
                  "grid size-10 place-items-center rounded-full border border-border text-muted-foreground transition-colors";
                return (
                  <li key={s.label}>
                    {s.href ? (
                      <a
                        href={s.href}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={s.label}
                        className={`${tile} hover:border-brand hover:bg-brand hover:text-primary-foreground`}
                      >
                        <s.icon className="size-4" aria-hidden />
                      </a>
                    ) : (
                      <span title={s.label} className={tile}>
                        <s.icon className="size-4" aria-hidden />
                        <span className="sr-only">{s.label}</span>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          <nav aria-label="Plataforma">
            <p className={titleClass}>Plataforma</p>
            <ul className="mt-4 space-y-3">
              {SECTION_LINKS.map((l) => (
                <li key={l.hash}>
                  <Link to="/" hash={l.hash} className={linkClass}>
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Conta">
            <p className={titleClass}>Conta</p>
            <ul className="mt-4 space-y-3">
              <li>
                <Link to="/login" className={linkClass}>
                  Entrar
                </Link>
              </li>
              <li>
                <Link to="/register" className={linkClass}>
                  Criar conta
                </Link>
              </li>
            </ul>
          </nav>

          <div>
            <p className={titleClass}>Contacto</p>
            <ul className="mt-4 space-y-3">
              {CONTACTS.map((c) => (
                <li key={c.label} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2.5 text-sm">
                  <c.icon className="mt-0.5 size-4 text-brand" aria-hidden />
                  <span className="sr-only">{c.label}: </span>
                  {c.href ? (
                    <a href={c.href} className={`${linkClass} break-words`}>
                      {c.value}
                    </a>
                  ) : (
                    <span className="break-words text-muted-foreground">{c.value}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6 text-xs text-muted-foreground">
          <span>© {new Date().getFullYear()} Kuvika · Fintech &amp; Conciliação. Todos os direitos reservados.</span>
          <span>Feito em Angola</span>
        </div>
      </div>
    </footer>
  );
}
