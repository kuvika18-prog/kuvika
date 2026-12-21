import { cn } from "@/lib/utils";

interface BrandLogoProps {
  /** "light" para fundos escuros (barra lateral), "dark" para fundos claros. */
  variant?: "light" | "dark";
  showWordmark?: boolean;
  className?: string;
  size?: "sm" | "md" | "lg";
}

const SIZES = { sm: "size-8", md: "size-9", lg: "size-12" };
const TEXT = { sm: "text-lg", md: "text-xl", lg: "text-3xl" };

export function BrandLogo({ variant = "dark", showWordmark = true, className, size = "md" }: BrandLogoProps) {
  // Em fundos escuros o escudo azul-marinho desapareceria, por isso usa-se a versão com fundo branco.
  const src = variant === "light" ? "/kuvika-icon.png" : "/kuvika-mark.png";
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <img src={src} alt="" aria-hidden="true" width={256} height={256} className={cn(SIZES[size], "shrink-0 object-contain")} />
      {showWordmark && (
        <span className={cn(TEXT[size], "font-bold tracking-tight", variant === "light" ? "text-sidebar-accent-foreground" : "text-foreground")}>
          Kuvika
        </span>
      )}
    </span>
  );
}
