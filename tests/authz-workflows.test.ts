import { describe, expect, it } from "vitest";
import { PERMISSIONS, RBAC_MATRIX, ROLES, type Role } from "@/lib/auth/rbac";
import { allows, decideApproval } from "@/lib/authz/engine";
import { buildPrincipal, type PrincipalFacts } from "@/lib/authz/principal";
import { KIND, KINDS, RAISE_SCHEMA, REQUEST_KINDS, decisionError } from "@/lib/modules/workflows/kinds";
import { createWorkflowService } from "@/lib/modules/workflows/service";
import { DEPARTMENTS, portalsFor, resolveDepartment } from "@/lib/portals/families";
import { decideExtraRole, decideGrant } from "@/lib/admin/roleAssign";

const A = "00000000-0000-4000-8000-0000000000a1";
const ME = "10000000-0000-4000-8000-000000000001", OTHER = "10000000-0000-4000-8000-000000000002";
const P = (base: Role, designation: string | null = null, over: Partial<PrincipalFacts> = {}) => buildPrincipal({
  userId: ME, tenantId: A, tenantActive: true, membershipActive: true, membership: { base, designation }, extraRoles: [], scopes: [], grants: [], teacherSections: [], children: [], ...over,
});

describe("workflow kinds", () => {
  it("every raise and decide permission is a real permission, and deciding is never the same right as raising", () => {
    for (const k of KINDS) {
      expect(PERMISSIONS, k).toContain(KIND[k].raise);
      expect(PERMISSIONS, k).toContain(KIND[k].decide);
      expect(KIND[k].raise, k).not.toBe(KIND[k].decide);
    }
  });
  it("by default only the principal (and DronaIQ's school super admin) decide; staff raise", () => {
    for (const k of KINDS) for (const base of ROLES) {
      const decides = RBAC_MATRIX[base].includes(KIND[k].decide);
      if (["parent", "student", "trustee", "teacher", "accountant"].includes(base)) expect(decides, `${base} decides ${k}`).toBe(false);
    }
    expect(allows(P("teacher"), KIND.student_transfer.raise)).toBe(true);
    expect(allows(P("teacher"), KIND.student_transfer.decide)).toBe(false);
    expect(allows(P("admin_staff"), KIND.guardian_verification.decide)).toBe(true); // the office verifies guardians
  });
  it("whoever raises a request can never decide it, even a principal", () => {
    for (const k of REQUEST_KINDS) expect(decideApproval(P("principal"), KIND[k].decide, { tenantId: A, requestedBy: ME }).allow, k).toBe(false);
  });
  it("forms reject junk: unknown fields are dropped, bad ids and dates refused, grants capped at 90 days", () => {
    expect(RAISE_SCHEMA.access_grant.safeParse({ membershipId: OTHER, permission: "exams:publish", days: 91, reason: "Results" }).success).toBe(false);
    expect(RAISE_SCHEMA.access_grant.safeParse({ membershipId: "x", permission: "exams:publish", days: 3, reason: "Results" }).success).toBe(false);
    expect(RAISE_SCHEMA.student_transfer.safeParse({ transferKind: "outgoing", studentId: OTHER, reason: "Moving", effectiveOn: "2027-13-40", destinationSchool: "X" }).success).toBe(false);
    expect(RAISE_SCHEMA.student_transfer.safeParse({ transferKind: "teleport", studentId: OTHER, reason: "Moving", effectiveOn: "2027-01-01" }).success).toBe(false);
    const ok = RAISE_SCHEMA.substitution.parse({ timetableSlotId: OTHER, substitutionDate: "2027-01-05", absentStaffId: OTHER, substituteStaffId: ME, reason: "Sick", tenantId: "evil" });
    expect("tenantId" in ok).toBe(false);
  });
  it("database refusals become plain messages, never raw text", () => {
    expect(decisionError("42501").status).toBe(403);
    expect(decisionError("P0409").status).toBe(409);
    expect(decisionError("XX000").message).not.toContain("XX000");
  });
});

/** A tiny stand-in for the Supabase client: records calls, answers from a table of canned rows. */
function fakeDb(rows: Record<string, Record<string, unknown> | null>, rpcError: { code: string } | null = null) {
  const calls: string[] = [];
  const builder = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gt", "is", "in", "order", "limit", "update", "insert", "neq"]) b[m] = () => b;
    b.maybeSingle = async () => ({ data: rows[table] ?? null, error: null });
    b.single = async () => ({ data: rows[table] ?? null, error: null });
    return b;
  };
  return { calls, db: { from: (t: string) => { calls.push(`from:${t}`); return builder(t); }, rpc: async (fn: string) => { calls.push(`rpc:${fn}`); return { data: null, error: rpcError }; } } };
}

describe("workflow service", () => {
  const request = (over: Record<string, unknown> = {}) => ({ id: OTHER, kind: "student_transfer", title: "Transfer", status: "pending", requested_by: OTHER, subject_user_id: null, campus_id: null, department_kind: null,
    created_at: "2026-12-17", expires_at: "2027-01-17", decided_by: null, decision_note: null, payload: {}, ...over });

  it("refuses the requester before the database is asked", async () => {
    const f = fakeDb({ approval_requests: request({ requested_by: ME }) });
    await expect(createWorkflowService(f.db as never).decide(P("principal"), OTHER, "approved", "")).rejects.toMatchObject({ status: 403 });
    expect(f.calls).not.toContain("rpc:approval_decide");
  });
  it("refuses a decider without the right, and a grant the decider does not hold", async () => {
    const f = fakeDb({ approval_requests: request() });
    await expect(createWorkflowService(f.db as never).decide(P("teacher"), OTHER, "approved", "")).rejects.toMatchObject({ status: 403 });
    const g = fakeDb({ approval_requests: request({ kind: "access_grant", payload: { permission: "root:all" } }) });
    await expect(createWorkflowService(g.db as never).decide(P("principal"), OTHER, "approved", "")).rejects.toMatchObject({ status: 403 });
    expect(g.calls).not.toContain("rpc:approval_decide");
  });
  it("lets the principal decide someone else's request, and maps a database refusal to 403", async () => {
    const ok = fakeDb({ approval_requests: request() });
    await expect(createWorkflowService(ok.db as never).decide(P("principal"), OTHER, "approved", "fine")).resolves.toEqual({ id: OTHER, status: "approved" });
    expect(ok.calls).toContain("rpc:approval_decide");
    const no = fakeDb({ approval_requests: request() }, { code: "42501" });
    await expect(createWorkflowService(no.db as never).decide(P("principal"), OTHER, "approved", "")).rejects.toMatchObject({ status: 403 });
  });
  it("cannot reach another school's request", async () => {
    const f = fakeDb({});
    await expect(createWorkflowService(f.db as never).decide(P("principal"), OTHER, "approved", "")).rejects.toMatchObject({ status: 404 });
  });
  it("refuses to raise a kind the role may not raise", async () => {
    await expect(createWorkflowService(fakeDb({}).db as never).raise(P("parent"), "student_transfer", {})).rejects.toMatchObject({ status: 403 });
    await expect(createWorkflowService(fakeDb({}).db as never).raise(P("principal"), "launch_missiles", {})).rejects.toMatchObject({ status: 400 });
  });
});

describe("portal families", () => {
  it("a principal opens every department; a parent opens none", () => {
    for (const d of DEPARTMENTS) expect(resolveDepartment(P("principal"), d.key), d.key).not.toBeNull();
    for (const d of DEPARTMENTS) expect(resolveDepartment(P("parent"), d.key), d.key).toBeNull();
  });
  it("a librarian opens the library, not the medical room; a teacher opens neither", () => {
    expect(resolveDepartment(P("admin_staff", "librarian"), "library")).not.toBeNull();
    expect(resolveDepartment(P("admin_staff", "librarian"), "medical")).toBeNull();
    expect(resolveDepartment(P("teacher"), "library")).toBeNull();
    expect(resolveDepartment(P("admin_staff", "nurse"), "medical")).not.toBeNull();
  });
  it("an exam controller raises promotions but does not decide them", () => {
    const d = resolveDepartment(P("admin_staff", "exam_controller"), "examinations")!;
    expect(d.canRaise).toContain("promotion");
    expect(d.canDecide).not.toContain("promotion");
  });
  it("links only to screens the person may open", () => {
    const d = resolveDepartment(P("admin_staff", "transport_manager"), "transport")!;
    for (const m of d.modules) expect(m.needs.some((x) => allows(P("admin_staff", "transport_manager"), x))).toBe(true);
    expect(resolveDepartment(P("admin_staff", "receptionist"), "transport")).toBeNull();
  });
  it("one account with two roles sees both portals", () => {
    const both = P("teacher", null, { extraRoles: [{ id: "r", base: "parent", designation: null, startsAt: null, endsAt: null }] });
    const keys = portalsFor(both).map((x) => x.key);
    expect(keys).toContain("teacher");
    expect(keys).toContain("parent");
    expect(portalsFor(P("teacher")).map((x) => x.key)).not.toContain("parent");
    expect(portalsFor(P("principal")).map((x) => x.key)).not.toContain("teacher"); // permissions alone never open a role portal
  });
  it("an unknown department is not a portal", () => {
    expect(resolveDepartment(P("principal"), "secret-lab")).toBeNull();
  });
});

describe("console rules for extra roles and temporary access", () => {
  const target = { userId: OTHER, role: "teacher", status: "active", designation: null };
  const base = { actorUserId: ME, target, base: "parent", designation: "", endsOn: "", today: "2026-12-17" };
  it("adds a second role to the same account, never to yourself, never DronaIQ-only roles, never the main role again", () => {
    expect(decideExtraRole(base)).toEqual({ ok: true, base: "parent", designation: null, endsAt: null });
    expect(decideExtraRole({ ...base, target: { ...target, userId: ME } }).ok).toBe(false);
    expect(decideExtraRole({ ...base, base: "super_admin" }).ok).toBe(false);
    expect(decideExtraRole({ ...base, base: "teacher" }).ok).toBe(false);
    expect(decideExtraRole({ ...base, base: "admin_staff", designation: "librarian" }).ok).toBe(true);
    expect(decideExtraRole({ ...base, base: "admin_staff", designation: "father" }).ok).toBe(false);
    expect(decideExtraRole({ ...base, endsOn: "2026-12-01" }).ok).toBe(false);
    expect(decideExtraRole({ ...base, target: { ...target, status: "invited" } }).ok).toBe(false);
  });
  it("gives temporary access only within the rules", () => {
    const g = { actorUserId: ME, target: { userId: OTHER, status: "active" }, permission: "exams:publish", days: 7, reason: "Results week" };
    expect(decideGrant(g, () => true)).toEqual({ ok: true });
    expect(decideGrant({ ...g, days: 91 }, () => true).ok).toBe(false);
    expect(decideGrant({ ...g, reason: "x" }, () => true).ok).toBe(false);
    expect(decideGrant({ ...g, target: { userId: ME, status: "active" } }, () => true).ok).toBe(false);
    expect(decideGrant(g, () => false).ok).toBe(false);
  });
});

describe("remediation of the pre-merge audit (H2, M3, L2)", () => {
  const MEM = "20000000-0000-4000-8000-000000000001";
  const grant = (over: Record<string, unknown> = {}) => ({ membershipId: MEM, permission: "exams:marks_read", days: 3, reason: "Cover for exams", ...over });
  const principal = P("principal");
  const failure = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return e as { status?: number }; } };

  it("temporary access limited to a class, section, student, campus or department is refused (not enforced by the pages yet)", async () => {
    const f = fakeDb({});
    for (const scopeKind of ["class", "section", "student", "campus", "department", "subject"]) {
      const e = await failure(createWorkflowService(f.db as never).raise(principal, "access_grant", grant({ scopeKind, scopeRef: OTHER })));
      expect(e?.status, scopeKind).toBe(400);
    }
    expect((await failure(createWorkflowService(f.db as never).raise(principal, "access_grant", grant({ scopeRef: OTHER }))))?.status).toBe(400);
  });
  it("permissions that must never be lent out are refused when raising, and by the grant form", async () => {
    const f = fakeDb({});
    for (const permission of ["access:grant", "roles:assign_extra", "org:manage", "approvals:decide", "console:roles.manage"]) {
      expect((await failure(createWorkflowService(f.db as never).raise(principal, "access_grant", grant({ permission }))))?.status, permission).toBe(400);
    }
  });
  it("the inbox applies the permission filter before any cap: a decidable request is not hidden behind 200 newer ones the person cannot decide", async () => {
    const mk = (i: number, requestedBy: string) => ({ id: `30000000-0000-4000-8000-${String(i).padStart(12, "0")}`, kind: "promotion", title: "Request for approval", status: "pending", requested_by: requestedBy, subject_user_id: null, campus_id: null,
      department_kind: null, created_at: "2026-12-17", expires_at: "2027-01-17", decided_by: null, decision_note: null });
    // the 200 newest were raised by the principal themself (nobody decides their own request); the 201st is someone else's
    const rows = [...Array.from({ length: 200 }, (_, i) => mk(i, ME)), mk(999, OTHER)];
    const db = { from: () => { let from = 0, to = 0; const b: Record<string, unknown> = {}; for (const m of ["select", "eq", "gt", "order"]) b[m] = () => b; b.range = (a: number, z: number) => { from = a; to = z; return b; };
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows.slice(from, to + 1), error: null }).then(ok); return b; } };
    const inbox = await createWorkflowService(db as never).inbox(principal);
    expect(inbox.map((r) => r.id)).toEqual([mk(999, OTHER).id]);
    expect(await createWorkflowService(db as never).inbox(P("teacher"))).toEqual([]);
  });
});
