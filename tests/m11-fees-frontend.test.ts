import { describe, expect, it } from "vitest";
import {
  buildFeesCsv,
  computeCollectionSummary,
  computeInstallmentSumCheck,
  formatInrFromPaise,
  generateFeeIdempotencyKey,
  parseRupeesToPaise,
  splitQuarterly,
} from "../app/admin/(console)/fees/_lib/api";

describe("M11 Fees & Collections Frontend Helpers", () => {
  it("formats paise accurately in Indian Rupee (INR) numbering", () => {
    expect(formatInrFromPaise(12500000)).toBe("₹1,25,000");
    expect(formatInrFromPaise(125050)).toBe("₹1,250.50");
    expect(formatInrFromPaise(0)).toBe("₹0");
  });

  it("parses INR strings to exact integer paise without floating-point drift", () => {
    expect(parseRupeesToPaise("12,500.50")).toBe(1250050);
    expect(parseRupeesToPaise("48000")).toBe(4800000);
    expect(parseRupeesToPaise("19.99")).toBe(1999);
    expect(parseRupeesToPaise("-100")).toBeNull();
    expect(parseRupeesToPaise("abc")).toBeNull();
  });

  it("validates installment schedule sums against total fee structure paise", () => {
    const ok = computeInstallmentSumCheck(4800000, [
      { amount_paise: 2400000, due_date: "2026-04-15" },
      { amount_paise: 2400000, due_date: "2026-10-15" },
    ]);
    expect(ok.valid).toBe(true);
    expect(ok.diffPaise).toBe(0);

    const mismatch = computeInstallmentSumCheck(4800000, [
      { amount_paise: 2000000, due_date: "2026-04-15" },
    ]);
    expect(mismatch.valid).toBe(false);
    expect(mismatch.diffPaise).toBe(2800000);
  });

  it("computes collection rate and overdue ageing buckets accurately", () => {
    const res = computeCollectionSummary(
      [
        { total_paise: 100000, paid_paise: 100000, balance_paise: 0, due_date: "2026-04-15", status: "paid" },
        { total_paise: 100000, paid_paise: 0, balance_paise: 100000, due_date: "2026-05-01", status: "open" },
        { total_paise: 200000, paid_paise: 50000, balance_paise: 150000, due_date: "2026-04-01", status: "partial" },
        { total_paise: 100000, paid_paise: 0, balance_paise: 100000, due_date: "2026-01-01", status: "overdue" },
      ],
      "2026-04-20",
    );

    expect(res.billedPaise).toBe(500000);
    expect(res.collectedPaise).toBe(150000);
    expect(res.outstandingPaise).toBe(350000);
    expect(res.overduePaise).toBe(250000);
    expect(res.collectionPct).toBe(30);
    expect(res.buckets[0]?.paise).toBe(100000); // Current
    expect(res.buckets[1]?.paise).toBe(150000); // 1-30d overdue (19 days)
    expect(res.buckets[4]?.paise).toBe(100000); // 90+ days overdue (109 days)
  });

  it("generates backend-compliant idempotency keys and RFC-4180 CSV exports", () => {
    const key = generateFeeIdempotencyKey("m11-pay");
    expect(/^[A-Za-z0-9_.:-]+$/.test(key)).toBe(true);
    expect(key.length).toBeGreaterThanOrEqual(8);
    expect(key.length).toBeLessThanOrEqual(160);

    const csv = buildFeesCsv(
      ["Student", "Remarks"],
      [['Riya "R" Gupta', "Paid via UPI, verified"]],
    );
    expect(csv).toBe('Student,Remarks\r\n"Riya ""R"" Gupta","Paid via UPI, verified"');
  });
});

describe("installment planner defaults", () => {
  it("splits a structure total into four parts that sum exactly to it", () => {
    for (const total of [2200000, 2600000, 2900000, 2200001, 100]) {
      const rows = splitQuarterly(total);
      const parts = rows.map((r) => ({ amount_paise: parseRupeesToPaise(r.rupees) ?? 0, due_date: r.due_date }));
      expect(rows).toHaveLength(4);
      expect(parts.reduce((n, p) => n + p.amount_paise, 0)).toBe(total);
      expect(computeInstallmentSumCheck(total, parts).valid).toBe(true);
    }
  });
});
