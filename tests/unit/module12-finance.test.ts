import { describe, expect, it } from "vitest";
import { computeTaxPaise, computeVoucherTotals, validateBalancedLines } from "@/lib/modules/finance/m12-engine";
import { can } from "@/lib/auth/rbac";

describe("Module 12 — GST/TDS calculations, double-entry balance & RBAC", () => {
  it("computes integer-paise GST and TDS accurately without floats", () => {
    expect(computeTaxPaise(100_000, 1800)).toBe(18_000); // 18% GST
    expect(computeTaxPaise(100_000, 1000)).toBe(10_000); // 10% TDS
    expect(computeTaxPaise(100_000, 0)).toBe(0);

    const totals = computeVoucherTotals({ baseAmountPaise: 100_000, taxRateBps: 1800, tdsRateBps: 1000 });
    expect(totals).toEqual({
      base_amount_paise: 100_000,
      tax_amount_paise: 18_000,
      tds_amount_paise: 10_000,
      net_amount_paise: 108_000,
    });
  });

  it("validates balanced double-entry lines strictly", () => {
    expect(
      validateBalancedLines([
        { account_id: "a", debit_paise: 100_000, credit_paise: 0 },
        { account_id: "b", debit_paise: 18_000, credit_paise: 0 },
        { account_id: "c", debit_paise: 0, credit_paise: 10_000 },
        { account_id: "d", debit_paise: 0, credit_paise: 108_000 },
      ]).valid,
    ).toBe(true);

    expect(
      validateBalancedLines([
        { account_id: "a", debit_paise: 100_000, credit_paise: 0 },
        { account_id: "b", debit_paise: 0, credit_paise: 90_000 },
      ]).valid,
    ).toBe(false);

    expect(validateBalancedLines([{ account_id: "a", debit_paise: 100, credit_paise: 0 }]).valid).toBe(false);
    expect(
      validateBalancedLines([
        { account_id: "a", debit_paise: 100, credit_paise: 100 },
        { account_id: "b", debit_paise: 0, credit_paise: 100 },
      ]).valid,
    ).toBe(false);
  });

  it("enforces strict RBAC for finance approvals and posting", () => {
    expect(can("principal", "finance:period_close")).toBe(true);
    expect(can("super_admin", "finance:period_close")).toBe(true);
    expect(can("accountant", "finance:period_close")).toBe(false);
    expect(can("accountant", "finance:journal_post")).toBe(true);
    expect(can("accountant", "finance:coa_manage")).toBe(true);
    for (const r of ["admin_staff", "teacher", "parent", "student"]) {
      expect(can(r, "finance:journal_post"), `${r} finance:journal_post`).toBe(false);
      expect(can(r, "finance:statements_read"), `${r} finance:statements_read`).toBe(false);
    }
  });
});
