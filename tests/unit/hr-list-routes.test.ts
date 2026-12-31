import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The HR console fetches these lists with GET; each route must export GET (was 405).
const lists: Array<[string, string, string]> = [
  ["employees", "hr:office", "listEmployeeRecords"],
  ["adjustments", "payroll:manage", "listAdjustments"],
  ["fnf", "payroll:manage", "listFnfSettlements"],
  ["loans", "hr:staff", "listLoans"],
  ["reimbursements", "hr:staff", "listReimbursements"],
];

describe("HR list endpoints", () => {
  for (const [route, perm, method] of lists) {
    it(`/api/v1/hr/${route} exports GET behind ${perm}`, () => {
      const src = readFileSync(`app/api/v1/hr/${route}/route.ts`, "utf8");
      expect(src).toMatch(new RegExp(`export const GET = tenantRoute\\("${perm}"`));
      expect(src).toContain(`svc.${method}(`);
    });
  }
  it("staff only see their own loans and claims; payroll tables are payroll-only", () => {
    const svc = readFileSync("lib/modules/hr/service.ts", "utf8");
    expect(svc).toMatch(/listOwnOrAll[\s\S]*ownStaffId\(actor\)[\s\S]*eq\("staff_id", sid\)/);
    expect(svc).toMatch(/async listAdjustments[\s\S]{0,120}PAYROLL_ADMIN\.has/);
    expect(svc).toMatch(/async listFnfSettlements[\s\S]{0,120}PAYROLL_ADMIN\.has/);
  });
});
