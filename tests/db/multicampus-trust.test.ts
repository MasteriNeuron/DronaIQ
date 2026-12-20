import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError } from "@/lib/db/rpc";
import { C, MEM, NOW, seedMulticampus, T, U } from "./multicampus-fixture";

let db: PGlite;
const run = <R = unknown>(fn: string, args: Record<string, unknown>) => call<R>(pgliteRpc(db), fn, args);
async function code(p: Promise<unknown>): Promise<string> {
  try { await p; } catch (e) { if (e instanceof RpcError) return e.code ?? "no-code"; throw e; }
  throw new Error("expected the call to fail");
}
const q = async <R extends Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const IN30 = "2026-07-15T10:00:00Z";
const IN400 = "2027-08-15T10:00:00Z";

let X: string, Y: string;                       // two trusts
let mAnalyst: string, mY: string;
type Report = { schools: { tenant_id: string; suppressed: boolean; students?: number; level: string; campuses: { code: string; suppressed: boolean; students?: number }[] }[]; suppressed_schools: number; totals: Record<string, number>; min_group_size: number };
const report = (user: string, trust = X, now = NOW) => run<Report>("trust_report_v1", { p_user: user, p_trust: trust, p_now: now });
const grant = (tenant: string, member: string, level = "school_summary", campuses: string[] | null = null, expires = IN30, actor = U.pA) =>
  run<string>("trust_grant_create_v1", { p_tenant: tenant, p_actor: actor, p_trust_membership: member, p_level: level, p_campus_ids: campuses, p_expires_at: expires, p_now: NOW });
const link = async (tenant: string, proposer: string, accepter: string, trust = X) => {
  await run("trust_school_propose_v1", { p_trust: trust, p_actor: proposer, p_tenant: tenant, p_now: NOW });
  await run("trust_school_decide_v1", { p_tenant: tenant, p_actor: accepter, p_accept: true, p_now: NOW });
};

beforeAll(async () => {
  db = await createDb();
  await seedMulticampus(db);
  X = await run<string>("trust_create_v1", { p_actor: U.platform, p_slug: "alpha-trust", p_name: "Alpha Education Trust", p_owners: [U.owner1, U.owner2], p_now: NOW });
  Y = await run<string>("trust_create_v1", { p_actor: U.platform, p_slug: "beta-trust", p_name: "Beta Trust", p_owners: [U.owner9], p_now: NOW });
  await run("trust_member_set_v1", { p_trust: X, p_actor: U.owner1, p_user: U.tAdmin, p_role: "trust_admin", p_status: "active", p_now: NOW });
  await run("trust_member_set_v1", { p_trust: X, p_actor: U.owner1, p_user: U.tAnalyst, p_role: "trust_analyst", p_status: "active", p_now: NOW });
  const ids = await q<{ id: string; user_id: string; trust_id: string }>("select id, user_id, trust_id from public.trust_memberships");
  const m = (u: string, t: string) => ids.find((r) => r.user_id === u && r.trust_id === t)!.id;
  mAnalyst = m(U.tAnalyst, X); mY = m(U.owner9, Y);
});
afterAll(async () => { await db.close(); });

describe("creating and administering a trust", () => {
  it("only DronaIQ platform staff create a trust, with at least one owner", async () => {
    expect(await code(run("trust_create_v1", { p_actor: U.pA, p_slug: "nope-trust", p_name: "No", p_owners: [U.pA], p_now: NOW }))).toBe("42501");
    expect(await code(run("trust_create_v1", { p_actor: U.platform, p_slug: "empty-trust", p_name: "Empty", p_owners: [], p_now: NOW }))).toBe("22023");
    expect(await code(run("trust_create_v1", { p_actor: U.platform, p_slug: "Bad Slug", p_name: "Bad", p_owners: [U.owner1], p_now: NOW }))).toBe("23514");
    expect(await code(run("trust_create_v1", { p_actor: U.platform, p_slug: "alpha-trust", p_name: "Dup", p_owners: [U.owner1], p_now: NOW }))).toBe("23505");
  });
  it("being a trust member opens nothing by itself: no school appears without a grant", async () => {
    for (const u of [U.owner1, U.tAdmin, U.tAnalyst]) {
      const r = await report(u);
      expect(r.schools, u).toEqual([]);
      expect(r.totals).toMatchObject({ students: 0 });
    }
    expect(await run("trust_access_v1", { p_user: U.owner1, p_trust: X, p_now: NOW })).toEqual([]);
  });
  it("only an active member of THIS trust can read it, and nobody else can name it", async () => {
    for (const u of [U.outsider, U.pA, U.owner9]) expect(await code(report(u)), u).toBe("42501");
    expect(await code(report(U.owner1, Y))).toBe("42501");
    expect(await code(run("trust_overview_v1", { p_user: U.owner9, p_trust: X }))).toBe("42501");
    const ov = await run<{ members: unknown[] | null; pending_requests: unknown | null; role: string }>("trust_overview_v1", { p_user: U.tAnalyst, p_trust: X });
    expect(ov.role).toBe("trust_analyst");
    expect(ov.members).toBeNull();            // analysts do not see who administers the trust
    expect(ov.pending_requests).toBeNull();
    expect(((await run<{ members: unknown[] }>("trust_overview_v1", { p_user: U.owner1, p_trust: X })).members).length).toBe(4);
  });
  it("owners manage admins and analysts directly, never other owners, and analysts manage nobody", async () => {
    expect(await code(run("trust_member_set_v1", { p_trust: X, p_actor: U.tAnalyst, p_user: U.outsider, p_role: "trust_analyst", p_status: "active", p_now: NOW }))).toBe("42501");
    expect(await code(run("trust_member_set_v1", { p_trust: X, p_actor: U.tAdmin, p_user: U.outsider, p_role: "trust_analyst", p_status: "active", p_now: NOW }))).toBe("42501");
    expect(await code(run("trust_member_set_v1", { p_trust: X, p_actor: U.owner1, p_user: U.owner2, p_role: "trust_analyst", p_status: "active", p_now: NOW }))).toBe("P0409");
    expect(await code(run("trust_member_set_v1", { p_trust: X, p_actor: U.owner1, p_user: U.outsider, p_role: "trust_owner", p_status: "active", p_now: NOW }))).toBe("22023");
    expect(await code(run("trust_member_set_v1", { p_trust: X, p_actor: U.owner9, p_user: U.outsider, p_role: "trust_analyst", p_status: "active", p_now: NOW }))).toBe("42501");
  });
});

describe("linking a school needs both sides", () => {
  it("the trust proposes, the school's school-wide principal accepts, and nobody else can", async () => {
    expect(await code(run("trust_school_propose_v1", { p_trust: X, p_actor: U.tAnalyst, p_tenant: T.A, p_now: NOW }))).toBe("42501");
    expect(await code(run("trust_school_propose_v1", { p_trust: X, p_actor: U.pA, p_tenant: T.A, p_now: NOW }))).toBe("42501"); // a school principal is not a trust member
    await run("trust_school_propose_v1", { p_trust: X, p_actor: U.tAdmin, p_tenant: T.A, p_now: NOW });
    expect(await code(run("trust_school_propose_v1", { p_trust: Y, p_actor: U.owner9, p_tenant: T.A, p_now: NOW }))).toBe("P0409"); // a school belongs to one trust at a time, and the refusal does not say why
    for (const [actor, why] of [[U.pB, "another school's principal"], [U.cpMain, "a campus-scoped principal"], [U.office, "office staff"], [U.owner1, "a trust owner"], [U.teacher, "a teacher"]] as const) {
      expect(await code(run("trust_school_decide_v1", { p_tenant: T.A, p_actor: actor, p_accept: true, p_now: NOW })), why).toBe("42501");
    }
    expect(await q("select status from public.trust_schools where tenant_id = '" + T.A + "'")).toEqual([{ status: "proposed" }]);
    await run("trust_school_decide_v1", { p_tenant: T.A, p_actor: U.pA, p_accept: true, p_now: NOW });
    expect(await q("select status from public.trust_schools where tenant_id = '" + T.A + "'")).toEqual([{ status: "active" }]);
  });
  it("the same person cannot be both sides of a link", async () => {
    await run("trust_member_set_v1", { p_trust: X, p_actor: U.owner1, p_user: U.pB, p_role: "trust_admin", p_status: "active", p_now: NOW });
    await run("trust_school_propose_v1", { p_trust: X, p_actor: U.pB, p_tenant: T.B, p_now: NOW });
    expect(await code(run("trust_school_decide_v1", { p_tenant: T.B, p_actor: U.pB, p_accept: true, p_now: NOW }))).toBe("42501");
    await run("trust_school_decide_v1", { p_tenant: T.B, p_actor: U.pB, p_accept: false, p_now: NOW }).catch(() => undefined);
    expect(await q("select status from public.trust_schools where tenant_id = '" + T.B + "'")).toEqual([{ status: "proposed" }]);
    await db.exec(`update public.trust_schools set status = 'rejected', decided_by = '${U.owner1}', decided_at = now() where tenant_id = '${T.B}'`);
    await run("trust_member_set_v1", { p_trust: X, p_actor: U.owner1, p_user: U.pB, p_role: "trust_admin", p_status: "revoked", p_now: NOW });
  });
});

describe("grants are the school's decision", () => {
  it("only the school's school-wide principal can grant, within limits, to a member of the linked trust", async () => {
    for (const actor of [U.cpMain, U.office, U.owner1, U.pB, U.parent]) expect(await code(grant(T.A, mAnalyst, "school_summary", null, IN30, actor)), actor).toBe("42501");
    expect(await code(grant(T.C, mAnalyst, "school_summary", null, IN30, U.pC))).toBe("P0409");                                         // school C is not linked
    expect(await code(grant(T.A, mY))).toBe("P0404");                                               // a member of another trust
    expect(await code(grant(T.A, mAnalyst, "school_summary", null, IN400))).toBe("22023");          // more than a year
    expect(await code(grant(T.A, mAnalyst, "school_summary", null, "2026-06-01T00:00:00Z"))).toBe("22023"); // already over
    expect(await code(grant(T.A, mAnalyst, "campus_summary", [C.bMain]))).toBe("P0404");            // another school's campus
    expect(await code(grant(T.A, mAnalyst, "everything"))).toBe("23514");
  });
  it("a school-level grant shows aggregates only: no names, ids, admission numbers or people", async () => {
    await grant(T.A, mAnalyst);
    const r = await report(U.tAnalyst);
    expect(r.schools).toHaveLength(1);
    expect(r.schools[0]).toMatchObject({ tenant_id: T.A, suppressed: false, level: "school_summary", students: 17 });   // 16 placed + 1 without a campus: the school total is the true total
    const json = JSON.stringify(r);
    for (const secret of ["Synthetic", "A-1", "admission", "guardian", "@", U.pA, U.teacher, MEM.pA, "full_name", "dob"]) expect(json, secret).not.toContain(secret);
    expect(r.schools[0]!.campuses).toEqual([]);     // school level shows no campus rows
    // the analyst sees nothing of the other schools, and a different member nothing at all
    expect((await report(U.tAdmin)).schools).toEqual([]);
  });
  it("a campus-level grant lists campuses, and a campus list restricts everything including the roll-up", async () => {
    await grant(T.A, mAnalyst, "campus_summary", null);
    const all = (await report(U.tAnalyst)).schools[0]!;
    // main 12, north 4, unplaced 1: north and the unplaced remainder are below 10, together still below 10, so main joins the group. Everything is withheld.
    expect(all.campuses).toEqual([{ suppressed: true, reason: "below_minimum_group_size", campuses_in_group: 3 }]);
    await grant(T.A, mAnalyst, "campus_summary", [C.north]);
    const onlyNorth = (await report(U.tAnalyst)).schools[0]!;
    expect(onlyNorth.suppressed).toBe(true);        // 4 students in scope: the whole school row is hidden
    expect(JSON.stringify(onlyNorth)).not.toContain("Main");
    await grant(T.A, mAnalyst, "campus_summary", [C.main]);
    const onlyMain = (await report(U.tAnalyst)).schools[0]!;
    expect(onlyMain).toMatchObject({ suppressed: false, students: 12 });  // north's 4 students are not in the roll-up
    expect(onlyMain.campuses.map((c) => c.code)).toEqual(["main"]);
    expect(await q("select count(*)::int n from public.trust_access_grants where status = 'active' and tenant_id = '" + T.A + "'")).toEqual([{ n: 1 }]); // a new grant replaces the old one
  });
  it("small groups are suppressed and left out of the totals (school B has 3 students)", async () => {
    await db.exec(`update public.trust_schools set status = 'unlinked' where tenant_id = '${T.B}'`);
    await db.exec(`insert into public.trust_schools (tenant_id, trust_id, status, proposed_by, decided_by, decided_at) values ('${T.B}', '${X}', 'active', '${U.tAdmin}', '${U.pB}', now())`);
    await grant(T.A, mAnalyst, "school_summary");
    await run("trust_grant_create_v1", { p_tenant: T.B, p_actor: U.pB, p_trust_membership: mAnalyst, p_level: "school_summary", p_campus_ids: null, p_expires_at: IN30, p_now: NOW });
    const r = await report(U.tAnalyst);
    expect(r.schools).toHaveLength(2);
    const b = r.schools.find((s) => s.tenant_id === T.B)!;
    expect(b.suppressed).toBe(true);
    expect(Object.keys(b).sort()).toEqual(["campuses", "level", "reason", "school", "suppressed", "tenant_id"]);
    expect(r.suppressed_schools).toBe(1);
    expect(r.totals).toMatchObject({ students: 17 });   // B's 3 students are not in the total, so A's figure cannot be differenced out
  });
  it("the trust can raise the minimum group size, but only through a request a second owner approves", async () => {
    expect(await code(run("trust_request_v1", { p_trust: X, p_actor: U.owner1, p_kind: "privacy_policy", p_payload: { min_cell_size: 4, peer_benchmark_visible: false }, p_now: NOW }))).toBe("22023");
    expect(await code(run("trust_request_v1", { p_trust: X, p_actor: U.tAdmin, p_kind: "privacy_policy", p_payload: { min_cell_size: 20, peer_benchmark_visible: false }, p_now: NOW }))).toBe("42501");
    const id = await run<string>("trust_request_v1", { p_trust: X, p_actor: U.owner1, p_kind: "privacy_policy", p_payload: { min_cell_size: 18, peer_benchmark_visible: false }, p_now: NOW });
    expect(await code(run("trust_request_decide_v1", { p_trust: X, p_actor: U.owner1, p_request: id, p_approve: true, p_now: NOW }))).toBe("42501");
    expect(await code(run("trust_request_decide_v1", { p_trust: X, p_actor: U.tAdmin, p_request: id, p_approve: true, p_now: NOW }))).toBe("42501");
    expect(await code(run("trust_request_decide_v1", { p_trust: Y, p_actor: U.owner9, p_request: id, p_approve: true, p_now: NOW }))).toBe("P0404"); // another trust cannot touch it
    await run("trust_request_decide_v1", { p_trust: X, p_actor: U.owner2, p_request: id, p_approve: true, p_now: NOW });
    const r = await report(U.tAnalyst);
    expect(r.min_group_size).toBe(18);
    expect(r.schools.find((s) => s.tenant_id === T.A)!.suppressed).toBe(true);   // 17 < 18
    const back = await run<string>("trust_request_v1", { p_trust: X, p_actor: U.owner2, p_kind: "privacy_policy", p_payload: { min_cell_size: 10, peer_benchmark_visible: false }, p_now: NOW });
    await run("trust_request_decide_v1", { p_trust: X, p_actor: U.owner1, p_request: back, p_approve: true, p_now: NOW });
    expect((await report(U.tAnalyst)).schools.find((s) => s.tenant_id === T.A)!.suppressed).toBe(false);
  });
});

describe("expiry, revocation and unlinking end access immediately", () => {
  it("a grant stops working at its expiry", async () => {
    expect((await report(U.tAnalyst, X, "2026-07-14T00:00:00Z")).schools.some((s) => s.tenant_id === T.A)).toBe(true);
    expect((await report(U.tAnalyst, X, "2026-07-16T00:00:00Z")).schools.some((s) => s.tenant_id === T.A)).toBe(false);
  });
  it("the school, or a trust owner, can revoke; nobody else", async () => {
    const [g] = await q<{ id: string }>(`select id from public.trust_access_grants where tenant_id = '${T.A}' and status = 'active'`);
    expect(await code(run("trust_grant_revoke_v1", { p_tenant: T.A, p_actor: U.tAnalyst, p_grant: g!.id, p_now: NOW }))).toBe("42501");
    expect(await code(run("trust_grant_revoke_v1", { p_tenant: T.A, p_actor: U.cpMain, p_grant: g!.id, p_now: NOW }))).toBe("42501");
    expect(await code(run("trust_grant_revoke_v1", { p_tenant: T.B, p_actor: U.pB, p_grant: g!.id, p_now: NOW }))).toBe("P0404");
    await run("trust_grant_revoke_v1", { p_tenant: T.A, p_actor: U.owner1, p_grant: g!.id, p_now: NOW });
    expect((await report(U.tAnalyst)).schools.some((s) => s.tenant_id === T.A)).toBe(false);
    await grant(T.A, mAnalyst);
    expect((await report(U.tAnalyst)).schools.some((s) => s.tenant_id === T.A)).toBe(true);
  });
  it("a suspended school disappears from the trust, and returns when reinstated", async () => {
    await db.exec(`update public.tenants set status = 'suspended' where id = '${T.A}'`);
    expect((await report(U.tAnalyst)).schools.some((s) => s.tenant_id === T.A)).toBe(false);
    await db.exec(`update public.tenants set status = 'active' where id = '${T.A}'`);
    expect((await report(U.tAnalyst)).schools.some((s) => s.tenant_id === T.A)).toBe(true);
  });
  it("suspending or revoking the trust member removes access at once, and revokes their grants", async () => {
    await run("trust_member_set_v1", { p_trust: X, p_actor: U.owner1, p_user: U.tAnalyst, p_role: "trust_analyst", p_status: "suspended", p_now: NOW });
    expect(await code(report(U.tAnalyst))).toBe("42501");
    expect(await q(`select 1 from public.trust_access_grants where trust_membership_id = '${mAnalyst}' and status = 'active'`)).toHaveLength(0);
    await run("trust_member_set_v1", { p_trust: X, p_actor: U.owner1, p_user: U.tAnalyst, p_role: "trust_analyst", p_status: "active", p_now: NOW });
    expect((await report(U.tAnalyst)).schools).toEqual([]);          // reinstated, but the grant did not come back by itself
    await grant(T.A, mAnalyst);
  });
  it("unlinking ends the link, revokes every grant, and the school keeps all of its data", async () => {
    const before = await q<{ n: number }>(`select count(*)::int n from public.students where tenant_id = '${T.A}'`);
    expect(await code(run("trust_school_unlink_v1", { p_tenant: T.A, p_actor: U.teacher, p_now: NOW }))).toBe("42501");
    expect(await code(run("trust_school_unlink_v1", { p_tenant: T.A, p_actor: U.owner9, p_now: NOW }))).toBe("42501"); // owner of ANOTHER trust
    await run("trust_school_unlink_v1", { p_tenant: T.A, p_actor: U.pA, p_now: NOW });
    expect(await q(`select 1 from public.trust_access_grants where tenant_id = '${T.A}' and status = 'active'`)).toHaveLength(0);
    expect((await report(U.tAnalyst)).schools.some((s) => s.tenant_id === T.A)).toBe(false);
    expect(await q<{ n: number }>(`select count(*)::int n from public.students where tenant_id = '${T.A}'`)).toEqual(before);
    expect(await code(run("trust_school_unlink_v1", { p_tenant: T.A, p_actor: U.pA, p_now: NOW }))).toBe("P0404");
    await link(T.A, U.owner9, U.pA, Y);                                // it may now join a different trust
    expect(await q(`select trust_id from public.trust_schools where tenant_id = '${T.A}' and status = 'active'`)).toEqual([{ trust_id: Y }]);
    expect((await report(U.owner1, X)).schools.some((s) => s.tenant_id === T.A)).toBe(false);   // trust X never sees A again
    await run("trust_school_unlink_v1", { p_tenant: T.A, p_actor: U.pA, p_now: NOW });
    await link(T.A, U.tAdmin, U.pA, X);
    await grant(T.A, mAnalyst);
  });
});

describe("owners change only by maker-checker", () => {
  it("adds an owner on a second owner's approval, and a removed owner loses all access", async () => {
    const add = await run<string>("trust_request_v1", { p_trust: X, p_actor: U.owner1, p_kind: "owner_add", p_payload: { user_id: U.outsider }, p_now: NOW });
    expect(await code(run("trust_request_v1", { p_trust: X, p_actor: U.owner1, p_kind: "owner_add", p_payload: { user_id: U.outsider }, p_now: NOW }))).toBe("23505"); // already pending
    expect(await code(run("trust_request_decide_v1", { p_trust: X, p_actor: U.owner1, p_request: add, p_approve: true, p_now: NOW }))).toBe("42501");
    expect(await code(run("trust_request_decide_v1", { p_trust: X, p_actor: U.tAdmin, p_request: add, p_approve: true, p_now: NOW }))).toBe("42501");
    await run("trust_request_decide_v1", { p_trust: X, p_actor: U.owner2, p_request: add, p_approve: true, p_now: NOW });
    expect(await q(`select role, status from public.trust_memberships where trust_id = '${X}' and user_id = '${U.outsider}'`)).toEqual([{ role: "trust_owner", status: "active" }]);
    const rm = await run<string>("trust_request_v1", { p_trust: X, p_actor: U.owner1, p_kind: "owner_remove", p_payload: { user_id: U.outsider }, p_now: NOW });
    expect(await code(run("trust_request_decide_v1", { p_trust: X, p_actor: U.owner2, p_request: rm, p_approve: true, p_now: "2026-09-01T00:00:00Z" }))).toBe("P0410"); // expired
    await run("trust_request_decide_v1", { p_trust: X, p_actor: U.owner2, p_request: rm, p_approve: true, p_now: NOW });
    expect(await code(report(U.outsider))).toBe("42501");
    expect(await code(run("trust_request_v1", { p_trust: X, p_actor: U.owner1, p_kind: "owner_remove", p_payload: { user_id: U.pA }, p_now: NOW }))).toBe("P0409"); // not an owner
  });
  it("support can add a further owner, audited, and nobody else can", async () => {
    expect(await code(run("trust_platform_add_owner_v1", { p_actor: U.owner1, p_trust: Y, p_user: U.owner1, p_now: NOW }))).toBe("42501");
    await run("trust_platform_add_owner_v1", { p_actor: U.platform, p_trust: Y, p_user: U.tAnalyst, p_now: NOW });
    expect(await q(`select 1 from public.multicampus_audit_events where trust_id = '${Y}' and action = 'trust.owner_added_by_platform'`)).toHaveLength(1);
  });
});

describe("benchmarks never reveal another school", () => {
  it("rejects unknown metrics and non-members", async () => {
    expect(await code(run("trust_benchmark_v1", { p_user: U.owner1, p_trust: X, p_metric: "secret_score", p_now: NOW }))).toBe("22023");
    expect(await code(run("trust_benchmark_v1", { p_user: U.outsider, p_trust: X, p_metric: "attendance_rate_pct", p_now: NOW }))).toBe("42501");
    expect(await code(run("school_benchmark_v1", { p_tenant: T.A, p_actor: U.teacher, p_metric: "attendance_rate_pct", p_now: NOW }))).toBe("42501");
  });
  it("a school sees its own figure and the peer median only after the trust opts in and five peers exist", async () => {
    const bm = () => run<{ own: number | null; peers_considered: number; suppressed: boolean; peer_median?: number }>("school_benchmark_v1", { p_tenant: T.A, p_actor: U.pA, p_metric: "seat_utilization_pct", p_now: NOW });
    expect(await code(bm())).toBe("P0409");                      // the trust has not enabled peer benchmarking
    const on = await run<string>("trust_request_v1", { p_trust: X, p_actor: U.owner1, p_kind: "privacy_policy", p_payload: { min_cell_size: 10, peer_benchmark_visible: true }, p_now: NOW });
    await run("trust_request_decide_v1", { p_trust: X, p_actor: U.owner2, p_request: on, p_approve: true, p_now: NOW });
    expect(await code(bm())).toBe("P0409");                      // the trust enabled it but this school has not opted in
    expect(await code(run("campus_benchmark_optin_set_v1", { p_tenant: T.A, p_actor: U.teacher, p_enabled: true, p_now: NOW }))).toBe("42501");
    await run("campus_benchmark_optin_set_v1", { p_tenant: T.A, p_actor: U.pA, p_enabled: true, p_now: NOW });
    expect(await bm()).toMatchObject({ suppressed: true, peers_considered: 0 });
    // six peer schools, each with ten students at 50% seat utilisation
    for (let n = 1; n <= 6; n++) {
      const t = `f0000000-0000-4000-8000-00000000000${n}`, c = `f1000000-0000-4000-8000-00000000000${n}`;
      await db.exec(`insert into public.tenants (id, slug, board, name, status) values ('${t}', 'peer-${n}', 'CBSE', 'Peer Secret ${n}', 'active');
        insert into public.campuses (id, tenant_id, code, name, status, is_primary, student_capacity) values ('${c}', '${t}', 'main', 'Main', 'active', true, 20);
        insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) select ('f2' || lpad(g::text, 6, '0') || '-0000-4000-8000-00000000000${n}')::uuid, '${t}', 'P' || g, 'Peer Student ' || g, '5', 'active' from generate_series(1, 10) g;
        insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from) select '${t}', id, '${c}', '2026-04-01' from public.students where tenant_id = '${t}';
        insert into public.trust_schools (tenant_id, trust_id, status, proposed_by, decided_by, decided_at) values ('${t}', '${X}', 'active', '${U.tAdmin}', '${U.owner1}', now());
        insert into public.tenant_campus_settings (tenant_id, benchmark_opt_in) values ('${t}', true);`);
      if (n === 4) expect(await bm()).toMatchObject({ suppressed: true, peers_considered: 4 });
    }
    const r = await bm();
    expect(r).toMatchObject({ suppressed: false, peers_considered: 6, peer_median: 50 });
    expect(r.own).toBeCloseTo(53.3, 1);
    expect(Object.keys(r).sort()).toEqual(["banded", "metric", "own", "peer_median", "peers_considered", "suppressed"]);
    expect(JSON.stringify(r)).not.toMatch(/Peer|peer-|f0000000/);   // no peer name, id or individual value
  });
  it("trust members see per-school values only for schools that granted them access", async () => {
    const r = await run<{ schools: { tenant_id: string; value: number }[]; median: number | null; count: number }>("trust_benchmark_v1", { p_user: U.tAnalyst, p_trust: X, p_metric: "seat_utilization_pct", p_now: NOW });
    expect(r.schools.map((s) => s.tenant_id)).toEqual([T.A]);       // the six peers never granted the analyst anything
    expect(r.count).toBe(1);
  });
});

describe("audit", () => {
  it("records trust administration and every report read, and cannot be edited", async () => {
    const acts = (await q<{ action: string }>(`select distinct action from public.multicampus_audit_events where trust_id = '${X}'`)).map((r) => r.action);
    for (const a of ["trust.created", "trust.member_set", "trust.school_proposed", "trust.school_linked", "trust.grant_created", "trust.grant_revoked", "trust.school_unlinked", "trust.request_created", "trust.request_applied", "trust.report_read", "trust.benchmark_read"]) expect(acts, a).toContain(a);
    expect(await q(`select 1 from public.multicampus_audit_events where tenant_id = '${T.A}' and action = 'school.benchmark_read'`)).toHaveLength(3);
  });
});
