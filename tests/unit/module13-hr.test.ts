import { describe, expect, it, vi } from "vitest";
import {
  computeFnfNetPayable,
  computeGratuityPaise,
  computeShiftAttendance,
  computeStatutoryDeductions,
} from "@/lib/modules/hr/engine";
import {
  createEmployeeDocumentSchema,
  createFnfSettlementSchema,
  createLoanSchema,
  createReimbursementSchema,
  createStatutoryPolicySchema,
  upsertEmployeeRecordSchema,
} from "@/lib/modules/hr/schemas";
import { createHrService } from "@/lib/modules/hr/service";
import { can } from "@/lib/auth/rbac";

const POLICY = {
  epf_wage_cap_paise: 1_500_000,
  epf_employee_bps: 1200,
  epf_employer_bps: 1200,
  esic_gross_ceiling_paise: 2_100_000,
  esic_employee_bps: 75,
  esic_employer_bps: 325,
  gratuity_min_years: 5,
  gratuity_max_paise: 200_000_000,
};

describe("Module 13 HR & Payroll engine", () => {
  it("computes EPF capped at policy wage cap and supports custom rates", () => {
    const capped = computeStatutoryDeductions({
      policy: POLICY,
      basicPaise: 2_000_000,
      daPaise: 500_000,
      grossPaise: 3_000_000,
      pfApplicable: true,
      esicApplicable: true,
    });
    expect(capped.pf_wage_paise).toBe(1_500_000);
    expect(capped.employee_pf_paise).toBe(180_000);
    expect(capped.employer_pf_paise).toBe(180_000);
    // Gross above ceiling -> ESIC 0
    expect(capped.employee_esic_paise).toBe(0);
    expect(capped.employer_esic_paise).toBe(0);

    const custom = computeStatutoryDeductions({
      policy: { ...POLICY, epf_wage_cap_paise: 2_500_000, epf_employee_bps: 1000, epf_employer_bps: 1100 },
      basicPaise: 2_000_000,
      daPaise: 0,
      grossPaise: 2_500_000,
      pfApplicable: true,
      esicApplicable: false,
    });
    expect(custom.pf_wage_paise).toBe(2_000_000);
    expect(custom.employee_pf_paise).toBe(200_000);
    expect(custom.employer_pf_paise).toBe(220_000);
  });

  it("computes ESIC rounded up to the next whole rupee (100 paise) when within ceiling", () => {
    const r = computeStatutoryDeductions({
      policy: POLICY,
      basicPaise: 1_000_000,
      daPaise: 0,
      grossPaise: 1_500_100,
      pfApplicable: false,
      esicApplicable: true,
    });
    // 1500100 * 75 / 1_000_000 = 112.5075 -> ceil = 113 -> 11300 paise
    expect(r.employee_esic_paise).toBe(11_300);
    // 1500100 * 325 / 1_000_000 = 487.5325 -> ceil = 488 -> 48800 paise
    expect(r.employer_esic_paise).toBe(48_800);
    expect(r.employee_pf_paise).toBe(0);
  });

  it("computes gratuity via (15/26) * basic_da * years with eligibility and cap", () => {
    expect(computeGratuityPaise({ monthlyBasicPlusDaPaise: 5_200_000, completedYears: 4, policy: POLICY })).toBe(0);
    // (5200000 * 15 * 5) / 26 = 15000000
    expect(computeGratuityPaise({ monthlyBasicPlusDaPaise: 5_200_000, completedYears: 5, policy: POLICY })).toBe(15_000_000);
    // Capped at policy max
    expect(
      computeGratuityPaise({
        monthlyBasicPlusDaPaise: 5_200_000,
        completedYears: 10,
        policy: { gratuity_min_years: 5, gratuity_max_paise: 20_000_000 },
      }),
    ).toBe(20_000_000);
  });

  it("computes shift working hours and overtime correctly", () => {
    expect(computeShiftAttendance({ workedMinutes: 540, breakMinutes: 30, minFullDayMinutes: 420, overtimeThresholdMinutes: 480 })).toEqual({
      net_minutes: 510,
      is_full_day: true,
      overtime_minutes: 30,
    });
    expect(computeShiftAttendance({ workedMinutes: 300, breakMinutes: 30, minFullDayMinutes: 420, overtimeThresholdMinutes: 480 })).toEqual({
      net_minutes: 270,
      is_full_day: false,
      overtime_minutes: 0,
    });
  });

  it("computes FnF net payable including recoveries", () => {
    expect(
      computeFnfNetPayable({
        unpaid_salary_paise: 5_000_000,
        leave_encashment_paise: 1_000_000,
        gratuity_paise: 15_000_000,
        bonus_arrears_paise: 500_000,
        loan_recovery_paise: 2_000_000,
        notice_recovery_paise: 1_500_000,
      }),
    ).toBe(18_000_000);
  });
});

describe("Module 13 Zod schemas & privacy rules", () => {
  const STAFF = "11111111-1111-4111-8111-111111111111";

  it("rejects external URLs and path traversal in vault storage keys", () => {
    for (const bad of ["https://evil.example/a.pdf", "http://x/y", "data:text/plain;base64,AA", "/etc/passwd", "hr/../secret.pdf"]) {
      expect(createEmployeeDocumentSchema.safeParse({ staff_id: STAFF, doc_type: "contract", label: "Contract", storage_key: bad }).success).toBe(false);
      expect(
        createReimbursementSchema.safeParse({
          staff_id: STAFF,
          category: "travel",
          amount_paise: 50_000,
          description: "Cab fare",
          receipt_vault_key: bad,
          idempotency_key: "reimb-0001",
        }).success,
      ).toBe(false);
    }
    expect(createEmployeeDocumentSchema.safeParse({ staff_id: STAFF, doc_type: "contract", label: "Contract", storage_key: "tenants/t1/hr/c1.pdf" }).success).toBe(true);
  });

  it("accepts only masked last-4 PAN / bank account and valid IFSC", () => {
    expect(upsertEmployeeRecordSchema.safeParse({ staff_id: STAFF, pan_last4: "ABCDE1234F" }).success).toBe(false);
    expect(upsertEmployeeRecordSchema.safeParse({ staff_id: STAFF, bank_account_last4: "123456789012" }).success).toBe(false);
    expect(upsertEmployeeRecordSchema.safeParse({ staff_id: STAFF, bank_ifsc: "BADIFSC" }).success).toBe(false);
    expect(
      upsertEmployeeRecordSchema.safeParse({
        staff_id: STAFF,
        pan_last4: "123F",
        bank_account_last4: "4321",
        bank_ifsc: "HDFC0001234",
      }).success,
    ).toBe(true);
  });

  it("enforces strict schemas rejecting unknown fields such as tenant_id", () => {
    expect(createLoanSchema.safeParse({ staff_id: STAFF, loan_type: "loan", principal_paise: 100_000, total_installments: 5, reason: "Medical", idempotency_key: "loan-1234", tenant_id: STAFF }).success).toBe(false);
    expect(createStatutoryPolicySchema.safeParse({ policy_code: "india_epf", effective_from: "2026-04-01", tenant_id: STAFF }).success).toBe(false);
    expect(createFnfSettlementSchema.safeParse({ staff_id: STAFF, separation_date: "2026-12-31", net_payable_paise: 1 }).success).toBe(false);
  });
});

describe("Module 13 RBAC & service ownership guards", () => {
  it("enforces expected core.hr permission matrix", () => {
    expect(can("super_admin", "hr:approve")).toBe(true);
    expect(can("principal", "hr:approve")).toBe(true);
    expect(can("admin_staff", "hr:approve")).toBe(false);
    expect(can("accountant", "hr:approve")).toBe(false);
    expect(can("teacher", "hr:approve")).toBe(false);

    expect(can("admin_staff", "hr:office")).toBe(true);
    expect(can("teacher", "hr:office")).toBe(false);
    expect(can("accountant", "payroll:manage")).toBe(true);
    expect(can("admin_staff", "payroll:manage")).toBe(false);
    expect(can("teacher", "hr:staff")).toBe(true);
    expect(can("parent", "hr:staff")).toBe(false);
    expect(can("student", "hr:staff")).toBe(false);
  });

  it("prevents a teacher from submitting a loan or reimbursement for another staff member", async () => {
    const ownStaff = "11111111-1111-4111-8111-111111111111";
    const otherStaff = "22222222-2222-4222-8222-222222222222";
    const db = {
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: ownStaff } }),
            }),
          }),
        }),
      })),
    } as never;
    const svc = createHrService(db);
    const teacher = { tenantId: "33333333-3333-4333-8333-333333333333", userId: "44444444-4444-4444-8444-444444444444", role: "teacher" };

    await expect(
      svc.requestLoan(teacher, {
        staff_id: otherStaff,
        loan_type: "advance",
        principal_paise: 100_000,
        total_installments: 2,
        reason: "Trying spoofed staff",
        idempotency_key: "loan-spoof-1",
      }),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      svc.submitReimbursement(teacher, {
        staff_id: otherStaff,
        category: "books",
        amount_paise: 50_000,
        description: "Trying spoofed claim",
        idempotency_key: "claim-spoof-1",
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
