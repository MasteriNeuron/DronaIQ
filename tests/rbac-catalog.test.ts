import { describe, expect, it } from "vitest";
import { PERMISSIONS, RBAC_MATRIX, ROLES, assertPermission, canAs, type Permission, type Role } from "@/lib/auth/rbac";
import { ROLE_CATALOG, designationsFor, effectivePermissions, roleDef } from "@/lib/auth/roleCatalog";
import { ADMIN_ROLES, CAPABILITIES, can as consoleCan, navFor, type AdminRole, type Capability } from "@/lib/admin/roles";

/** Step 1 of docs/architecture/rbac-audit-and-plan.md: one permission engine, a complete role catalogue, narrowing only. */

// The console grants as lib/admin/roles.ts had them before the merge (main 5b9a73e), plus support.use (17 Dec).
const OLD_GRANTS: Record<AdminRole, readonly Capability[]> = {
  principal: CAPABILITIES,
  trustee: CAPABILITIES.filter((c) => c.endsWith(".view")),
  admin_staff: ["pulse.view", "attendance.view", "people.view", "fees.view", "fees.write", "crm.view", "crm.write", "cbse.view", "cbse.write", "dpdp.view", "dpdp.write", "integrations.view", "transport.manage", "website.manage", "support.use"],
  accountant: ["pulse.view", "attendance.view", "fees.view", "fees.write", "integrations.view", "support.use"],
  teacher: ["attendance.view"],
};

describe("one permission engine", () => {
  it.each(ADMIN_ROLES)("console grants for %s are unchanged by the merge", (role) => {
    for (const cap of CAPABILITIES) expect(consoleCan(role, cap)).toBe(OLD_GRANTS[role].includes(cap));
  });

  it("parents and students get nothing in the console", () => {
    for (const r of ["parent", "student"] as Role[]) expect(RBAC_MATRIX[r].some((p) => p.startsWith("console:"))).toBe(false);
  });

  it("every granted permission is a known permission", () => {
    for (const r of ROLES) for (const p of RBAC_MATRIX[r]) expect(PERMISSIONS).toContain(p);
  });
});

describe("role catalogue", () => {
  it("has unique keys and covers every base role", () => {
    const keys = ROLE_CATALOG.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const base of ROLES) expect(ROLE_CATALOG.some((r) => r.base === base)).toBe(true);
  });

  it("covers the hierarchy in the brief", () => {
    for (const k of ["head_commander", "platform_super_admin", "support_agent", "auditor", "group_owner", "chairman", "finance_controller", "school_owner", "vice_principal", "academic_head",
      "hod", "exam_controller", "admissions_officer", "librarian", "transport_manager", "counsellor", "class_teacher", "substitute_teacher", "special_educator", "receptionist", "cashier",
      "nurse", "driver", "conductor", "security_guard", "mother", "father", "legal_guardian", "authorized_caregiver", "alumni", "class_representative"]) expect(roleDef(k), k).toBeDefined();
  });

  it.each(ROLE_CATALOG.filter((r) => r.base && Array.isArray(r.keep)).map((r) => r.key))("%s keeps only permissions its base role has (no typos, no escalation)", (key) => {
    const d = roleDef(key)!;
    const base = RBAC_MATRIX[d.base!];
    for (const p of d.keep as readonly Permission[]) expect(base, `${key} keeps ${p}`).toContain(p);
  });

  it.each(ROLE_CATALOG.filter((r) => r.base).map((r) => r.key))("%s never has more than its base role and is not empty", (key) => {
    const d = roleDef(key)!;
    const eff = effectivePermissions(d.base!, key);
    for (const p of eff) expect(RBAC_MATRIX[d.base!]).toContain(p);
    expect(eff.size).toBeGreaterThan(0);
  });

  it("platform and group roles are not assignable by a school yet", () => {
    for (const r of ROLE_CATALOG.filter((x) => x.tier === "platform" || x.tier === "group")) { expect(r.base).toBeNull(); expect(r.assignable).toBe(false); }
    for (const base of ROLES) for (const r of designationsFor(base)) expect(r.tier === "platform" || r.tier === "group").toBe(false);
  });
});

describe("designations narrow, never widen", () => {
  const ctx = (role: Role, designation?: string | null) => ({ role, designation });

  it("no designation, an unknown one or one for another base role keeps the base role's rights", () => {
    for (const d of [null, undefined, "no_such_role", "librarian" /* admin_staff designation on a principal */]) {
      expect(effectivePermissions("principal", d).size).toBe(new Set(RBAC_MATRIX.principal).size);
    }
  });

  it("a vice principal does everything except the principal's final calls", () => {
    expect(canAs(ctx("principal", "vice_principal"), "exams:manage")).toBe(true);
    for (const p of ["finance:period_close", "procurement:payment_release", "billing:manage", "ai:governance"] as Permission[]) expect(canAs(ctx("principal", "vice_principal"), p)).toBe(false);
  });

  it("a librarian on admin staff cannot touch admissions, fees or the website", () => {
    for (const p of ["admissions:manage", "console:fees.write", "console:website.manage", "staff:manage"] as Permission[]) expect(canAs(ctx("admin_staff", "librarian"), p)).toBe(false);
    expect(() => assertPermission(ctx("admin_staff", "librarian"), "admissions:manage")).toThrow(/admissions:manage/);
  });

  it("a substitute teacher and a teaching assistant cannot enter marks", () => {
    expect(canAs(ctx("teacher", "substitute_teacher"), "exams:marks_enter")).toBe(false);
    expect(canAs(ctx("teacher", "teaching_assistant"), "exams:marks_enter")).toBe(false);
    expect(canAs(ctx("teacher", "class_teacher"), "exams:marks_enter")).toBe(true);
  });

  it("an authorised caregiver sees notices but cannot pay fees or message teachers", () => {
    expect(canAs(ctx("parent", "authorized_caregiver"), "announcements:read")).toBe(true);
    expect(canAs(ctx("parent", "authorized_caregiver"), "payments:pay_own_children")).toBe(false);
    expect(canAs(ctx("parent", "authorized_caregiver"), "messaging:participate")).toBe(false);
  });

  it("a driver opens the driver screen but no student records", () => {
    expect(canAs(ctx("admin_staff", "driver"), "transport:manage")).toBe(true);
    expect(canAs(ctx("admin_staff", "driver"), "sis:read")).toBe(false);
  });

  it("an exam controller cannot publish results (still the principal's call)", () => {
    expect(canAs(ctx("admin_staff", "exam_controller"), "exams:manage")).toBe(true);
    expect(canAs(ctx("admin_staff", "exam_controller"), "exams:publish")).toBe(false);
  });

  it("a designation never adds what the base role lacks", () => {
    expect(canAs(ctx("teacher", "vice_principal"), "billing:read")).toBe(false);
    expect(canAs(ctx("parent", "principal"), "sis:read")).toBe(false);
  });

  it("the console menu follows the designation", () => {
    const labels = (role: AdminRole, d?: string) => navFor(role, d).map((n) => n.label);
    expect(labels("admin_staff")).toContain("Fees & Tally");
    expect(labels("admin_staff", "transport_manager")).not.toContain("Fees & Tally");
    expect(labels("admin_staff", "transport_manager")).toContain("Command Centre");
  });
});
