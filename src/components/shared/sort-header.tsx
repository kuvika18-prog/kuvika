import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface SortHeaderProps {
  label: string;
  active: boolean;
  direction: "asc" | "desc";
  onClick: () => void;
  align?: "left" | "right";
}

export function SortHeader({ label, active, direction, onClick, align = "left" }: SortHeaderProps) {
  const Icon = !active ? ArrowUpDown : direction === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 font-medium hover:text-foreground",
        active && "text-foreground",
        align === "right" && "flex-row-reverse",
      )}
      aria-label={`Ordenar por ${label}`}
    >
      {label}
      <Icon className="size-3" aria-hidden />
    </button>
  );
}
