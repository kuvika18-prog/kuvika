import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { queryKeys, receiptService } from "@/services";
import type { ReceiptStatus } from "@/types";

export function useReceipts() {
  return useQuery({ queryKey: queryKeys.receipts, queryFn: () => receiptService.list() });
}

const MESSAGES: Partial<Record<ReceiptStatus, string>> = {
  confirmado: "Comprovativo aprovado",
  suspeito: "Comprovativo marcado como suspeito",
  rejeitado: "Comprovativo rejeitado",
};

export function useSetReceiptStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; status: ReceiptStatus }) =>
      receiptService.setStatus(input.id, input.status),
    onSuccess: async (_data, input) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.receipts }),
        client.invalidateQueries({ queryKey: queryKeys.reconciliation }),
      ]);
      toast.success(MESSAGES[input.status] ?? "Estado atualizado", {
        description: "Decisão registada apenas nesta demonstração.",
      });
    },
    onError: () => toast.error("Não foi possível atualizar o comprovativo."),
  });
}
