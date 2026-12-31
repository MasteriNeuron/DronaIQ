import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// Each console list asks the database for columns by name; a wrong name makes the whole list silently empty. These are the real column names.
const read = (p: string) => readFileSync(p, "utf8");
describe("console directory queries use real column names", () => {
  it("admissions", () => {
    const s = read("app/admin/(console)/admissions/_lib/directory.ts");
    expect(s).toContain("key:source_key");
    expect(s).toContain("fee_status:application_fee_status");
    expect(s).toContain("created_at:generated_at");
    expect(s).toContain("created_at:offered_at");
    expect(s).not.toMatch(/admission_lead_sources"\)\.select\("id, key,/);
  });
  it("finance periods", () => expect(read("app/admin/(console)/finance/_lib/directory.ts")).toContain("name:period_name"));
  it("results", () => {
    const s = read("app/admin/(console)/results/_lib/directory.ts");
    expect(s).toContain("created_at:proposed_at");
    expect(s).toContain("admission_number:admission_no");
    expect(s).not.toMatch(/select\("id, full_name, admission_number, roll_number"\)/);
  });
  it("fees", () => {
    const s = read("app/admin/(console)/fees/_lib/directory.ts");
    expect(s).toContain("admission_number:admission_no");
    expect(s).toContain("total_paise:gross_paise");
    expect(s).not.toMatch(/select\("id, full_name, admission_number, class_id"\)/);
  });
});
