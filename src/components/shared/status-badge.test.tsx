import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReceiptStatusBadge, ReconciliationStatusBadge } from "./status-badge";

describe("status badges", () => {
  it("renders a duplicate receipt without crashing", () => {
    render(<ReceiptStatusBadge status={"duplicate" as any} />);
    expect(screen.getByText("Duplicado")).toBeTruthy();
  });

  it("falls back safely for a future receipt status", () => {
    render(<ReceiptStatusBadge status={"future_status" as any} />);
    expect(screen.getByText("Estado não reconhecido")).toBeTruthy();
  });

  it("falls back safely for a future reconciliation status", () => {
    render(<ReconciliationStatusBadge status={"future_status" as any} />);
    expect(screen.getByText("Estado não reconhecido")).toBeTruthy();
  });
});
