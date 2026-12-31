import { describe, expect, it } from "vitest";
import {
  buildHrCsv,
  computeFnfNetPayablePaise,
  computeGrossAndNetPaise,
  computeLeaveDaysInclusive,
  formatInrFromPaise,
  generateHrIdempotencyKey,
  parseRupeesToPaise,
} from "../app/admin/(console)/hr/_lib/api";

describe("M13 HR & Payroll frontend helpers", () => {
  it("formats INR from integer paise accurately including negatives and decimals", () => {
    expect(formatInrFromPaise(0)).toBe("₹0");
    expect(formatInrFromPaise(1500000)).toBe("₹15,000");
    expect(formatInrFromPaise(1234567)).toBe("₹12,345.67");
    expect(formatInrFromPaise(-250050)).toBe("-₹2,500.50");
    expect(formatInrFromPaise(null)).toBe("₹0");
  });

  it("parses rupee strings into integer paise and rejects invalid inputs", () => {
    expect(parseRupeesToPaise("30000")).toBe(3000000);
    expect(parseRupeesToPaise("1,25,000.75")).toBe(12500075);
    expect(parseRupeesToPaise(450.5)).toBe(45050);
    expect(parseRupeesToPaise("-100")).toBeNull();
    expect(parseRupeesToPaise("12.345")).toBeNull();
    expect(parseRupeesToPaise("abc")).toBeNull();
  });

  it("computes gross, deductions, and net salary in integer paise", () => {
    const res = computeGrossAndNetPaise({
      basic_paise: 3000000,
      hra_paise: 1200000,
      da_paise: 300000,
      special_allowance_paise: 500000,
      pf_employee_paise: 180000,
      pt_paise: 20000,
      tds_paise: 100000,
      lop_deduction_paise: 150000,
      manual_adjustment_paise: 50000,
    });
    expect(res.grossPaise).toBe(5000000);
    expect(res.totalDeductionsPaise).toBe(450000);
    expect(res.netPaise).toBe(4600000);
  });

  it("computes Full & Final (F&F) exit settlement net payable", () => {
    const fnf = computeFnfNetPayablePaise({
      unpaid_salary_paise: 2500000,
      leave_encashment_paise: 800000,
      gratuity_paise: 15000000,
      bonus_arrears_paise: 500000,
      loan_recovery_paise: 1000000,
      notice_recovery_paise: 200000,
    });
    expect(fnf.grossCreditsPaise).toBe(18800000);
    expect(fnf.totalRecoveriesPaise).toBe(1200000);
    expect(fnf.netPayablePaise).toBe(17600000);
  });

  it("computes inclusive leave days and half-day single-day requests", () => {
    expect(computeLeaveDaysInclusive("2026-12-01", "2026-12-01", false)).toBe(1);
    expect(computeLeaveDaysInclusive("2026-12-01", "2026-12-01", true)).toBe(0.5);
    expect(computeLeaveDaysInclusive("2026-12-01", "2026-12-05", false)).toBe(5);
    expect(computeLeaveDaysInclusive("2026-12-05", "2026-12-01", false)).toBe(0);
    expect(computeLeaveDaysInclusive("invalid", "2026-12-01", false)).toBe(0);
  });

  it("generates sanitized idempotency keys and RFC-4180 escaped HR CSV", () => {
    const key = generateHrIdempotencyKey("loan");
    expect(key.startsWith("loan-")).toBe(true);
    expect(key.length).toBeLessThanOrEqual(120);

    const csv = buildHrCsv(
      ["Code", "Name", "Remarks"],
      [["EMP-01", 'Sharma, "A."', "Active\nFull-time"]],
    );
    expect(csv).toBe('Code,Name,Remarks\r\nEMP-01,"Sharma, ""A.""","Active\nFull-time"');
  });
});
