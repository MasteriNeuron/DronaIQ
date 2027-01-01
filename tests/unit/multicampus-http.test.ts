import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "../db/harness";
import { pgliteRpc } from "../db/rpcAdapter";
import { C, MEM, seedMulticampus, T, U } from "../db/multicampus-fixture";

/** Only the session, membership and plugin lookups are mocked. Routes, zod, the service and the SQL functions are all real. */
const state = vi.hoisted(() => ({
  db: null as unknown, userId: null as string | null, platformAdmin: null as string | null,
  memberships: {} as Record<string, { tenantId: string; role: string; status: string; designation: string | null }[]>,
}));
vi.mock("@/lib/auth/session", () => ({ getAuthenticatedUser: async () => (state.userId ? { id: state.userId } : null) }));
vi.mock("@/lib/auth/memberships", () => ({ readMemberships: async (id: string) => ({ rows: state.memberships[id] ?? [], error: false }) }));
vi.mock("@/lib/tenant/memo", () => ({ tenantById: async (id: string) => ({ id, status: "active" }) }));
vi.mock("@/lib/plugins/registry", async (orig) => ({ ...(await orig<typeof import("@/lib/plugins/registry")>()), assertPluginEnabled: async () => undefined }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: (fn: string, args?: Record<string, unknown>) => pgliteRpc(state.db as PGlite).rpc(fn, args), from: () => { throw new Error("route reached for a table directly"); } }) }));
vi.mock("@/lib/hq/server", async () => {
  const { ApiError } = await import("@/lib/api/errors");
  const admin = async () => { if (!state.platformAdmin) throw new ApiError(404, "not_found"); return { id: state.platformAdmin }; };
  return { requirePlatformAdminApi: admin, requireHqPermissionApi: async () => ({ ...(await admin()), role: "super_admin" }) };
});

import * as campuses from "@/app/api/v1/multicampus/campuses/route";
import * as campusStatus from "@/app/api/v1/multicampus/campuses/[id]/status/route";
import * as scopes from "@/app/api/v1/multicampus/scopes/route";
import * as requests from "@/app/api/v1/multicampus/requests/route";
import * as decide from "@/app/api/v1/multicampus/requests/[id]/route";
import * as report from "@/app/api/v1/multicampus/report/route";
import * as trustGrants from "@/app/api/v1/multicampus/trust/grants/route";
import * as trustMine from "@/app/api/v1/trust/route";
import * as trustReport from "@/app/api/v1/trust/[trustId]/report/route";
import * as trustSchools from "@/app/api/v1/trust/[trustId]/schools/route";
import * as hqTrusts from "@/app/api/v1/hq/trusts/route";

const BASE = "https://school.test";
const mk = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  new Request(BASE + path, { method, headers: { host: "school.test", origin: BASE, "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const param = <P>(p: P) => ({ params: Promise.resolve(p) });
const as = (user: string | null) => { state.userId = user; };
const json = async (r: Response) => ({ status: r.status, body: await r.json() as Record<string, unknown> });
const roleOf: Record<string, string> = { [U.pA]: "principal", [U.pA2]: "principal", [U.cpMain]: "principal", [U.office]: "admin_staff", [U.teacher]: "teacher", [U.acct]: "accountant", [U.parent]: "parent", [U.pB]: "principal" };

let db: PGlite;
let X: string; let mAnalyst: string; let stu: (n: number) => string;
beforeAll(async () => {
  db = await createDb(); state.db = db;
  stu = (await seedMulticampus(db)).stu;
  for (const [u, role] of Object.entries(roleOf)) state.memberships[u] = [{ tenantId: u === U.pB ? T.B : T.A, role, status: "active", designation: null }];
  X = (await pgliteRpc(db).rpc("trust_create_v1", { p_actor: U.platform, p_slug: "http-trust", p_name: "HTTP Trust", p_owners: [U.owner1, U.owner2], p_now: "2026-06-15T10:00:00Z" })).data as string;
  await pgliteRpc(db).rpc("trust_member_set_v1", { p_trust: X, p_actor: U.owner1, p_user: U.tAnalyst, p_role: "trust_analyst", p_status: "active", p_now: "2026-06-15T10:00:00Z" });
  mAnalyst = (await db.query<{ id: string }>(`select id from public.trust_memberships where user_id = '${U.tAnalyst}'`)).rows[0]!.id;
});
afterAll(async () => { await db.close(); });
beforeEach(() => { as(null); state.platformAdmin = null; });

describe("school routes: permission, tenant and body handling", () => {
  it("is closed to anonymous callers and to roles without the permission", async () => {
    expect((await json(await campuses.GET(mk("/api/v1/multicampus/campuses")))).status).toBe(401);
    for (const u of [U.teacher, U.parent]) { as(u); expect((await json(await campuses.GET(mk("/api/v1/multicampus/campuses")))).status, u).toBe(403); }
    as(U.office);
    expect((await json(await campuses.POST(mk("/api/v1/multicampus/campuses", "POST", { code: "x1", name: "Office tries" })))).status).toBe(403); // needs campus:manage
    expect((await json(await decide.POST(mk("/x", "POST", { approve: true }), param({ id: C.main })))).status).toBe(403);                             // needs campus:approve
    as(U.acct);
    expect((await json(await report.GET(mk("/api/v1/multicampus/report")))).status).toBe(200);                                                   // accountants may read
    expect((await json(await scopes.GET(mk("/api/v1/multicampus/scopes")))).status).toBe(403);
  });
  it("never lets a caller choose another school, or inject one in the body", async () => {
    as(U.pA);
    expect((await json(await campuses.GET(mk("/api/v1/multicampus/campuses", "GET", undefined, { "x-tenant-id": T.B })))).status).toBe(400); // tenant_required: A's principal cannot select B
    const r = await json(await campuses.POST(mk("/api/v1/multicampus/campuses", "POST", { code: "inj", name: "Injected", tenant_id: T.B })));
    expect(r.status).toBe(400);
    expect((await db.query(`select 1 from public.campuses where code = 'inj'`)).rows).toHaveLength(0);
  });
  it("refuses cross-site writes", async () => {
    as(U.pA);
    expect((await json(await campuses.POST(mk("/api/v1/multicampus/campuses", "POST", { code: "csrf", name: "Cross site" }, { "sec-fetch-site": "cross-site" })))).status).toBe(403);
  });
  it("creates a campus end to end, and narrows lists by scope", async () => {
    as(U.pA);
    const created = await json(await campuses.POST(mk("/api/v1/multicampus/campuses", "POST", { code: "East-2", name: "East Annexe", city: "Pune", student_capacity: 250 })));
    expect(created.status).toBe(201);
    const wide = await json(await campuses.GET(mk("/api/v1/multicampus/campuses")));
    expect((wide.body.items as { code: string }[]).map((c) => c.code)).toEqual(["main", "east-2", "north", "south"]);
    as(U.cpMain);
    expect(((await json(await campuses.GET(mk("/api/v1/multicampus/campuses")))).body.items as { code: string }[]).map((c) => c.code)).toEqual(["main"]);
    const bad = await json(await campuses.POST(mk("/api/v1/multicampus/campuses", "POST", { code: "x1", name: "Scoped principal" })));
    expect(bad.status).toBe(403); // RBAC allows the role; the database refuses because the scope is not school-wide
  });
  it("maps database failures to safe status codes without leaking messages", async () => {
    as(U.pA);
    const dup = await json(await campuses.POST(mk("/api/v1/multicampus/campuses", "POST", { code: "main", name: "Duplicate" })));
    expect(dup).toEqual({ status: 409, body: { error: "conflict", message: "That already exists. Change the code or name and try again." } });
    const close = await json(await campusStatus.POST(mk("/x", "POST", { to: "closed" }), param({ id: C.south })));
    expect(close).toEqual({ status: 409, body: { error: "closing_needs_a_request" } });
    const suspend = await json(await campusStatus.POST(mk("/x", "POST", { to: "suspended" }), param({ id: C.main })));
    expect(suspend.status).toBe(409);
    expect(JSON.stringify(suspend.body)).not.toMatch(/primary|P04|campus_/i);
    const notFound = await json(await campusStatus.POST(mk("/x", "POST", { to: "active" }), param({ id: "e0000000-0000-4000-8000-0000000000ee" })));
    expect(notFound.status).toBe(404);
  });
  it("runs maker-checker over HTTP: the requester cannot approve, a second principal can", async () => {
    as(U.pA);
    const req = await json(await requests.POST(mk("/x", "POST", { kind: "student_transfer", student_id: stu(3), to_campus_id: C.north, reason: "http" })));
    expect(req.status).toBe(201);
    const id = req.body.id as string;
    expect((await json(await decide.POST(mk("/x", "POST", { approve: true }), param({ id })))).status).toBe(403);
    as(U.pA2);
    expect((await json(await decide.POST(mk("/x", "POST", { approve: true }), param({ id })))).body).toEqual({ status: "applied" });
    expect((await json(await decide.POST(mk("/x", "POST", { approve: true }), param({ id })))).status).toBe(409);
    expect((await db.query(`select campus_id from public.student_campus_placements where student_id = '${stu(3)}' and valid_to is null`)).rows).toEqual([{ campus_id: C.north }]);
    as(U.pA);
    expect((await json(await requests.POST(mk("/x", "POST", { kind: "campus_close", campus_id: "not-a-uuid" })))).status).toBe(400);
  });
  it("the report is narrowed by scope and refuses other roles", async () => {
    as(U.cpMain);
    const r = (await json(await report.GET(mk("/x")))).body as { campuses: { code: string }[]; unplaced_students: unknown };
    expect(r.campuses.map((c) => c.code)).toEqual(["main"]);
    expect(r.unplaced_students).toBeNull();
    as(U.pB);
    expect(((await json(await report.GET(mk("/x")))).body as { campuses: { code: string }[] }).campuses.map((c) => c.code)).toEqual(["main"]); // B's own main, never A's
  });
  it("scope changes by a manager take effect on the next request (no caching)", async () => {
    as(U.pA);
    const set = await json(await scopes.PUT(mk("/x", "PUT", { membership_id: MEM.teacher, campus_id: C.north, designation: "class_teacher" })));
    expect(set.status).toBe(200);
    expect((await json(await scopes.PUT(mk("/x", "PUT", { membership_id: MEM.pA, campus_id: C.main })))).status).toBe(403);    // own scope
    expect((await json(await scopes.PUT(mk("/x", "PUT", { membership_id: MEM.teacher, campus_id: C.main, designation: "BAD" })))).status).toBe(400);
    const list = await json(await scopes.GET(mk("/x?campus_id=" + C.north)));
    expect((list.body.items as { user_id: string }[]).some((i) => i.user_id === U.teacher)).toBe(true);
    expect((await json(await scopes.DELETE(mk("/x", "DELETE", { membership_id: MEM.teacher, campus_id: C.north })))).status).toBe(409); // last campus would widen access
  });
});

describe("trust routes", () => {
  it("need a session, and a malformed trust id never reaches the database", async () => {
    expect((await json(await trustMine.GET(mk("/api/v1/trust")))).status).toBe(401);
    as(U.owner1);
    expect((await json(await trustReport.GET(mk("/x"), param({ trustId: "not-a-uuid" })))).status).toBe(400);
  });
  it("a user with no trust membership gets nothing, and an analyst gets aggregates only for granted schools", async () => {
    as(U.outsider);
    expect((await json(await trustMine.GET(mk("/x")))).body).toEqual({ items: [] });
    expect((await json(await trustReport.GET(mk("/x"), param({ trustId: X })))).status).toBe(403);
    as(U.tAnalyst);
    expect((await json(await trustReport.GET(mk("/x"), param({ trustId: X })))).body).toMatchObject({ schools: [], suppressed_schools: 0 });
    as(U.pA);
    expect((await json(await trustReport.GET(mk("/x"), param({ trustId: X })))).status).toBe(403); // a school principal is not a trust member
  });
  it("links need the school's consent, and grants then open exactly one summary", async () => {
    as(U.owner1);
    expect((await json(await trustSchools.POST(mk("/x", "POST", { tenant_id: T.A }), param({ trustId: X })))).status).toBe(201);
    as(U.tAnalyst);
    expect((await json(await trustSchools.POST(mk("/x", "POST", { tenant_id: T.C }), param({ trustId: X })))).status).toBe(403); // analysts cannot propose
    // before the school accepts, a grant is impossible
    as(U.pA);
    const early = await json(await trustGrants.POST(mk("/x", "POST", { trust_membership_id: mAnalyst, level: "school_summary", expires_at: new Date(Date.now() + 86400000 * 30).toISOString() })));
    expect(early.status).toBe(409);
    await pgliteRpc(db).rpc("trust_school_decide_v1", { p_tenant: T.A, p_actor: U.pA, p_accept: true, p_now: new Date().toISOString() });
    const ok = await json(await trustGrants.POST(mk("/x", "POST", { trust_membership_id: mAnalyst, level: "school_summary", expires_at: new Date(Date.now() + 86400000 * 30).toISOString() })));
    expect(ok.status).toBe(201);
    as(U.tAnalyst);
    const rep = (await json(await trustReport.GET(mk("/x"), param({ trustId: X })))).body as { schools: { tenant_id: string; students: number }[] };
    expect(rep.schools).toHaveLength(1);
    expect(rep.schools[0]).toMatchObject({ tenant_id: T.A });
    expect(JSON.stringify(rep)).not.toMatch(/Synthetic|admission|full_name/);
    // the grant is bounded: a year is the most
    as(U.pA);
    expect((await json(await trustGrants.POST(mk("/x", "POST", { trust_membership_id: mAnalyst, level: "school_summary", expires_at: new Date(Date.now() + 86400000 * 400).toISOString() })))).status).toBe(422);
  });
  it("trust creation is for DronaIQ staff only", async () => {
    const body = { slug: "new-trust", name: "New Trust", owner_user_ids: [U.owner1] };
    expect((await json(await hqTrusts.POST(mk("/x", "POST", body)))).status).toBe(404);
    state.platformAdmin = U.platform;
    expect((await json(await hqTrusts.POST(mk("/x", "POST", { ...body, extra: 1 })))).status).toBe(400);
    expect((await json(await hqTrusts.POST(mk("/x", "POST", body)))).status).toBe(201);
    expect((await json(await hqTrusts.POST(mk("/x", "POST", body)))).status).toBe(409);
  });
});

describe("remediation routes: the school's access log and benchmark opt-in", () => {
  it("shows the school its own trust-access trail, to school-wide principals only, with no figures in it", async () => {
    const log = () => import("@/app/api/v1/multicampus/trust/access-log/route");
    as(U.pA);
    const g = await json(await trustGrants.POST(mk("/x", "POST", { trust_membership_id: mAnalyst, level: "campus_summary", campus_ids: [C.main], expires_at: new Date(Date.now() + 86400000 * 30).toISOString() })));
    expect(g.status).toBe(201);
    as(U.tAnalyst);
    expect((await json(await trustReport.GET(mk("/x"), param({ trustId: X })))).status).toBe(200);
    as(null); expect((await json(await (await log()).GET(mk("/x")))).status).toBe(401);
    for (const u of [U.teacher, U.parent, U.office]) { as(u); expect((await json(await (await log()).GET(mk("/x")))).status, u).toBe(403); }
    as(U.pA);
    const r = await (await log()).GET(mk("/api/v1/multicampus/trust/access-log"));
    const rows = await r.json() as { action: string; accessed_by_user_id: string; campus_scope: unknown; level: string; trust_name: string }[];
    expect(r.status).toBe(200);
    const read = rows.find((x) => x.action === "trust.school_data_read" && x.accessed_by_user_id === U.tAnalyst)!;
    expect(read).toMatchObject({ level: "campus_summary", campus_scope: [C.main], trust_name: "HTTP Trust" });
    expect(JSON.stringify(rows)).not.toMatch(/billed|collected|attendance|Synthetic|students/);
    as(U.pB); expect((await json(await (await log()).GET(mk("/x")))).body).toEqual([]);   // another school sees none of it
  });
  it("lets only a school-wide principal opt in to peer benchmarking, and validates the body", async () => {
    const route = await import("@/app/api/v1/multicampus/trust/benchmark/route");
    as(U.office); expect((await json(await route.POST(mk("/x", "POST", { enabled: true })))).status).toBe(403);
    as(U.pA);
    expect((await json(await route.POST(mk("/x", "POST", { enabled: "yes" })))).status).toBe(400);
    expect((await json(await route.POST(mk("/x", "POST", { enabled: true, tenant_id: T.B })))).status).toBe(400);
    expect((await json(await route.POST(mk("/x", "POST", { enabled: true })))).status).toBe(200);
    expect((await db.query<{ benchmark_opt_in: boolean }>(`select benchmark_opt_in from public.tenant_campus_settings where tenant_id = '${T.A}'`)).rows[0]!.benchmark_opt_in).toBe(true);
    expect((await db.query(`select 1 from public.tenant_campus_settings where tenant_id = '${T.B}'`)).rows).toHaveLength(0);
  });
});
