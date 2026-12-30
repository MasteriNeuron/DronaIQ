import { describe, expect, it } from "vitest";
import { PERMISSIONS, RBAC_MATRIX, ROLES, canAs, type Permission, type Role } from "@/lib/auth/rbac";
import { ROLE_CATALOG } from "@/lib/auth/roleCatalog";
import { allows, dataScope, decide, decideApproval, heldPermissions, mayGrant, type Principal } from "@/lib/authz/engine";
import { buildPrincipal, type PrincipalFacts } from "@/lib/authz/principal";
import { GROUP_MATRIX, GROUP_ROLES, HQ_MATRIX, HQ_ROLES, groupSource, hqCan, mayChangeHqRole } from "@/lib/authz/org";

const A = "school-a", B = "school-b", ME = "user-me", OTHER = "user-other";
const NOW = new Date("2026-12-17T12:00:00Z");
const facts = (over: Partial<PrincipalFacts> = {}): PrincipalFacts => ({
  userId: ME, tenantId: A, tenantActive: true, membershipActive: true, membership: { base: "teacher", designation: null },
  extraRoles: [], scopes: [], grants: [], teacherSections: [], children: [], ...over,
});
const P = (over: Partial<PrincipalFacts> = {}) => buildPrincipal(facts(over));

describe("backward compatibility", () => {
  it("with only a membership, every role and designation decides exactly as canAs did", () => {
    for (const base of ROLES) {
      const designations: (string | null)[] = [null, ...ROLE_CATALOG.filter((r) => r.base === base).map((r) => r.key)];
      for (const d of designations) {
        const p = P({ membership: { base, designation: d } });
        for (const perm of PERMISSIONS) expect(allows(p, perm, undefined, NOW), `${base}/${d}/${perm}`).toBe(canAs({ role: base, designation: d }, perm));
      }
    }
  });
});

describe("tenant isolation and status", () => {
  it("never decides about another school, whatever the role", () => {
    expect(decide(P({ membership: { base: "principal", designation: null } }), "sis:read", { tenantId: B }, NOW)).toEqual({ allow: false, reason: "other_school" });
  });
  it("a suspended school or membership gets nothing", () => {
    expect(decide(P({ membership: { base: "principal", designation: null }, tenantActive: false }), "sis:read", undefined, NOW)).toEqual({ allow: false, reason: "school_suspended" });
    expect(decide(P({ membership: { base: "principal", designation: null }, membershipActive: false }), "sis:read", undefined, NOW)).toEqual({ allow: false, reason: "membership_inactive" });
  });
  it("no principal is unauthenticated", () => {
    expect(decide(null, "sis:read")).toEqual({ allow: false, reason: "unauthenticated" });
  });
});

describe("more than one role, one account", () => {
  it("a teacher who is also a parent can pay her child's fees, only for her own children", () => {
    const p = P({ extraRoles: [{ id: "r1", base: "parent", designation: null, startsAt: null, endsAt: null }], children: ["kid-1"] });
    expect(allows(p, "payments:pay_own_children", undefined, NOW)).toBe(true);
    expect(allows(p, "payments:pay_own_children", { tenantId: A, studentId: "kid-1" }, NOW)).toBe(true);
    expect(decide(p, "payments:pay_own_children", { tenantId: A, studentId: "kid-2" }, NOW)).toEqual({ allow: false, reason: "out_of_scope" });
    expect(allows(p, "exams:marks_enter", undefined, NOW)).toBe(true); // still a teacher
  });
  it("an extra role stops at its end date, without waiting for any sweep", () => {
    const p = P({ extraRoles: [{ id: "r1", base: "admin_staff", designation: "librarian", startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-10T00:00:00Z" }] });
    expect(allows(p, "campus_life:record", undefined, new Date("2026-12-05T00:00:00Z"))).toBe(true);
    expect(allows(p, "staff:read", undefined, NOW)).toBe(false);
  });
});

describe("scopes (ABAC)", () => {
  it("a teacher reaches only the sections she teaches", () => {
    const p = P({ teacherSections: ["sec-5a"] });
    expect(allows(p, "attendance:mark", { tenantId: A, sectionId: "sec-5a" }, NOW)).toBe(true);
    expect(decide(p, "attendance:mark", { tenantId: A, sectionId: "sec-6b" }, NOW)).toEqual({ allow: false, reason: "out_of_scope" });
    expect(decide(p, "attendance:mark", { tenantId: A }, NOW)).toEqual({ allow: false, reason: "out_of_scope" }); // school-wide record
  });
  it("a head of department reaches only their department", () => {
    const p = P({ membership: { base: "admin_staff", designation: "hod" }, scopes: [{ roleId: null, kind: "department", refId: "dept-science" }] });
    expect(allows(p, "exams:manage", { tenantId: A, departmentId: "dept-science" }, NOW)).toBe(true);
    expect(allows(p, "exams:manage", { tenantId: A, departmentId: "dept-arts" }, NOW)).toBe(false);
  });
  it("a principal pinned to one campus runs that campus only", () => {
    const p = P({ membership: { base: "principal", designation: null }, scopes: [{ roleId: null, kind: "campus", refId: "north" }] });
    expect(allows(p, "sis:write", { tenantId: A, campusId: "north" }, NOW)).toBe(true);
    expect(allows(p, "sis:write", { tenantId: A, campusId: "south" }, NOW)).toBe(false);
    expect(dataScope(p, "sis:write", NOW)).toEqual({ all: false, reach: expect.anything() as never });
  });
  it("an unpinned principal reaches the whole school", () => {
    const p = P({ membership: { base: "principal", designation: null } });
    expect(allows(p, "sis:write", { tenantId: A, campusId: "anything" }, NOW)).toBe(true);
    expect(dataScope(p, "sis:write", NOW)).toEqual({ all: true });
  });
  it("lists are filtered by the union of every role's reach", () => {
    const p = P({ teacherSections: ["s1"], grants: [{ permission: "attendance:read", scopeKind: "section", scopeRef: "s2", startsAt: "2026-12-01T00:00:00Z", expiresAt: "2026-12-30T00:00:00Z", revokedAt: null }] });
    const d = dataScope(p, "attendance:read", NOW);
    expect(d.all).toBe(false);
    if (!d.all) expect([...d.reach.sections].sort()).toEqual(["s1", "s2"]);
  });
});

describe("temporary grants", () => {
  const g = (over: Record<string, unknown> = {}) => ({ permission: "exams:publish", scopeKind: "school", scopeRef: null, startsAt: "2026-12-10T00:00:00Z", expiresAt: "2026-12-20T00:00:00Z", revokedAt: null, ...over });
  it("add one permission for their window only", () => {
    const p = P({ membership: { base: "admin_staff", designation: null }, grants: [g()] });
    expect(allows(p, "exams:publish", undefined, NOW)).toBe(true);
    expect(allows(p, "exams:publish", undefined, new Date("2026-12-21T00:00:00Z"))).toBe(false);
    expect(allows(p, "exams:publish", undefined, new Date("2026-12-09T00:00:00Z"))).toBe(false);
    expect(allows(p, "payroll:approve", undefined, NOW)).toBe(false);
  });
  it("revoked or unknown permissions give nothing", () => {
    expect(allows(P({ grants: [g({ revokedAt: "2026-12-11T00:00:00Z" })] }), "exams:publish", undefined, NOW)).toBe(false);
    expect(heldPermissions(P({ grants: [g({ permission: "root:everything" })] }), NOW).has("root:everything" as Permission)).toBe(false);
  });
  it("a scoped grant reaches only its scope", () => {
    const p = P({ grants: [g({ permission: "exams:marks_read", scopeKind: "section", scopeRef: "s9" })] });
    expect(allows(p, "exams:marks_read", { tenantId: A, sectionId: "s9" }, NOW)).toBe(true);
  });
  it("only someone who may grant, and holds the right school-wide, can hand it out", () => {
    expect(mayGrant(P({ membership: { base: "principal", designation: null } }), "exams:publish", NOW)).toBe(true);
    expect(mayGrant(P({ membership: { base: "admin_staff", designation: null } }), "exams:manage", NOW)).toBe(false);
    expect(mayGrant(P({ membership: { base: "principal", designation: "vice_principal" } }), "exams:publish", NOW)).toBe(false);
    expect(mayGrant(P({ membership: { base: "principal", designation: null } }), "not:a_permission", NOW)).toBe(false);
    // a campus-pinned principal cannot launder a school-wide right
    expect(mayGrant(P({ membership: { base: "principal", designation: null }, scopes: [{ roleId: null, kind: "campus", refId: "north" }] }), "exams:publish", NOW)).toBe(false);
  });
});

describe("separation of duties", () => {
  const principal = P({ membership: { base: "principal", designation: null } });
  it("never the requester or the person the request is about", () => {
    expect(decideApproval(principal, "leave:approve", { tenantId: A, requestedBy: ME }, NOW)).toEqual({ allow: false, reason: "self_decision" });
    expect(decideApproval(principal, "leave:approve", { tenantId: A, requestedBy: OTHER, subjectUserId: ME }, NOW)).toEqual({ allow: false, reason: "subject_decision" });
    expect(decideApproval(principal, "leave:approve", { tenantId: B, requestedBy: OTHER }, NOW)).toEqual({ allow: false, reason: "other_school" });
    expect(decideApproval(principal, "leave:approve", { tenantId: A, requestedBy: OTHER, subjectUserId: OTHER }, NOW).allow).toBe(true);
  });
  it("needs the decide permission, within scope", () => {
    expect(decideApproval(P({ membership: { base: "admin_staff", designation: null } }), "leave:approve", { tenantId: A, requestedBy: OTHER }, NOW)).toEqual({ allow: false, reason: "missing_permission" });
    const north = P({ membership: { base: "principal", designation: null }, scopes: [{ roleId: null, kind: "campus", refId: "north" }] });
    expect(decideApproval(north, "transfers:approve", { tenantId: A, requestedBy: OTHER, campusId: "north" }, NOW).allow).toBe(true);
    expect(decideApproval(north, "transfers:approve", { tenantId: A, requestedBy: OTHER, campusId: "south" }, NOW).allow).toBe(false);
    expect(decideApproval(north, "transfers:approve", { tenantId: A, requestedBy: OTHER }, NOW).allow).toBe(false); // school-wide request
  });
  it("nobody below the principal decides by default; a vice principal cannot approve payroll", () => {
    for (const base of ["admin_staff", "accountant", "teacher", "parent", "student", "trustee"] as Role[]) {
      for (const perm of ["approvals:decide", "leave:approve", "payroll:approve", "transfers:approve", "access:grant"] as Permission[]) expect(RBAC_MATRIX[base], `${base}/${perm}`).not.toContain(perm);
    }
    expect(allows(P({ membership: { base: "principal", designation: "vice_principal" } }), "payroll:approve", undefined, NOW)).toBe(false);
  });
});

describe("HQ and group roles", () => {
  it("only the owner manages DronaIQ staff, and nobody changes their own role", () => {
    for (const r of HQ_ROLES) expect(hqCan(r, "hq:admins.manage"), r).toBe(r === "owner");
    expect(mayChangeHqRole({ userId: ME, role: "owner" }, { userId: ME }, "support")).toEqual({ ok: false, message: expect.anything() as never });
    expect(mayChangeHqRole({ userId: ME, role: "super_admin" }, { userId: OTHER }, "support").ok).toBe(false);
    expect(mayChangeHqRole({ userId: ME, role: "owner" }, { userId: OTHER }, "support").ok).toBe(true);
  });
  it("the auditor and support only read; billing never touches support; a missing role keeps today's rights", () => {
    expect(HQ_MATRIX.auditor.every((p) => p.endsWith(".read"))).toBe(true);
    expect(HQ_MATRIX.support).not.toContain("hq:billing.manage");
    expect(HQ_MATRIX.billing).not.toContain("hq:support.reply");
    expect(hqCan(undefined, "hq:schools.manage")).toBe(true);
    expect(hqCan(undefined, "hq:admins.manage")).toBe(false);
  });
  it("group roles are read-only in their schools", () => {
    for (const r of GROUP_ROLES) for (const perm of GROUP_MATRIX[r]) expect(perm, `${r}/${perm}`).toMatch(/(read|\.view)$/);
    const chairman: Principal = { userId: ME, tenantId: A, tenantActive: true, membershipActive: true, sources: [groupSource("chairman", "Trust")] };
    expect(allows(chairman, "mis:read", { tenantId: A }, NOW)).toBe(true);
    expect(allows(chairman, "sis:write", { tenantId: A }, NOW)).toBe(false);
    expect(allows(chairman, "mis:read", { tenantId: B }, NOW)).toBe(false);
  });
});
