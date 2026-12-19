import markDark from "@/assets/logo/kuvika-mark.png.asset.json";
import markLight from "@/assets/logo/kuvika-mark-light.png.asset.json";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  /** "light" para fundos escuros (barra lateral), "dark" para fundos claros. */
  variant?: "light" | "dark";
  showWordmark?: boolean;
  className?: string;
  size?: "sm" | "md" | "lg";
}

const SIZES = { sm: "size-7", md: "size-8", lg: "size-11" };
const TEXT = { sm: "text-lg", md: "text-xl", lg: "text-3xl" };

export function BrandLogo({ variant = "dark", showWordmark = true, className, size = "md" }: BrandLogoProps) {
  const src = variant === "light" ? markLight.url : markDark.url;
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <img src={src} alt="Kuvika" className={cn(SIZES[size], "shrink-0 object-contain")} />
      {showWordmark && (
        <span
          className={cn(
            TEXT[size],
            "font-bold tracking-tight",
            variant === "light" ? "text-sidebar-accent-foreground" : "text-foreground",
          )}
        >
          Kuvika
        </span>
      )}
    </span>
  );
}
