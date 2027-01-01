import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { C, seedMulticampus, T, U } from "./multicampus-fixture";
import { MULTICAMPUS_CONTRACT_VERSION, MULTICAMPUS_EVENT_CONTRACT_VERSION, CAMPUS_EVENTS, resolveCampusCode, type CampusRef } from "@/lib/modules/multicampus/contract";
import { campusFilter, canAtCampus, canReadCampus, canWriteCampus, getCampusAccess, assertCampusRead, assertCampusWrite } from "@/lib/modules/multicampus/access";
import { createHash } from "node:crypto";
import { can, canAs, PERMISSIONS, RBAC_MATRIX, ROLES, type Role } from "@/lib/auth/rbac";
import { CORE_PLUGINS } from "@/lib/plugins/registry";
import "@/lib/auth/roleCatalog";

let db: PGlite;
beforeAll(async () => { db = await createDb(); await seedMulticampus(db); });
afterAll(async () => { await db.close(); });

const acc = (mode: "school_wide" | "scoped" | "unresolved" | "none" | "self_only", ids: string[] = [], suspended: string[] = [], designations: Record<string, string> = {}) =>
  ({ mode, campus_ids: ids, suspended_ids: suspended, designations });

describe("versioned contract", () => {
  it("is 1.1.0 (events stay at 1.0.0) and the plugin manifest declares exactly the events the SQL emits", () => {
    expect(MULTICAMPUS_CONTRACT_VERSION).toBe("1.1.0");
    expect(MULTICAMPUS_EVENT_CONTRACT_VERSION).toBe("1.0.0");
    const plugin = CORE_PLUGINS.find((p) => p.key === "core.multicampus")!;
    expect([...plugin.emitsEvents].sort()).toEqual([...CAMPUS_EVENTS].sort());
  });
  it("every event the database writes carries the contract version", async () => {
    const rpc = pgliteRpc(db);
    await rpc.rpc("campus_create_v1", { p_tenant: T.A, p_actor: U.pA, p_code: "evt", p_name: "Event Campus", p_attrs: {}, p_make_primary: false, p_now: "2026-06-15T10:00:00Z" });
    const rows = (await db.query<{ event_type: string; payload: { contract: string } }>("select event_type, payload from public.domain_events where event_type like 'campus.%'")).rows;
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) { expect(CAMPUS_EVENTS as readonly string[]).toContain(r.event_type); expect(r.payload.contract).toBe(MULTICAMPUS_EVENT_CONTRACT_VERSION); }
  });
});

describe("legacy campus_code mapping: the TypeScript helper and the database function agree", () => {
  it("resolves identically for every kind of input", async () => {
    const rpc = pgliteRpc(db);
    await rpc.rpc("campus_alias_set_v1", { p_tenant: T.A, p_actor: U.pA, p_alias: "old main", p_campus: C.main });
    const campuses = (await db.query<CampusRef>(`select id, code, status, is_primary from public.campuses where tenant_id = '${T.A}'`)).rows;
    const aliases = { "old main": C.main };
    for (const input of ["", " ", "main", " MAIN ", "North", "old main", "OLD MAIN", "south", "unknown", "main ", "evt", null as unknown as string]) {
      const sql = (await rpc.rpc("campus_resolve_code_v1", { p_tenant: T.A, p_code: input })).data as string | null;
      expect(resolveCampusCode(input, campuses, aliases), JSON.stringify(input)).toBe(sql);
    }
  });
  it("never resolves a closed campus, and never guesses", () => {
    const list: CampusRef[] = [{ id: "1", code: "a", status: "closed", is_primary: false }, { id: "2", code: "b", status: "active", is_primary: true }];
    expect(resolveCampusCode("a", list)).toBeNull();
    expect(resolveCampusCode("", list)).toBe("2");
    expect(resolveCampusCode("c", list)).toBeNull();
    expect(resolveCampusCode("", [{ id: "9", code: "z", status: "active", is_primary: false }])).toBeNull();
  });
});

describe("reusable campus-scope authorization helpers", () => {
  it("reads the live database answer on every call (no caching across revocation)", async () => {
    const rpc = pgliteRpc(db);
    expect((await getCampusAccess(rpc, T.A, U.cpMain)).mode).toBe("scoped");
    await db.exec(`update public.tenant_memberships set status = 'suspended' where user_id = '${U.cpMain}'`);
    expect((await getCampusAccess(rpc, T.A, U.cpMain)).mode).toBe("none");
    await db.exec(`update public.tenant_memberships set status = 'active' where user_id = '${U.cpMain}'`);
    expect(await getCampusAccess(rpc, T.A, U.cpMain)).toMatchObject({ mode: "scoped", campus_ids: [C.main] });
  });
  it("school-wide reaches everything including unattributed data; scoped only its campuses; the rest nothing", () => {
    const wide = acc("school_wide"), one = acc("scoped", ["c1"], ["c2"]);
    expect(canReadCampus(wide, "any")).toBe(true);
    expect(canReadCampus(wide, null)).toBe(true);
    expect(canReadCampus(one, "c1")).toBe(true);
    expect(canReadCampus(one, "c3")).toBe(false);
    expect(canReadCampus(one, null)).toBe(false);
    for (const m of ["unresolved", "none", "self_only"] as const) { expect(canReadCampus(acc(m), "c1"), m).toBe(false); expect(canReadCampus(acc(m), null), m).toBe(false); }
  });
  it("a suspended campus is readable but never writable", () => {
    const a = acc("scoped", ["c1", "c2"], ["c2"]);
    expect(canReadCampus(a, "c2")).toBe(true);
    expect(canWriteCampus(a, "c2")).toBe(false);
    expect(canWriteCampus(a, "c1")).toBe(true);
    expect(() => assertCampusRead(a, "c3")).toThrow(/forbidden/);
    expect(() => assertCampusWrite(a, "c2")).toThrow(/campus_suspended/);
  });
  it("gives list queries a filter that can only narrow", () => {
    expect(campusFilter(acc("school_wide"))).toBeNull();
    expect(campusFilter(acc("scoped", ["a", "b"]))).toEqual(["a", "b"]);
    for (const m of ["unresolved", "none", "self_only"] as const) expect(campusFilter(acc(m)), m).toEqual([]);
  });
  it("applies RBAC v2 at a campus: base role AND membership designation AND campus designation AND scope", () => {
    const principal = { role: "principal" as Role, designation: null };
    const a = acc("scoped", ["c1"], [], { c1: "vice_principal" });
    expect(canAtCampus(principal, a, "campus:manage", "c1")).toBe(false);   // vice_principal narrows the principal-only grant at that campus
    expect(canAtCampus(principal, a, "exams:manage", "c1")).toBe(true);
    expect(canAtCampus(principal, a, "exams:manage", "c2")).toBe(false);    // outside the scope
    expect(canAtCampus(principal, acc("school_wide"), "campus:manage", "any")).toBe(true);
    // a campus designation can never add a right the base role lacks
    expect(canAtCampus({ role: "teacher" as Role, designation: null }, acc("scoped", ["c1"], [], { c1: "vice_principal" }), "exams:publish", "c1")).toBe(false);
  });
});

describe("RBAC regression", () => {
  it("adds only campus permissions, and gives teachers, parents and students none of them", () => {
    const campus = PERMISSIONS.filter((p) => p.startsWith("campus:"));
    expect(campus.sort()).toEqual(["campus:approve", "campus:manage", "campus:read", "campus:request"]);
    for (const r of ["teacher", "parent", "student"] as Role[]) for (const p of campus) expect(can(r, p), `${r} ${p}`).toBe(false);
    for (const p of ["campus:manage", "campus:approve"] as const) for (const r of ROLES) expect(can(r, p), `${r} ${p}`).toBe(r === "principal" || r === "super_admin");
    expect(can("admin_staff", "campus:request")).toBe(true);
    expect(can("accountant", "campus:read")).toBe(true);
    expect(can("trustee", "campus:read")).toBe(true);
    expect(can("trustee", "campus:request")).toBe(false);
  });
  it("leaves every pre-existing grant exactly as it was", () => {
    // Re-pinned on the backend integration trial after every backend module was merged. Before pinning, each role's matrix was compared with the
    // integration baseline (4bbab270) plus what each merged module branch added: the two sets were identical. The pin covers every non-campus grant,
    // so any later change to a grant has to be made here on purpose.
    // Re-pinned again when origin/main (authz-v2: workflow, approvals, guardian-verify, transfer and promotion grants) was merged in. The merged
    // matrix was checked to equal the integration matrix plus main's grants exactly: nothing removed, nothing new that neither side had.
    // Re-pinned once more when repeated entries were removed from the permission lists (737c7df): the principal and super_admin lists named four
    // permissions twice (246 entries, 242 distinct). Checked against the previous lists: the set of permissions is identical for every role, only
    // the duplicates are gone, and the six other roles did not change.
    // Re-pinned for marks maker-checker (migration 20270101000540): teachers lost exams:marks_verify (54 -> 53 permissions). Checked against the
    // previous list: that one permission is the only difference, and the other seven roles are unchanged.
    const BASELINE: Record<string, [number, string]> = {
      super_admin: [242, "e10e0e9a51d19fdf"], principal: [242, "e10e0e9a51d19fdf"], admin_staff: [166, "b67c7169f128b8da"],
      trustee: [25, "00c023923c65f390"], accountant: [48, "a4b3dbc5afbd3f22"], teacher: [53, "b6ec5c2f8cf17986"],
      parent: [34, "4d883c0562c49251"], student: [25, "d8f9d7a1468633af"],
    };
    for (const r of ROLES) {
      const list = RBAC_MATRIX[r].filter((p) => !p.startsWith("campus:")).sort();
      expect([list.length, createHash("sha256").update(list.join("|")).digest("hex").slice(0, 16)], r).toEqual(BASELINE[r]);
    }
    expect(can("teacher", "exams:marks_enter")).toBe(true);
    expect(can("parent", "payments:pay_own_children")).toBe(true);
    expect(canAs({ role: "admin_staff", designation: "librarian" }, "campus:request")).toBe(false); // designations still narrow
  });
});
