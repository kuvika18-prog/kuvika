import { describe, expect, it } from "vitest";
import { formatDate, formatKz } from "@/utils/format";

describe("formatKz", () => {
  it("formata valores em Kwanza com ponto nos milhares e vírgula nos decimais", () => {
    expect(formatKz(150000)).toBe("150.000,00 Kz");
    expect(formatKz(1450000)).toBe("1.450.000,00 Kz");
    expect(formatKz(25000)).toBe("25.000,00 Kz");
    expect(formatKz(950.5)).toBe("950,50 Kz");
  });
});

describe("formatDate", () => {
  it("usa DD/MM/YYYY no fuso de Luanda", () => {
    // 23:30 UTC já é dia seguinte em Luanda (UTC+1).
    expect(formatDate("2026-12-18T23:30:00Z")).toBe("19/12/2026");
  });
});
