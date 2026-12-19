import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { queryKeys, receiptService } from "@/services";
import { useAppStore } from "@/state/app-store";
import { supabase } from "@/lib/supabase";
import type { ReceiptStatus } from "@/types";

export function useReceipts() {
  const client = useQueryClient();
  const companyId = useAppStore((state) => {
    const userId = state.session?.userId;
    return userId ? state.companies[userId]?.id : undefined;
  });
  const tenantReceiptsKey = [...queryKeys.receipts, companyId ?? "no-company"] as const;
  const query = useQuery({
    queryKey: tenantReceiptsKey,
    queryFn: () => receiptService.list(),
    enabled: Boolean(companyId),
  });

  useEffect(() => {
    if (!companyId) return;
    const channel = supabase
      .channel(`receipts-live-${companyId}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "receipts",
        filter: `company_id=eq.${companyId}`,
      }, () => {
        void client.invalidateQueries({ queryKey: tenantReceiptsKey });
        void client.invalidateQueries({ queryKey: [...queryKeys.dashboardSummary, companyId ?? "no-company"] });
        void client.invalidateQueries({ queryKey: [...queryKeys.dashboardActivity, companyId ?? "no-company"] });
        void client.invalidateQueries({ queryKey: [...queryKeys.dashboardWeekly, companyId ?? "no-company"] });
      })
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("[KUVIKA-REALTIME] Falha na subscrição de comprovativos", { companyId, status });
        }
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [client, companyId]);

  return query;
}

const MESSAGES: Partial<Record<ReceiptStatus, string>> = {
  confirmado: "Comprovativo aprovado",
  suspeito: "Comprovativo marcado como suspeito",
  rejeitado: "Comprovativo rejeitado",
};

export function useSetReceiptStatus() {
  const client = useQueryClient();
  const companyId = useAppStore((state) => {
    const userId = state.session?.userId;
    return userId ? state.companies[userId]?.id : undefined;
  });
  const tenantReceiptsKey = [...queryKeys.receipts, companyId ?? "no-company"] as const;
  return useMutation({
    mutationFn: (input: { id: string; status: ReceiptStatus }) =>
      receiptService.setStatus(input.id, input.status),
    onSuccess: async (_data, input) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: tenantReceiptsKey }),
        client.invalidateQueries({ queryKey: [...queryKeys.reconciliation, companyId ?? "no-company"] }),
        client.invalidateQueries({ queryKey: [...queryKeys.dashboardSummary, companyId ?? "no-company"] }),
        client.invalidateQueries({ queryKey: [...queryKeys.dashboardWeekly, companyId ?? "no-company"] }),
      ]);
      toast.success(MESSAGES[input.status] ?? "Estado atualizado", {
        description: "Alteração gravada na base de dados.",
      });
    },
    onError: () => toast.error("Não foi possível atualizar o comprovativo."),
  });
}


export function useSetReceiptAuditFeedback() {
  const client = useQueryClient();
  const companyId = useAppStore((state) => {
    const userId = state.session?.userId;
    return userId ? state.companies[userId]?.id : undefined;
  });
  const tenantReceiptsKey = [...queryKeys.receipts, companyId ?? "no-company"] as const;
  return useMutation({
    mutationFn: (input: { id: string; feedback: "confirmado_real" | "confirmado_fraude" }) =>
      receiptService.setAuditFeedback(input.id, input.feedback),
    onSuccess: async (_data, input) => {
      await client.invalidateQueries({ queryKey: tenantReceiptsKey });
      toast.success(input.feedback === "confirmado_real"
        ? "Feedback registado: documento confirmado como real."
        : "Feedback registado: documento confirmado como fraude.", {
        description: "O registo será usado para calibração e não altera automaticamente o estado financeiro.",
      });
    },
    onError: () => toast.error("Não foi possível guardar o feedback de auditoria."),
  });
}
