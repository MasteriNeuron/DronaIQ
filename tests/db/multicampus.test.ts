import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError } from "@/lib/db/rpc";
import { C, MEM, NOW, seedMulticampus, T, U } from "./multicampus-fixture";

let db: PGlite;
let s: Awaited<ReturnType<typeof seedMulticampus>>;
const rpc = () => pgliteRpc(db);
const run = <R = unknown>(fn: string, args: Record<string, unknown>) => call<R>(rpc(), fn, args);
/** The SQLSTATE a call fails with. */
async function code(p: Promise<unknown>): Promise<string> {
  try { await p; } catch (e) { if (e instanceof RpcError) return e.code ?? "no-code"; throw e; }
  throw new Error("expected the call to fail");
}
const asUser = (userId: string) => ({ role: "authenticated", userId }) as const;
const q = async <R extends Record<string, unknown>>(sql: string, actor?: Parameters<typeof as>[1]) =>
  actor ? as(db, actor, async () => (await db.query<R>(sql)).rows) : (await db.query<R>(sql)).rows;
const access = (tenant: string, user: string) => run<{ mode: string; campus_ids: string[]; reason?: string; suspended_ids: string[]; designations?: Record<string, string> }>("campus_access_v1", { p_tenant: tenant, p_user: user });

beforeAll(async () => { db = await createDb(); s = await seedMulticampus(db); });
afterAll(async () => { await db.close(); });

describe("tenant and campus isolation (real RLS as the authenticated role)", () => {
  it("a school-wide principal reads every campus of their school and none of another school", async () => {
    const own = await q<{ code: string }>("select code from public.campuses order by code", asUser(U.pA));
    expect(own.map((r) => r.code)).toEqual(["main", "north", "south"]);
    const b = await q<{ code: string }>("select code from public.campuses", asUser(U.pB));
    expect(b.map((r) => r.code)).toEqual(["main"]);
    expect((await q<{ n: number }>(`select count(*)::int n from public.campuses where tenant_id = '${T.A}'`, asUser(U.pB)))[0]!.n).toBe(0);
  });
  it("a campus-scoped principal sees only their own campus and its placements", async () => {
    expect((await q<{ code: string }>("select code from public.campuses", asUser(U.cpMain))).map((r) => r.code)).toEqual(["main"]);
    const n = await q<{ campus_id: string; n: number }>("select campus_id, count(*)::int n from public.student_campus_placements group by 1", asUser(U.cpMain));
    expect(n).toEqual([{ campus_id: C.main, n: 12 }]);
  });
  it("parents, anonymous callers and strangers read nothing", async () => {
    expect(await q("select * from public.campuses", asUser(U.parent))).toHaveLength(0);
    expect(await q("select * from public.student_campus_placements", asUser(U.parent))).toHaveLength(0);
    expect(await q("select * from public.campuses", asUser(U.outsider))).toHaveLength(0);
    expect(await denied(as(db, { role: "anon" }, () => db.query("select * from public.campuses")))).toBe("42501");
  });
  it("a user whose only campus scope is an unmapped legacy label reads nothing", async () => {
    expect(await q("select * from public.campuses", asUser(U.legacy))).toHaveLength(0);
  });
  it("client roles can never write, and server-only tables are invisible to them", async () => {
    for (const sql of [
      `insert into public.campuses (tenant_id, code, name) values ('${T.A}', 'evil', 'Evil')`,
      `update public.campuses set name = 'x'`, `delete from public.campuses`,
      `insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from) values ('${T.A}', '${s.stu(17)}', '${C.main}', '2026-01-01')`,
    ]) expect(await denied(as(db, asUser(U.pA), () => db.query(sql))), sql).toBe("42501");
    for (const t of ["trusts", "trust_memberships", "trust_schools", "trust_access_grants", "trust_change_requests", "campus_change_requests", "campus_code_aliases", "tenant_campus_settings", "multicampus_audit_events"]) {
      expect(await denied(as(db, asUser(U.pA), () => db.query(`select * from public.${t}`))), t).toBe("42501");
    }
  });
  it("forced RLS applies to every new table, and the functions are service-role only", async () => {
    const rls = await q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      "select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname = any (array['campuses','campus_code_aliases','tenant_campus_settings','student_campus_placements','campus_change_requests','multicampus_audit_events','trusts','trust_memberships','trust_schools','trust_access_grants','trust_change_requests'])");
    expect(rls).toHaveLength(11);
    for (const r of rls) { expect(r.relrowsecurity, r.relname).toBe(true); expect(r.relforcerowsecurity, r.relname).toBe(true); }
    for (const fn of ["campus_create_v1(uuid,uuid,text,text,jsonb,boolean,timestamptz)", "trust_report_v1(uuid,uuid,timestamptz)", "campus_access_v1(uuid,uuid)", "campus_report_v1(uuid,uuid,timestamptz)", "private.campus_scope_state(uuid,uuid)"]) {
      const f = fn.includes(".") ? fn : "public." + fn;
      for (const role of ["anon", "authenticated"]) expect((await q<{ ok: boolean }>(`select has_function_privilege('${role}', '${f}', 'execute') ok`))[0]!.ok, `${role} ${fn}`).toBe(false);
      expect((await q<{ ok: boolean }>(`select has_function_privilege('service_role', '${f}', 'execute') ok`))[0]!.ok, fn).toBe(true);
    }
  });
  it("the reusable policy helper agrees with the scope", async () => {
    const f = (user: string, campus: string | null) => q<{ r: boolean }>(`select private.campus_scope_allows('${T.A}', ${campus ? `'${campus}'` : "null"}) r`, asUser(user)).then((x) => x[0]!.r);
    expect(await f(U.pA, C.north)).toBe(true);
    expect(await f(U.pA, null)).toBe(true);           // unattributed data: school-wide only
    expect(await f(U.cpMain, C.main)).toBe(true);
    expect(await f(U.cpMain, C.north)).toBe(false);
    expect(await f(U.cpMain, null)).toBe(false);
    expect(await f(U.legacy, C.main)).toBe(false);
    expect(await f(U.parent, C.main)).toBe(false);
    expect(await f(U.outsider, C.main)).toBe(false);
    // a campus id of another school is never allowed, even for a school-wide principal
    expect(await q<{ r: boolean }>(`select private.campus_scope_allows('${T.A}', '${C.bMain}') r`, asUser(U.pA)).then((x) => x[0]!.r)).toBe(false);
  });
});

describe("scope semantics and least privilege", () => {
  it("resolves every shape of membership", async () => {
    expect((await access(T.A, U.pA)).mode).toBe("school_wide");
    expect(await access(T.A, U.cpMain)).toMatchObject({ mode: "scoped", campus_ids: [C.main] });
    expect(await access(T.A, U.office)).toMatchObject({ mode: "scoped", campus_ids: [C.north], designations: { [C.north]: "receptionist" } });
    expect(await access(T.A, U.legacy)).toMatchObject({ mode: "unresolved", reason: "legacy_campus_label_not_mapped", campus_ids: [] });
    expect((await access(T.A, U.newbie)).mode).toBe("school_wide"); // no rows: today's behaviour, until the school turns strict on
    expect((await access(T.A, U.parent)).mode).toBe("self_only");
    expect(await access(T.A, U.outsider)).toMatchObject({ mode: "none", reason: "no_active_membership" });
    expect((await access(T.B, U.pA)).mode).toBe("none"); // membership in A grants nothing in B
  });
  it("only school managers change scopes, never their own, never across schools, never for parents", async () => {
    expect(await code(run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.office, p_membership: MEM.newbie, p_campus: C.main }))).toBe("42501");
    expect(await code(run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.cpMain, p_membership: MEM.newbie, p_campus: C.north }))).toBe("42501"); // scoped principal cannot reach a campus outside their scope
    expect(await code(run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.pA, p_campus: C.main }))).toBe("42501");
    expect(await code(run("campus_scope_set_v1", { p_tenant: T.B, p_actor: U.pB, p_membership: MEM.newbie, p_campus: C.bMain }))).toBe("P0404"); // B's principal, A's membership
    expect(await code(run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pB, p_membership: MEM.newbie, p_campus: C.main }))).toBe("42501"); // B's principal acting inside A
    expect(await code(run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: C.bMain }))).toBe("42501"); // A's principal, B's campus
    expect(await code(run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.parent, p_campus: C.main }))).toBe("22023");
    expect(await code(run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: C.south, p_designation: "Not Valid" }))).toBe("23514");
  });
  it("a campus principal may delegate inside their own campus", async () => {
    await run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.cpMain, p_membership: MEM.newbie, p_campus: C.main, p_designation: "coordinator" });
    expect(await access(T.A, U.newbie)).toMatchObject({ mode: "scoped", campus_ids: [C.main], designations: { [C.main]: "coordinator" } });
  });
  it("school-wide and campus rows can never mix", async () => {
    await run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: null });
    expect((await access(T.A, U.newbie)).mode).toBe("school_wide");
    expect(await q("select * from public.membership_scopes where membership_id = '" + MEM.newbie + "'")).toHaveLength(1);
    await run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: C.north });
    expect(await q("select * from public.membership_scopes where membership_id = '" + MEM.newbie + "' and ref_label = '*'")).toHaveLength(0);
    // the table itself refuses a mixed state even if a function is bypassed
    expect(await denied(db.query(`insert into public.membership_scopes (tenant_id, membership_id, kind, ref_label) values ('${T.A}', '${MEM.newbie}', 'campus', '*')`))).toBe("P0409");
    expect(await denied(db.query(`insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values ('${T.A}', '${MEM.newbie}', 'campus', '${C.bMain}')`))).toBe("P0404");
  });
  it("removing the last campus would silently widen access, so it is refused until the school is strict", async () => {
    expect(await code(run("campus_scope_clear_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: C.north }))).toBe("P0409");
    expect((await access(T.A, U.newbie)).campus_ids).toEqual([C.north]);
  });
  it("revocation takes effect on the very next read: suspended membership, cleared scope, closed campus", async () => {
    await run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: C.main });
    expect((await access(T.A, U.newbie)).campus_ids.sort()).toEqual([C.main, C.north].sort());
    await run("campus_scope_clear_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: C.north });
    expect((await access(T.A, U.newbie)).campus_ids).toEqual([C.main]);
    expect(await q<{ r: boolean }>(`select private.campus_scope_allows('${T.A}', '${C.north}') r`, asUser(U.newbie)).then((x) => x[0]!.r)).toBe(false);
    await db.exec(`update public.tenant_memberships set status = 'suspended' where id = '${MEM.newbie}'`);
    expect(await access(T.A, U.newbie)).toMatchObject({ mode: "none", reason: "no_active_membership" });
    expect(await q("select * from public.campuses", asUser(U.newbie))).toHaveLength(0);
    expect(await code(run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: C.main }))).toBe("P0409");
    await db.exec(`update public.tenant_memberships set status = 'active' where id = '${MEM.newbie}'`);
    await run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: null }); // restore for later tests
  });
  it("a legacy free-text campus scope fails closed until it is mapped to a real campus", async () => {
    expect((await access(T.A, U.legacy)).mode).toBe("unresolved");
    const list = await run<{ scope_id: string; legacy_unmapped: boolean }[]>("campus_scopes_list_v1", { p_tenant: T.A, p_actor: U.pA, p_campus: null });
    const legacy = list.find((r) => r.legacy_unmapped)!;
    await run("campus_scope_map_legacy_v1", { p_tenant: T.A, p_actor: U.pA, p_scope: legacy.scope_id, p_campus: C.north });
    expect(await access(T.A, U.legacy)).toMatchObject({ mode: "scoped", campus_ids: [C.north] });
    expect(await q("select * from public.membership_scopes where id = '" + legacy.scope_id + "'")).toHaveLength(0);
  });
  it("strict scope turns 'no campus rows' into 'no access', and cannot lock everyone out", async () => {
    // refused while no principal holds the school-wide marker: temporarily remove both principals' markers
    await db.exec(`update public.membership_scopes set ref_label = 'tmp-a' where membership_id in ('${MEM.pA}', '${MEM.pA2}')`);
    const id1 = await run<string>("campus_request_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "strict_scope", p_payload: { enabled: true }, p_reason: null, p_now: NOW }).catch((e) => e);
    expect(id1 instanceof Error).toBe(true); // a principal without the marker cannot even ask
    await db.exec(`update public.membership_scopes set ref_label = '*' where ref_label = 'tmp-a'`);
    const id = await run<string>("campus_request_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "strict_scope", p_payload: { enabled: true }, p_reason: "pilot", p_now: NOW });
    await run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: id, p_approve: true, p_note: null, p_now: NOW });
    expect(await access(T.A, U.office)).toMatchObject({ mode: "scoped" }); // explicit rows keep working
    await db.exec(`insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values ('d0000000-0000-4000-8000-0000000000aa', '${T.A}', '${U.outsider}', 'admin_staff', 'active')`);
    expect(await access(T.A, U.outsider)).toMatchObject({ mode: "none", reason: "strict_scope_requires_explicit_campus" });
    // switch it off again for the remaining tests
    const off = await run<string>("campus_request_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "strict_scope", p_payload: { enabled: false }, p_reason: null, p_now: NOW });
    await run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: off, p_approve: true, p_note: null, p_now: NOW });
    expect((await access(T.A, U.outsider)).mode).toBe("school_wide");
    await db.exec(`delete from public.tenant_memberships where id = 'd0000000-0000-4000-8000-0000000000aa'`);
  });
});

describe("campus lifecycle", () => {
  it("creates campuses, makes the first one primary, and rejects bad input", async () => {
    const id = await run<string>("campus_create_v1", { p_tenant: T.B, p_actor: U.pB, p_code: "East", p_name: "East Campus", p_attrs: { city: "Pune", student_capacity: 300 }, p_make_primary: false, p_now: NOW });
    expect(await q<{ code: string; status: string; is_primary: boolean }>(`select code, status, is_primary from public.campuses where id = '${id}'`)).toEqual([{ code: "east", status: "draft", is_primary: false }]);
    expect(await code(run("campus_create_v1", { p_tenant: T.B, p_actor: U.pB, p_code: "east", p_name: "Dup", p_attrs: {}, p_make_primary: false, p_now: NOW }))).toBe("23505");
    expect(await code(run("campus_create_v1", { p_tenant: T.B, p_actor: U.pB, p_code: "Bad Code!", p_name: "Bad", p_attrs: {}, p_make_primary: false, p_now: NOW }))).toBe("22023");
    expect(await code(run("campus_create_v1", { p_tenant: T.B, p_actor: U.pA, p_code: "x1", p_name: "Other school's principal", p_attrs: {}, p_make_primary: false, p_now: NOW }))).toBe("42501");
    expect(await code(run("campus_create_v1", { p_tenant: T.A, p_actor: U.cpMain, p_code: "x2", p_name: "Scoped principal", p_attrs: {}, p_make_primary: false, p_now: NOW }))).toBe("42501");
    expect(await code(run("campus_create_v1", { p_tenant: T.A, p_actor: U.office, p_code: "x3", p_name: "Office staff", p_attrs: {}, p_make_primary: false, p_now: NOW }))).toBe("42501");
    expect(await code(run("campus_create_v1", { p_tenant: T.A, p_actor: U.pA, p_code: "bad-pin", p_name: "Bad pin", p_attrs: { pincode: "12" }, p_make_primary: false, p_now: NOW }))).toBe("23514");
  });
  it("enforces the status machine, including the primary-campus rule, and records each change", async () => {
    const st = (campus: string, to: string, actor = U.pA) => run("campus_set_status_v1", { p_tenant: T.A, p_actor: actor, p_campus: campus, p_to: to, p_reason: "test", p_now: NOW });
    await st(C.south, "active");
    await st(C.south, "suspended");
    expect(await code(st(C.south, "closed"))).toBe("P0409"); // closing a campus that ran needs a request
    await st(C.south, "active");
    expect(await code(st(C.main, "suspended"))).toBe("P0409"); // the primary campus
    expect(await code(st(C.south, "draft"))).toBe("P0409");
    expect(await code(st(C.south, "suspended", U.office))).toBe("42501");
    expect(await access(T.A, U.pA)).toMatchObject({ mode: "school_wide" });
    const audit = await q<{ action: string }>(`select action from public.multicampus_audit_events where tenant_id = '${T.A}' and resource_id = '${C.south}' order by id`);
    expect(audit.map((a) => a.action)).toEqual(["campus.status_changed", "campus.status_changed", "campus.status_changed"]);
    const ev = await q<{ event_type: string }>(`select event_type from public.domain_events where tenant_id = '${T.A}' and payload->>'campus_id' = '${C.south}' order by created_at, id`);
    expect(ev.every((e) => e.event_type === "campus.status_changed")).toBe(true);
    expect(ev.length).toBe(3);
  });
  it("a suspended campus is reported to its staff as suspended (readable, never writable)", async () => {
    await run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: C.south });
    await run("campus_set_status_v1", { p_tenant: T.A, p_actor: U.pA, p_campus: C.south, p_to: "suspended", p_reason: null, p_now: NOW });
    expect(await access(T.A, U.newbie)).toMatchObject({ mode: "scoped", suspended_ids: [C.south] });
    await run("campus_set_status_v1", { p_tenant: T.A, p_actor: U.pA, p_campus: C.south, p_to: "active", p_reason: null, p_now: NOW });
    await run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: null });
  });
  it("closing needs a second principal and an empty campus; a closed campus drops out of every scope", async () => {
    const req = await run<string>("campus_request_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "campus_close", p_payload: { campus_id: C.south }, p_reason: "merged", p_now: NOW });
    expect(await code(run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA, p_request: req, p_approve: true, p_note: null, p_now: NOW }))).toBe("42501"); // four eyes
    await run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: C.south });
    expect(await code(run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: req, p_approve: true, p_note: null, p_now: NOW }))).toBe("P0409"); // still has staff
    await run("campus_scope_clear_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: C.south }).catch(() => undefined);
    await db.exec(`delete from public.membership_scopes where membership_id = '${MEM.newbie}'`);
    await run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: req, p_approve: true, p_note: "ok", p_now: NOW });
    expect(await q(`select status from public.campuses where id = '${C.south}'`)).toEqual([{ status: "closed" }]);
    expect(await code(run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: C.south }))).toBe("P0404"); // a closed campus can no longer be a scope
    expect(await code(run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: req, p_approve: true, p_note: null, p_now: NOW }))).toBe("P0409"); // already applied
    await run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.newbie, p_campus: null });
  });
  it("the audit trail is append-only, even for the table owner path", async () => {
    expect((await q<{ n: number }>("select count(*)::int n from public.multicampus_audit_events"))[0]!.n).toBeGreaterThan(5);
    expect(await denied(db.query("update public.multicampus_audit_events set action = 'x'"))).toBe("42501");
    expect(await denied(db.query("delete from public.multicampus_audit_events"))).toBe("42501");
    expect(await denied(db.query("truncate public.multicampus_audit_events"))).toBe("42501");
  });
});

describe("maker-checker and controlled reassignment", () => {
  it("student transfer: office asks, a different school-wide principal approves, history is kept", async () => {
    const req = await run<string>("campus_request_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "student_transfer", p_payload: { student_id: s.stu(1), to_campus_id: C.north, effective_on: "2026-07-01" }, p_reason: "family moved", p_now: NOW });
    expect(await code(run("campus_request_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "student_transfer", p_payload: { student_id: s.stu(1), to_campus_id: C.north }, p_reason: null, p_now: NOW }))).toBe("23505"); // one pending per student
    expect(await code(run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA, p_request: req, p_approve: true, p_note: null, p_now: NOW }))).toBe("42501");
    expect(await code(run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.office, p_request: req, p_approve: true, p_note: null, p_now: NOW }))).toBe("42501");
    expect(await code(run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.cpMain, p_request: req, p_approve: true, p_note: null, p_now: NOW }))).toBe("42501"); // scoped principal is not a school-level approver
    expect(await code(run("campus_request_decide_v1", { p_tenant: T.B, p_actor: U.pB, p_request: req, p_approve: true, p_note: null, p_now: NOW }))).toBe("P0404"); // another school cannot see it
    await run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: req, p_approve: true, p_note: null, p_now: NOW });
    const rows = await q<{ campus_id: string; valid_from: string; valid_to: string | null }>(`select campus_id, valid_from::text, valid_to::text from public.student_campus_placements where student_id = '${s.stu(1)}' order by valid_from`);
    expect(rows).toEqual([{ campus_id: C.main, valid_from: "2026-04-01", valid_to: "2026-07-01" }, { campus_id: C.north, valid_from: "2026-07-01", valid_to: null }]);
    // the student record itself was never touched
    expect(await q(`select tenant_id from public.students where id = '${s.stu(1)}'`)).toEqual([{ tenant_id: T.A }]);
    const ev = await q<{ payload: { from_campus_id: string; to_campus_id: string } }>(`select payload from public.domain_events where tenant_id = '${T.A}' and event_type = 'campus.student_transferred'`);
    expect(ev[0]!.payload).toMatchObject({ from_campus_id: C.main, to_campus_id: C.north });
  });
  it("transfer rules: not for an unplaced student, not to a draft or the same campus, not before the placement began, not across schools", async () => {
    const mk = (payload: Record<string, unknown>, actor = U.pA) => run<string>("campus_request_v1", { p_tenant: T.A, p_actor: actor, p_kind: "student_transfer", p_payload: payload, p_reason: null, p_now: NOW });
    expect(await code(mk({ student_id: s.stu(17), to_campus_id: C.north }))).toBe("P0409"); // unplaced
    expect(await code(mk({ student_id: s.stu(2), to_campus_id: C.main }))).toBe("P0409");  // already there
    expect(await code(mk({ student_id: s.stu(2), to_campus_id: C.north }, U.cpMain))).toBe("42501"); // scoped principal cannot move students into a campus they do not run
    const early = await mk({ student_id: s.stu(3), to_campus_id: C.north, effective_on: "2026-01-01" });
    expect(await code(run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: early, p_approve: true, p_note: null, p_now: NOW }))).toBe("22023");
    await run("campus_request_cancel_v1", { p_tenant: T.A, p_actor: U.pA, p_request: early, p_now: NOW });
    expect(await code(run("campus_request_cancel_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: early, p_now: NOW }))).toBe("42501"); // only the requester may cancel
    expect(await code(run("campus_request_cancel_v1", { p_tenant: T.A, p_actor: U.pA, p_request: early, p_now: NOW }))).toBe("P0409");
    await db.exec(`insert into public.campuses (id, tenant_id, code, name, status) values ('e0000000-0000-4000-8000-0000000000d1', '${T.A}', 'draftc', 'Draft', 'draft')`);
    const toDraft = await mk({ student_id: s.stu(4), to_campus_id: "e0000000-0000-4000-8000-0000000000d1" });
    expect(await code(run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: toDraft, p_approve: true, p_note: null, p_now: NOW }))).toBe("P0409");
    // an approval after the 14-day window is refused
    expect(await code(run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: toDraft, p_approve: true, p_note: null, p_now: "2026-08-15T00:00:00Z" }))).toBe("P0410");
    await run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: toDraft, p_approve: false, p_note: "no", p_now: NOW });
    expect(await q(`select status from public.campus_change_requests where id = '${toDraft}'`)).toEqual([{ status: "rejected" }]);
  });
  it("first placement is a separate, simpler step and never overwrites a current one", async () => {
    await db.exec(`insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) values ('a0000000-0000-4000-8000-0000000000f2', '${T.A}', 'A-18', 'Synthetic 18', '5', 'active')`);
    const NEW = "a0000000-0000-4000-8000-0000000000f2";
    expect(await code(run("student_placement_assign_v1", { p_tenant: T.A, p_actor: U.cpMain, p_student: NEW, p_campus: C.north, p_effective: "2026-06-01" }))).toBe("42501"); // not their campus
    expect(await code(run("student_placement_assign_v1", { p_tenant: T.A, p_actor: U.office, p_student: NEW, p_campus: C.main, p_effective: "2026-06-01" }))).toBe("42501"); // the office is scoped to north
    await run("student_placement_assign_v1", { p_tenant: T.A, p_actor: U.office, p_student: NEW, p_campus: C.north, p_effective: "2026-06-01" });
    expect(await code(run("student_placement_assign_v1", { p_tenant: T.A, p_actor: U.office, p_student: NEW, p_campus: C.north, p_effective: "2026-06-02" }))).toBe("P0409");
    expect(await code(run("student_placement_assign_v1", { p_tenant: T.A, p_actor: U.pA, p_student: s.stu(5), p_campus: C.north, p_effective: "2026-06-01" }))).toBe("P0409");
    expect(await code(run("student_placement_assign_v1", { p_tenant: T.A, p_actor: U.pA, p_student: s.stuB(1), p_campus: C.north, p_effective: "2026-06-01" }))).toBe("P0404"); // a student of another school
    expect(await code(run("student_placement_assign_v1", { p_tenant: T.A, p_actor: U.teacher, p_student: s.stu(17), p_campus: C.main, p_effective: "2026-06-01" }))).toBe("42501");
  });
  it("staff reassignment moves the scope and keeps the campus designation; the source must match", async () => {
    await run("campus_scope_set_v1", { p_tenant: T.A, p_actor: U.pA, p_membership: MEM.teacher, p_campus: C.main, p_designation: "class_teacher" });
    const req = await run<string>("campus_request_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "staff_reassign", p_payload: { membership_id: MEM.teacher, from_campus_id: C.main, to_campus_id: C.north }, p_reason: "rotation", p_now: NOW });
    await run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: req, p_approve: true, p_note: null, p_now: NOW });
    expect(await access(T.A, U.teacher)).toMatchObject({ mode: "scoped", campus_ids: [C.north], designations: { [C.north]: "class_teacher" } });
    const stale = await run<string>("campus_request_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "staff_reassign", p_payload: { membership_id: MEM.teacher, from_campus_id: C.main, to_campus_id: C.north }, p_reason: null, p_now: NOW });
    expect(await code(run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: stale, p_approve: true, p_note: null, p_now: NOW }))).toBe("P0409");
    expect(await code(run("campus_request_v1", { p_tenant: T.A, p_actor: U.cpMain, p_kind: "staff_reassign", p_payload: { membership_id: MEM.teacher, from_campus_id: C.north, to_campus_id: C.main }, p_reason: null, p_now: NOW }))).toBe("42501"); // needs authority over BOTH campuses
    expect(await code(run("campus_request_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "nonsense", p_payload: {}, p_reason: null, p_now: NOW }))).toBe("22023");
  });
  it("every applied change names the maker and the checker in the audit trail", async () => {
    const rows = await q<{ details: { kind: string; requested_by: string } }>(`select details from public.multicampus_audit_events where tenant_id = '${T.A}' and action = 'campus.request_applied'`);
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const r of rows) expect(r.details.requested_by).toBe(U.pA);
    expect(await q(`select 1 from public.multicampus_audit_events where tenant_id = '${T.A}' and action = 'campus.request_applied' and actor_user_id = '${U.pA2}' limit 1`)).toHaveLength(1);
    const bad = await denied(db.query(`update public.campus_change_requests set decided_by = requested_by where status = 'applied'`));
    expect(bad).toBe("23514"); // the table itself refuses a self-approved row
  });
});

describe("legacy campus_code compatibility", () => {
  it("resolves exact codes, aliases and the empty default without guessing", async () => {
    await run("campus_alias_set_v1", { p_tenant: T.A, p_actor: U.pA, p_alias: "Main Block", p_campus: C.main });
    const r = (c: string) => run<string | null>("campus_resolve_code_v1", { p_tenant: T.A, p_code: c });
    expect(await r("main")).toBe(C.main);
    expect(await r(" NORTH ")).toBe(C.north);
    expect(await r("main block")).toBe(C.main);
    expect(await r("")).toBe(C.main);            // the legacy default is the primary campus
    expect(await r("somewhere else")).toBeNull();
    expect(await run<string | null>("campus_resolve_code_v1", { p_tenant: T.B, p_code: "north" })).toBeNull(); // never across schools
    expect(await code(run("campus_alias_set_v1", { p_tenant: T.A, p_actor: U.pA, p_alias: "", p_campus: C.main }))).toBe("22023");
  });
  it("audits every module table that stores a campus_code, whichever modules are installed", async () => {
    await db.exec(`create table public.m_legacy_demo (id serial primary key, tenant_id uuid not null, campus_code text not null default ''); alter table public.m_legacy_demo enable row level security; revoke all on public.m_legacy_demo from anon, authenticated;
      insert into public.m_legacy_demo (tenant_id, campus_code) values ('${T.A}', ''), ('${T.A}', 'north'), ('${T.A}', 'north'), ('${T.A}', 'Old Annexe'), ('${T.B}', 'zzz');`);
    const rows = await run<{ table_name: string; campus_code: string; row_count: number; resolved: boolean }[]>("campus_legacy_code_audit_v1", { p_tenant: T.A });
    const mine = rows.filter((r) => r.table_name === "m_legacy_demo").sort((a, b) => a.campus_code.localeCompare(b.campus_code));
    expect(mine.map((r) => [r.campus_code, r.row_count, r.resolved])).toEqual([["", 1, true], ["north", 2, true], ["Old Annexe", 1, false]]);
    const alerts = await run<{ code: string; affected: number }[]>("campus_quality_alerts_v1", { p_tenant: T.A, p_user: U.pA, p_now: NOW });
    expect(alerts.find((a) => a.code === "UNMAPPED_LEGACY_CAMPUS_CODE")?.affected).toBe(1);
    await db.exec("drop table public.m_legacy_demo");
  });
});

describe("campus reports, comparisons and alerts", () => {
  it("the school-wide report adds up exactly and counts the unplaced", async () => {
    const r = await run<{ campuses: { code: string; students: number; attendance_rate_pct: number; billed_paise: number; collected_paise: number; outstanding_paise: number; seat_utilization_pct: number; collection_rate_pct: number }[]; unplaced_students: number; totals: { students: number } }>("campus_report_v1", { p_tenant: T.A, p_user: U.pA, p_now: NOW });
    const by = Object.fromEntries(r.campuses.map((c) => [c.code, c]));
    // student 1's transfer to north is effective 2026-07-01, AFTER the as-of day (2026-06-15): they are still at main, and everything
    // they did at main stays at main. North holds its four students plus the one placed in the placement test.
    expect(by.main!.students).toBe(12);
    expect(by.north!.students).toBe(5);
    expect(r.totals.students).toBe(18);                 // 17 placed + 1 without a campus: the school total is the true total
    expect(by.main!.seat_utilization_pct).toBe(60);
    expect(by.main!.attendance_rate_pct).toBe(Math.round((20 / 24) * 1000) / 10);
    expect(by.main!.outstanding_paise).toBe(300000);
    expect(by.main!.collection_rate_pct).toBe(75);
    expect(by.main!.billed_paise).toBe(1200000);
    expect(by.north!.billed_paise).toBe(400000);
    expect(r.unplaced_students).toBe(1);
  });
  it("a campus-scoped principal sees only their campus and no school-level counts", async () => {
    const r = await run<{ campuses: { code: string }[]; unplaced_students: number | null; mode: string }>("campus_report_v1", { p_tenant: T.A, p_user: U.cpMain, p_now: NOW });
    expect(r.campuses.map((c) => c.code)).toEqual(["main"]);
    expect(r.unplaced_students).toBeNull();
    expect(r.mode).toBe("scoped");
  });
  it("teachers, parents, unresolved and strangers get no report, and a scoped teacher never sees fee figures", async () => {
    for (const u of [U.teacher, U.parent, U.outsider]) expect(await code(run("campus_report_v1", { p_tenant: T.A, p_user: u, p_now: NOW })), u).toBe("42501");
    expect(await code(run("campus_report_v1", { p_tenant: T.B, p_user: U.pA, p_now: NOW }))).toBe("42501");
  });
  it("comparison shows a scoped viewer only their own campus, and a school median only when five campuses exist", async () => {
    const wide = await run<{ campuses: unknown[]; school_median: unknown }>("campus_comparison_v1", { p_tenant: T.A, p_user: U.pA, p_now: NOW });
    expect(wide.campuses).toHaveLength(2);
    expect(wide.school_median).toBeNull(); // two active campuses: a median would reveal the other one
    const own = await run<{ campuses: { code: string }[]; school_median: unknown; active_campuses_compared: number | null }>("campus_comparison_v1", { p_tenant: T.A, p_user: U.cpMain, p_now: NOW });
    expect(own.campuses.map((c) => c.code)).toEqual(["main"]);
    expect(own.school_median).toBeNull();
    expect(own.active_campuses_compared).toBeNull();
    const extra = ["third", "fourth", "fifth"].map((c, i) => `('e0000000-0000-4000-8000-0000000000d${i + 2}', '${T.A}', '${c}', '${c}', 'active')`);
    await db.exec(`insert into public.campuses (id, tenant_id, code, name, status) values ${extra[0]}`);
    expect((await run<{ school_median: unknown }>("campus_comparison_v1", { p_tenant: T.A, p_user: U.cpMain, p_now: NOW })).school_median).toBeNull();   // three campuses: the middle one would be shown exactly
    await db.exec(`insert into public.campuses (id, tenant_id, code, name, status) values ${extra[1]}, ${extra[2]}`);
    const own5 = await run<{ campuses: { code: string }[]; school_median: Record<string, number | null> }>("campus_comparison_v1", { p_tenant: T.A, p_user: U.cpMain, p_now: NOW });
    expect(own5.campuses.map((c) => c.code)).toEqual(["main"]);
    expect(Object.keys(own5.school_median)).toEqual(expect.arrayContaining(["attendance_rate_pct", "collection_rate_pct"]));
    for (const [k, v] of Object.entries(own5.school_median)) if (v !== null) expect(v % (k === "students_per_staff" ? 1 : 5), k).toBe(0);   // banded, never one campus's exact figure
    await db.exec(`delete from public.campuses where id in ('e0000000-0000-4000-8000-0000000000d2', 'e0000000-0000-4000-8000-0000000000d3', 'e0000000-0000-4000-8000-0000000000d4')`);
  });
  it("raises data-quality and compliance alerts per campus", async () => {
    await db.exec(`update public.campuses set student_capacity = 4 where id = '${C.north}'`);
    const codes = async (u: string) => (await run<{ code: string }[]>("campus_quality_alerts_v1", { p_tenant: T.A, p_user: u, p_now: NOW })).map((a) => a.code);
    const wide = await codes(U.pA);
    expect(wide).toEqual(expect.arrayContaining(["UNPLACED_STUDENTS", "CAMPUS_HAS_NO_LEAD", "OVER_CAPACITY"]));
    const over = (await run<{ code: string; campus_id: string; affected: number }[]>("campus_quality_alerts_v1", { p_tenant: T.A, p_user: U.pA, p_now: NOW })).find((a) => a.code === "OVER_CAPACITY")!;
    expect(over).toMatchObject({ campus_id: C.north, affected: 1 });
    // a campus principal sees alerts about their campus only
    const scoped = await run<{ code: string; campus_id: string | null }[]>("campus_quality_alerts_v1", { p_tenant: T.A, p_user: U.cpMain, p_now: NOW });
    for (const a of scoped) expect(a.campus_id).toBe(C.main);
    expect(await code(run("campus_quality_alerts_v1", { p_tenant: T.A, p_user: U.teacher, p_now: NOW }))).toBe("42501");
  });
  it("flags an unmapped legacy scope as high severity", async () => {
    await db.exec(`insert into public.membership_scopes (tenant_id, membership_id, kind, ref_label) values ('${T.A}', '${MEM.acct}', 'campus', 'Annexe')`);
    const a = (await run<{ code: string; severity: string; affected: number }[]>("campus_quality_alerts_v1", { p_tenant: T.A, p_user: U.pA, p_now: NOW })).find((x) => x.code === "LEGACY_CAMPUS_SCOPE_UNMAPPED")!;
    expect(a).toMatchObject({ severity: "high", affected: 1 });
    await db.exec(`delete from public.membership_scopes where membership_id = '${MEM.acct}'`);
  });
});
