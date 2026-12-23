import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReceiptsSpreadsheet } from "./receipts-spreadsheet";

const receipt = {
  id: "receipt-1",
  company_id: "company-1",
  bank_code: "BAI",
  amount: 12500,
  transaction_at: "2026-12-10T10:15:00.000Z",
  received_at: "2026-12-10T10:15:00.000Z",
  status: "confirmado",
  reconciliation_status: "por_conciliar",
  category_id: null,
  originator_name: "Cliente de teste",
  receipt_payer_name: null,
  whatsapp_sender_name: null,
};

const category = {
  id: "category-1",
  company_id: "company-1",
  name: "Serviços",
  pgc_root_code: "72",
  retention_enabled: false,
  retention_rate: 0,
};

describe("ReceiptsSpreadsheet", () => {
  it("delegates category changes to the server callback", () => {
    const onCategoryChange = vi.fn().mockResolvedValue(undefined);
    const onAuthorizeExport = vi.fn().mockResolvedValue(false);

    render(
      <ReceiptsSpreadsheet
        receipts={[receipt]}
        categories={[category]}
        month="2026-12"
        companyName="Empresa de teste"
        editable
        saving={false}
        onCategoryChange={onCategoryChange}
        onAuthorizeExport={onAuthorizeExport}
      />,
    );

    fireEvent.change(screen.getByLabelText("Categoria do comprovativo receipt-1"), {
      target: { value: "category-1" },
    });

    expect(onCategoryChange).toHaveBeenCalledWith("receipt-1", "category-1");
  });

  it("requires server authorization before creating a spreadsheet export", async () => {
    const onAuthorizeExport = vi.fn().mockResolvedValue(false);

    render(
      <ReceiptsSpreadsheet
        receipts={[receipt]}
        categories={[category]}
        month="2026-12"
        companyName="Empresa de teste"
        editable={false}
        saving={false}
        onCategoryChange={vi.fn().mockResolvedValue(undefined)}
        onAuthorizeExport={onAuthorizeExport}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /CSV/i }));
    await waitFor(() => expect(onAuthorizeExport).toHaveBeenCalledTimes(1));
  });
});


it("shows the email sender as provenance without replacing the PDF payer", () => {
  render(
    <ReceiptsSpreadsheet
      receipts={[{ ...receipt, source: "email", sender_email: "financeiro@empresa-teste.ao" }]}
      categories={[category]}
      month="2026-12"
      companyName="Empresa de teste"
      onCategoryChange={vi.fn().mockResolvedValue(undefined)}
      onAuthorizeExport={vi.fn().mockResolvedValue(false)}
    />,
  );
  expect(screen.getByText("Cliente de teste")).toBeTruthy();
  expect(screen.getByText("E-mail · financeiro@empresa-teste.ao")).toBeTruthy();
});


it("uses the inbound email sender as the fallback when the PDF has no payer name", () => {
  render(
    <ReceiptsSpreadsheet
      receipts={[{ ...receipt, originator_name: null, source: "email", sender_email: "tesouraria@empresa-teste.ao" }]}
      categories={[category]}
      month="2026-12"
      companyName="Empresa de teste"
      onCategoryChange={vi.fn().mockResolvedValue(undefined)}
      onAuthorizeExport={vi.fn().mockResolvedValue(false)}
    />,
  );
  expect(screen.getByText("tesouraria@empresa-teste.ao")).toBeTruthy();
});
