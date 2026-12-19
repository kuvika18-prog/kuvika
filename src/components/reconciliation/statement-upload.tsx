import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileSpreadsheet, UploadCloud } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { queryKeys, reconciliationService } from "@/services";
import { useAppStore } from "@/state/app-store";
import { formatDateTime, formatFileSize } from "@/utils/format";

const ACCEPTED = [".csv", ".xls", ".xlsx"];
const BANK_TAGS = ["BAI", "BFA", "BIC", "Atlântico"];

/** Importação SIMULADA de extrato: o conteúdo do ficheiro não é lido nem enviado. */
export function StatementUpload({ compact = false }: { compact?: boolean }) {
  const statement = useAppStore((s) => s.statement);
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [upload, setUpload] = useState<{ name: string; size: number; progress: number } | null>(null);

  const start = (file: File) => {
    const lower = file.name.toLowerCase();
    if (!ACCEPTED.some((ext) => lower.endsWith(ext))) {
      toast.error("Formato não suportado", { description: "Use ficheiros CSV, XLS ou XLSX." });
      return;
    }
    setUpload({ name: file.name, size: file.size, progress: 0 });
    let progress = 0;
    const timer = window.setInterval(() => {
      progress = Math.min(100, progress + 12 + Math.round(Math.random() * 14));
      setUpload({ name: file.name, size: file.size, progress });
      if (progress < 100) return;
      window.clearInterval(timer);
      void reconciliationService.importStatement({ name: file.name, size: file.size }).then(async (s) => {
        setUpload(null);
        await client.invalidateQueries({ queryKey: queryKeys.reconciliation });
        toast.success("Extrato importado (simulado)", {
          description: `${s.movements} movimentos de demonstração carregados.`,
        });
      });
    }, 220);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) start(file);
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "rounded-xl border border-dashed bg-background text-center transition-colors",
          compact ? "p-4" : "p-8",
          dragging && "border-success bg-success-soft",
        )}
      >
        <UploadCloud className={cn("mx-auto text-muted-foreground", compact ? "size-5" : "size-8")} aria-hidden />
        <p className={cn("mt-2 font-medium text-foreground", compact ? "text-sm" : "text-base")}>
          {compact ? "Arrastar extrato bancário" : "Arraste o extrato bancário para aqui"}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">CSV, XLS ou XLSX</p>
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          disabled={upload !== null}
          onClick={() => input.current?.click()}
        >
          Selecionar ficheiro
        </Button>
        <input
          ref={input}
          type="file"
          accept={ACCEPTED.join(",")}
          className="sr-only"
          aria-label="Ficheiro de extrato bancário"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) start(file);
            e.target.value = "";
          }}
        />
        <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
          {BANK_TAGS.map((b) => (
            <span key={b} className="rounded-md border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground">
              {b}
            </span>
          ))}
        </div>
      </div>

      {upload && (
        <div className="rounded-lg border bg-card p-3">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <FileSpreadsheet className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate font-medium">{upload.name}</span>
            </span>
            <span className="tnum shrink-0 text-xs text-muted-foreground">
              {formatFileSize(upload.size)} · {upload.progress}%
            </span>
          </div>
          <Progress value={upload.progress} className="mt-2 h-1.5" />
        </div>
      )}

      {!upload && statement && (
        <div className="flex items-start gap-2.5 rounded-lg border bg-card p-3 text-sm">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
          <div className="min-w-0">
            <p className="truncate font-medium text-foreground">{statement.fileName}</p>
            <p className="tnum text-xs text-muted-foreground">
              {formatFileSize(statement.sizeBytes)} · {statement.movements} movimentos importados ·{" "}
              {formatDateTime(statement.importedAt)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
