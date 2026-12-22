import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fromFormData, intakeData, toStudentCreate } from "@/lib/student-intake/schema";
import { cell, intakeCsv } from "@/lib/student-intake/csv";
import { RBAC_MATRIX } from "@/lib/auth/rbac";

/** Student details from families: the form, the two checks, and the spreadsheet. */
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const good = {
  "student.full_name": "Aarav Pant", "student.dob": "2014-05-02", "student.gender": "male", "student.blood_group": "B+",
  "father.name": "Rohit Pant", "father.phone": "98765 43210", "mother.name": "Meera Pant", "mother.email": "MEERA@example.com",
  primary: "father", "address.line1": "12 Rajpur Road", "address.city": "Dehradun", "address.pin": "248001", consent: "yes",
};

describe("the form", () => {
  it("accepts a normal family's answers and cleans them", () => {
    const p = intakeData.safeParse(fromFormData(form(good)));
    expect(p.success).toBe(true);
    if (!p.success) return;
    expect(p.data.father.phone).toBe("+919876543210");
    expect(p.data.mother.email).toBe("meera@example.com");
    expect(p.data.student.category).toBe(undefined);
  });
  it("needs consent, a PIN code, and a way to reach the main contact", () => {
    expect(intakeData.safeParse(fromFormData(form({ ...good, consent: "" }))).success).toBe(false);
    expect(intakeData.safeParse(fromFormData(form({ ...good, "address.pin": "12345" }))).success).toBe(false);
    expect(intakeData.safeParse(fromFormData(form({ ...good, primary: "guardian" }))).success).toBe(false);
  });
  it("refuses a future date of birth and fields that are not on the form (no Aadhaar)", () => {
    expect(intakeData.safeParse(fromFormData(form({ ...good, "student.dob": "2099-01-01" }))).success).toBe(false);
    expect(intakeData.safeParse({ ...(fromFormData(form(good)) as object), aadhaar: "123412341234" }).success).toBe(false);
    expect(intakeData.safeParse(fromFormData(form({ ...good, "student.aadhaar": "123412341234" }))).success).toBe(false);
  });
  it("ignores the hidden fields and odd names", () => {
    const o = fromFormData(form({ ...good, hp: "bot", t: "token", "a.b.c": "x", "$ACTION_1": "y" })) as Record<string, unknown>;
    expect(o.hp).toBeUndefined(); expect(o.t).toBeUndefined(); expect(o["a"]).toBeUndefined();
  });
});

describe("approval makes the register entry", () => {
  it("main contact becomes the primary guardian; the other parent is linked second", () => {
    const p = intakeData.parse(fromFormData(form(good)));
    const plan = toStudentCreate(p, { admissionNo: "GV/2026/014", sessionId: "s", sectionId: "x", rollNo: 14 });
    expect(plan.create.student).toMatchObject({ admission_no: "GV/2026/014", full_name: "Aarav Pant", dob: "2014-05-02", gender: "male", blood_group: "B+" });
    expect(plan.create.guardian).toMatchObject({ full_name: "Rohit Pant", phone: "+919876543210", relationship: "father" });
    expect(plan.create.enrollment).toEqual({ academic_session_id: "s", section_id: "x", roll_no: 14 });
    expect(plan.moreGuardians).toEqual([{ full_name: "Meera Pant", email: "meera@example.com", relationship: "mother" }]);
  });
});

describe("the two checks", () => {
  const svc = readFileSync("lib/modules/student-intake/service.ts", "utf8");
  const sql = readFileSync("supabase/migrations/20261217000056_student_intake.sql", "utf8");
  it("approval needs a teacher's check first and a different person", () => {
    expect(svc).toContain('s.status !== "verified"');
    expect(svc).toContain("s.verified_by === a.userId");
    expect(sql).toContain("decided_by <> verified_by");
  });
  it("teachers verify only their own class-teacher sections; only admissions:enroll approves", () => {
    expect(svc).toContain('.eq("is_class_teacher", true)');
    expect(svc).toContain('canAs(a, "admissions:enroll")');
    expect(RBAC_MATRIX.teacher).toContain("student_intake:verify");
    expect(RBAC_MATRIX.teacher).not.toContain("admissions:enroll");
    expect(RBAC_MATRIX.parent).not.toContain("student_intake:verify");
  });
  it("every query is scoped to the school, links are stored only as a hash, tables are server-only", () => {
    expect((svc.match(/\.from\("student_intake_submissions"\)/g) ?? []).length).toBe((svc.match(/student_intake_submissions"\)[^;]*\.eq\("tenant_id"/g) ?? []).length + 1); // +1: the public insert carries tenant_id in the row
    expect(svc).toContain("hashToken(token)");
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).toContain("force row level security");
  });
});

describe("spreadsheet", () => {
  it("stops Excel from running formulas and quotes commas", () => {
    expect(cell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(cell("+91 98")).toBe("'+91 98");
    expect(cell("Rajpur, Dehradun")).toBe('"Rajpur, Dehradun"');
  });
  it("has a header row and one row per form", () => {
    const p = intakeData.parse(fromFormData(form(good)));
    const csv = intakeCsv([{ section: "Class 6 C", status: "verified", submitted: "2026-12-17T08:00:00Z", data: p }]);
    const lines = csv.trim().split("\r\n");
    expect(lines.length).toBe(2);
    expect(lines[1]).toContain("Aarav Pant");
  });
});
