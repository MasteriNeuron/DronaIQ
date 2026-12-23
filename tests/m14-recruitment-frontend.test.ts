import { describe, expect, it } from "vitest";
import {
  buildRecCsv,
  computeConversionRate,
  computeOfferCtcPaise,
  computeVacancyFillRate,
  formatInrFromPaise,
  generateRecIdempotencyKey,
  parseRupeesToPaise,
} from "../app/admin/(console)/recruitment/_lib/api";

describe("M14 Recruitment & Employee Lifecycle frontend helpers", () => {
  it("formats INR from integer paise accurately", () => {
    expect(formatInrFromPaise(0)).toBe("₹0");
    expect(formatInrFromPaise(60000000)).toBe("₹6,00,000");
    expect(formatInrFromPaise(450050)).toBe("₹4,500.50");
    expect(formatInrFromPaise(-10000)).toBe("-₹100");
  });

  it("parses rupee strings into integer paise and rejects invalid values", () => {
    expect(parseRupeesToPaise("600000")).toBe(60000000);
    expect(parseRupeesToPaise("1,50,000.25")).toBe(15000025);
    expect(parseRupeesToPaise("-50")).toBeNull();
    expect(parseRupeesToPaise("bad")).toBeNull();
  });

  it("computes total annual offer CTC from structured components", () => {
    const ctc = computeOfferCtcPaise([
      { code: "basic", annual_paise: 36000000 },
      { code: "hra", annual_paise: 14400000 },
      { code: "special_allowance", annual_paise: 9600000 },
    ]);
    expect(ctc).toBe(60000000);
  });

  it("computes stage conversion rate and vacancy fill rate safely", () => {
    expect(computeConversionRate(5, 40)).toBe(12.5);
    expect(computeConversionRate(0, 0)).toBe(0);
    expect(computeVacancyFillRate(3, 4)).toBe(75);
    expect(computeVacancyFillRate(5, 4)).toBe(100);
    expect(computeVacancyFillRate(1, 0)).toBe(0);
  });

  it("generates sanitized idempotency keys and RFC-4180 escaped CSV", () => {
    const key = generateRecIdempotencyKey("rec-app");
    expect(key.startsWith("rec-app-")).toBe(true);
    expect(key.length).toBeLessThanOrEqual(120);

    const csv = buildRecCsv(
      ["Section", "Position", "Notes"],
      [["Vacancy", 'PGT "Physics", Sr.', "Line1\nLine2"]],
    );
    expect(csv).toBe('Section,Position,Notes\r\nVacancy,"PGT ""Physics"", Sr.","Line1\nLine2"');
  });
});
