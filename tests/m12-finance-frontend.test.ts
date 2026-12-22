import { describe, expect, it } from "vitest";
import {
  buildFinanceCsv,
  computeBudgetVariancePct,
  formatInrFromPaise,
  generateFinanceIdempotencyKey,
  parseRupeesToPaise,
  validateJournalBalance,
} from "../app/admin/(console)/finance/_lib/api";

describe("M12 Finance & Accounting frontend helpers", () => {
  it("formats paise into Indian numbering INR currency and parses rupees accurately", () => {
    expect(formatInrFromPaise(15000000)).toBe("₹1,50,000");
    expect(formatInrFromPaise(12550)).toBe("₹125.50");
    expect(formatInrFromPaise(-50000)).toBe("-₹500");
    expect(parseRupeesToPaise("25,000.50")).toBe(2500050);
    expect(parseRupeesToPaise("100")).toBe(10000);
    expect(parseRupeesToPaise("-10")).toBeNull();
    expect(parseRupeesToPaise("10.123")).toBeNull();
  });

  it("enforces strict double-entry journal balancing rules", () => {
    const balanced = validateJournalBalance([
      { account_id: "acc-1", debit_paise: 50000, credit_paise: 0 },
      { account_id: "acc-2", debit_paise: 0, credit_paise: 50000 },
    ]);
    expect(balanced.valid).toBe(true);
    expect(balanced.diffPaise).toBe(0);

    const unbalanced = validateJournalBalance([
      { account_id: "acc-1", debit_paise: 50000, credit_paise: 0 },
      { account_id: "acc-2", debit_paise: 0, credit_paise: 45000 },
    ]);
    expect(unbalanced.valid).toBe(false);
    expect(unbalanced.diffPaise).toBe(5000);

    const bothSides = validateJournalBalance([
      { account_id: "acc-1", debit_paise: 1000, credit_paise: 1000 },
      { account_id: "acc-2", debit_paise: 0, credit_paise: 1000 },
    ]);
    expect(bothSides.valid).toBe(false);
  });

  it("computes budget variance percentages and threshold statuses", () => {
    expect(computeBudgetVariancePct(100000, 70000)).toEqual({
      variancePaise: 30000,
      utilizationPct: 70,
      status: "on_track",
    });
    expect(computeBudgetVariancePct(100000, 90000).status).toBe("watch");
    expect(computeBudgetVariancePct(100000, 112500)).toEqual({
      variancePaise: -12500,
      utilizationPct: 112.5,
      status: "over_budget",
    });
  });

  it("generates unique idempotency keys within length and character limits", () => {
    const k1 = generateFinanceIdempotencyKey("jrn");
    const k2 = generateFinanceIdempotencyKey("jrn");
    expect(k1).not.toBe(k2);
    expect(k1.startsWith("jrn-")).toBe(true);
    expect(k1.length).toBeLessThanOrEqual(120);
  });

  it("escapes CSV cells with commas, quotes, and newlines safely", () => {
    const csv = buildFinanceCsv(
      ["Entry", "Narration", "Amount"],
      [['JV-001', 'Electricity, "Main Wing"', "18500.00"]],
    );
    expect(csv).toBe('Entry,Narration,Amount\r\nJV-001,"Electricity, ""Main Wing""",18500.00');
  });
});
