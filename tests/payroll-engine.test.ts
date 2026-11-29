import { describe, expect, it } from "vitest";
import {
  canEditPayrollSlip,
  canExportPayrollBankCsv,
  canTransitionPayrollRun,
  computeEpfPaise,
  computeEsicPaise,
  computePayrollSlip,
  computeProfessionalTaxPaise,
  exportPayrollBankCsv,
  prorateComponentPaise,
} from "@/lib/modules/payroll/engine";

describe("payroll engine", () => {
  it("prorates monthly salary components cleanly in integer paise for LOP", () => {
    // ₹30,000 (3_000_000 paise) for 27 paid days out of 30 -> ₹27,000 (2_700_000 paise)
    expect(prorateComponentPaise(3_000_000, 27, 30)).toBe(2_700_000);
    expect(prorateComponentPaise(3_000_000, 0, 30)).toBe(0);
    expect(Number.isInteger(prorateComponentPaise(2_500_001, 29, 30))).toBe(true);
  });

  it("computes EPF at 12% employee + 12% employer capped at ₹15,000/mo PF wage", () => {
    // Basic+DA = ₹20,000 (2_000_000 paise) -> capped at ₹15,000 (1_500_000 paise) -> 12% = ₹1,800 (180_000 paise)
    expect(
      computeEpfPaise({ pfApplicable: true, basicPaise: 1_500_000, daPaise: 500_000 }),
    ).toEqual({
      pf_wage_paise: 1_500_000,
      employee_pf_paise: 180_000,
      employer_pf_paise: 180_000,
    });

    // Basic+DA = ₹10,000 (1_000_000 paise) -> uncapped -> 12% = ₹1,200 (120_000 paise)
    expect(
      computeEpfPaise({ pfApplicable: true, basicPaise: 1_000_000, daPaise: 0 }),
    ).toEqual({
      pf_wage_paise: 1_000_000,
      employee_pf_paise: 120_000,
      employer_pf_paise: 120_000,
    });

    expect(
      computeEpfPaise({ pfApplicable: false, basicPaise: 1_500_000, daPaise: 0 }),
    ).toEqual({
      pf_wage_paise: 0,
      employee_pf_paise: 0,
      employer_pf_paise: 0,
    });
  });

  it("computes ESIC at 0.75% + 3.25% rounded up to next rupee when gross <= ₹21,000", () => {
    // Gross ₹10,000 (1_000_000 paise): 0.75% = ₹75 (7500), 3.25% = ₹325 (32500)
    expect(computeEsicPaise({ esicApplicable: true, grossPaise: 1_000_000 })).toEqual({
      applicable: true,
      employee_esic_paise: 7_500,
      employer_esic_paise: 32_500,
    });

    // Gross ₹10,001 (1_000_100 paise): 0.75% = 75.0075 -> ₹76 (7600), 3.25% = 325.0325 -> ₹326 (32600)
    expect(computeEsicPaise({ esicApplicable: true, grossPaise: 1_000_100 })).toEqual({
      applicable: true,
      employee_esic_paise: 7_600,
      employer_esic_paise: 32_600,
    });

    // Gross > ₹21,000 (2_100_100 paise) -> not applicable
    expect(computeEsicPaise({ esicApplicable: true, grossPaise: 2_100_100 })).toEqual({
      applicable: false,
      employee_esic_paise: 0,
      employer_esic_paise: 0,
    });
  });

  it("computes state Professional Tax slabs (UP, MH, KA, WB)", () => {
    expect(computeProfessionalTaxPaise("UP", 5_000_000, 11)).toBe(0);

    expect(computeProfessionalTaxPaise("MH", 700_000, 11)).toBe(0);
    expect(computeProfessionalTaxPaise("MH", 900_000, 11)).toBe(17_500);
    expect(computeProfessionalTaxPaise("MH", 2_500_000, 11)).toBe(20_000);
    expect(computeProfessionalTaxPaise("MH", 2_500_000, 2)).toBe(30_000); // Feb adjustment

    expect(computeProfessionalTaxPaise("KA", 2_400_000, 11)).toBe(0);
    expect(computeProfessionalTaxPaise("KA", 2_600_000, 11)).toBe(20_000);

    expect(computeProfessionalTaxPaise("WB", 1_200_000, 11)).toBe(11_000);
    expect(computeProfessionalTaxPaise("WB", 4_500_000, 11)).toBe(20_000);
  });

  it("computes full salary slip end-to-end with LOP and manual adjustment", () => {
    const slip = computePayrollSlip({
      structure: {
        basic_paise: 2_000_000, // ₹20,000
        hra_paise: 800_000, // ₹8,000
        da_paise: 200_000, // ₹2,000
        special_allowance_paise: 0,
        pf_applicable: true,
        esic_applicable: true,
        pt_state_code: "MH",
        tds_monthly_paise: 50_000, // ₹500
      },
      workingDays: 30,
      lopDays: 0,
      payMonth: 11,
      manualAdjustmentPaise: 100_000, // +₹1,000 bonus
    });

    expect(slip.gross_paise).toBe(3_100_000); // ₹31,000 (> ₹21k ESIC ceiling)
    expect(slip.deductions_json.employee_pf_paise).toBe(180_000); // capped at ₹15k * 12%
    expect(slip.deductions_json.employee_esic_paise).toBe(0); // above ₹21k
    expect(slip.deductions_json.professional_tax_paise).toBe(20_000); // MH > 10k
    expect(slip.deductions_json.tds_paise).toBe(50_000);
    expect(slip.total_deductions_paise).toBe(250_000);
    expect(slip.net_pay_paise).toBe(2_850_000);
  });

  it("enforces 2-step maker-checker payroll run locks and bank CSV gate", () => {
    expect(canEditPayrollSlip("draft")).toBe(true);
    expect(canEditPayrollSlip("pending_approval")).toBe(true);
    expect(canEditPayrollSlip("approved")).toBe(false);
    expect(canEditPayrollSlip("locked")).toBe(false);

    expect(canExportPayrollBankCsv("draft")).toBe(false);
    expect(canExportPayrollBankCsv("pending_approval")).toBe(false);
    expect(canExportPayrollBankCsv("approved")).toBe(true);
    expect(canExportPayrollBankCsv("locked")).toBe(true);

    expect(canTransitionPayrollRun("draft", "submit", "accountant")).toEqual({
      ok: true,
      nextStatus: "pending_approval",
    });
    expect(canTransitionPayrollRun("pending_approval", "approve", "accountant")).toMatchObject({
      ok: false,
      statusCode: 403,
    });
    expect(canTransitionPayrollRun("pending_approval", "approve", "principal")).toEqual({
      ok: true,
      nextStatus: "approved",
    });
    expect(canTransitionPayrollRun("approved", "lock", "principal")).toEqual({
      ok: true,
      nextStatus: "locked",
    });
  });

  it("defuses formula injection in NEFT bank transfer CSV exports", () => {
    const csv = exportPayrollBankCsv([
      {
        employee_code: "EMP001",
        full_name: "=CMD|' /C calc'!A0",
        bank_ifsc: "SBIN0001234",
        bank_account_last4: "4321",
        net_pay_paise: 2_850_000,
        pay_period: "2026-11",
        reference_no: "+SAL-2026-11-EMP001",
      },
    ]);

    expect(csv).toContain("'=CMD|' /C calc'!A0");
    expect(csv).toContain("'+SAL-2026-11-EMP001");
    expect(csv).toContain("XXXX4321");
    expect(csv).toContain("28500.00");
  });
});
