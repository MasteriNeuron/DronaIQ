import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U, MEM } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

/**
 * Module 27 on one database with M28 (campuses, scopes), the M3/M4/M8 person records and the real invitation flow. Synthetic users only.
 * Fixture: school A has principals pA and pA2 (school-wide), cpMain (principal scoped to Main), office (admin_staff scoped to North), a teacher, an accountant and a parent.
 */
type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T2 = id("f", 1), T3 = id("f", 2), GUARD = id("f", 3), STUD = id("f", 4), NEWU = id("f", 5), NEWU2 = id("f", 6), SA = id("f", 7);
const M = { T2: id("9", 1), T3: id("9", 2), GUARD: id("9", 3), STUD: id("9", 4), SA: id("9", 7) };
const t = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String(e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<R>(sql, p)).rows;
const member = (user: string, tenant = A) => as(db, { role: "authenticated", userId: user }, async () => (await db.query<{ ok: boolean }>(`select private.is_tenant_member('${tenant}') ok`)).rows[0]!.ok);
const roleIs = (user: string, roles: string[]) => as(db, { role: "authenticated", userId: user }, async () => (await db.query<{ ok: boolean }>(`select private.member_role_in('${A}', $1) ok`, [roles])).rows[0]!.ok);
const sha = (n: number) => n.toString(16).padStart(64, "0");
const PRIN = U.pA, PRIN2 = U.pA2, MAINP = U.cpMain, OFFICE = U.office, TEACH = U.teacher, ACCT = U.acct;
const status = (m: string, action: string, actor = PRIN, reason = "synthetic reason") => t("iam_member_status_v1", actor, { p_membership_id: m, p_action: action, p_reason: reason });
const invite = (actor: string, role: string, campuses: string[] = [], n = 100 + Math.floor(Math.random() * 1e6), extra: Record<string, unknown> = {}) =>
  t("iam_invite_create_v1", actor, { p_email: `n${n}@example.test`, p_phone: null, p_role: role, p_target_type: null, p_target_id: null, p_token_hash: sha(n), p_expires_at: new Date(Date.now() + 86400_000).toISOString(), p_campus_ids: campuses, ...extra });

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await seedMulticampus(db);
  await db.exec(`
    insert into auth.users (id) values ('${T2}'), ('${T3}'), ('${GUARD}'), ('${STUD}'), ('${NEWU}'), ('${NEWU2}'), ('${SA}');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
      ('${M.T2}', '${A}', '${T2}', 'teacher', 'active'), ('${M.T3}', '${A}', '${T3}', 'teacher', 'active'),
      ('${M.GUARD}', '${A}', '${GUARD}', 'parent', 'active'), ('${M.STUD}', '${A}', '${STUD}', 'student', 'active'), ('${M.SA}', '${A}', '${SA}', 'super_admin', 'active');
    insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, staff_category) values ('${A}', '${T2}', 'T2', 'Synthetic Teacher Two', 'teaching');
  `);
}, 600_000);

describe("directory: who can see whom", () => {
  it("lists the school's members with campus, extra roles and the linked person; only administrators may", async () => {
    const l = await t("iam_member_list_v1", PRIN, { p: { limit: 100 } });
    expect(l.total).toBeGreaterThanOrEqual(12);
    const t2 = l.items.find((x: Any) => x.membership_id === M.T2);
    expect(t2).toMatchObject({ role: "teacher", status: "active", person: { type: "staff", name: "Synthetic Teacher Two" } });
    expect(JSON.stringify(l)).not.toMatch(/token|password|secret/i);
    expect((await t("iam_member_list_v1", PRIN, { p: { q: "teacher two" } })).total).toBe(1);
    expect(await code(t("iam_member_list_v1", TEACH, { p: {} }))).toBe("42501");
    expect(await code(t("iam_member_list_v1", U.parent, { p: {} }))).toBe("42501");
    expect(await code(t("iam_member_list_v1", ACCT, { p: {} }))).toBe("42501");
  });
  it("another school's members never appear, and ids from another school answer 404", async () => {
    const b = await t("iam_member_list_v1", U.pB, { p: {} }, B);
    expect(b.items.every((x: Any) => x.membership_id === MEM.pB)).toBe(true);
    expect(await code(t("iam_member_get_v1", U.pB, { p_membership_id: M.T2 }, B))).toBe("P0404");
    expect(await code(t("iam_member_list_v1", PRIN, { p: {} }, B))).toBe("42501");
  });
  it("a campus-scoped administrator sees only members wholly inside their campuses", async () => {
    const l = await t("iam_member_list_v1", MAINP, { p: {} });
    expect(l.items.map((x: Any) => x.membership_id)).toEqual([MEM.cpMain]);
    expect(await code(t("iam_member_get_v1", MAINP, { p_membership_id: M.T2 }))).toBe("P0404");
    expect(await code(t("iam_events_list_v1", MAINP, { p: {} }))).toBe("42501");
  });
});

describe("membership lifecycle and immediate loss of access", () => {
  it("suspending cuts access at once; reactivating restores it; the reason and the actor are on the record", async () => {
    expect(await member(T2)).toBe(true);
    expect((await status(M.T2, "suspend")).status).toBe("suspended"); expect(await member(T2)).toBe(false);
    expect(await code(status(M.T2, "suspend"))).toBe("P0409");
    expect((await status(M.T2, "reactivate")).status).toBe("active"); expect(await member(T2)).toBe(true);
    const h = await t("iam_member_get_v1", PRIN, { p_membership_id: M.T2 });
    expect(h.history.map((e: Any) => e.action)).toEqual(expect.arrayContaining(["membership.suspend", "membership.reactivate"]));
    expect(h.history.find((e: Any) => e.action === "membership.suspend")).toMatchObject({ actor_user_id: PRIN, actor_role: "principal" });
  });
  it("termination ends extra roles, grants and open requests, and only a reinstatement brings the person back", async () => {
    await t("iam_extra_role_add_v1", PRIN, { p_membership_id: M.T3, p_role: "parent", p_ends_at: null, p_reason: "also a parent" });
    await t("iam_grant_create_v1", PRIN, { p_membership_id: M.T3, p_permission: "sis:write", p_days: 5, p_reason: "cover duty" });
    await t("iam_request_create_v1", T3, { p_kind: "extra_role", p_payload: { role: "student" }, p_reason: "evening course" });
    await status(M.T3, "terminate", PRIN, "left the school");
    expect(await member(T3)).toBe(false);
    expect(await q(`select 1 from public.iam_extra_roles where membership_id='${M.T3}' and revoked_at is null`)).toHaveLength(0);
    expect(await q(`select 1 from public.iam_access_grants where membership_id='${M.T3}' and revoked_at is null`)).toHaveLength(0);
    expect(await q(`select 1 from public.iam_access_requests where subject_membership_id='${M.T3}' and status='pending'`)).toHaveLength(0);
    expect(await code(status(M.T3, "reactivate"))).toBe("P0409");
    expect((await status(M.T3, "reinstate", PRIN, "rehired")).status).toBe("active"); expect(await member(T3)).toBe(true);
  });
  it("nobody suspends themselves, a peer, or someone above them; teachers and office staff cannot suspend anyone", async () => {
    expect(await code(status(MEM.pA, "suspend", PRIN))).toBe("42501");
    expect(await code(status(MEM.pA2, "suspend", PRIN))).toBe("42501");
    expect(await code(status(M.SA, "suspend", PRIN))).toBe("42501");
    expect(await code(status(M.T2, "suspend", OFFICE))).toBe("42501");
    expect(await code(status(M.T2, "suspend", TEACH))).toBe("42501");
    expect(await code(status(M.T2, "suspend", PRIN, "x"))).toBe("22023");
    expect(await member(PRIN)).toBe(true);
  });
  it("a campus-scoped administrator can only act on people inside their campuses", async () => {
    expect(await code(status(M.T2, "suspend", MAINP))).toBe("P0404");
  });
  it("another school's administrator cannot touch this school's members", async () => {
    expect(await code(t("iam_member_status_v1", U.pB, { p_membership_id: M.T2, p_action: "suspend", p_reason: "attack attempt" }, B))).toBe("P0404");
    expect(await member(T2)).toBe(true);
  });
  it("concurrent suspensions of the same person leave one consistent state", async () => {
    const r = await Promise.allSettled([status(M.T2, "suspend", PRIN), status(M.T2, "suspend", PRIN2)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((await q<{ status: string }>(`select status::text from public.tenant_memberships where id='${M.T2}'`))[0]!.status).toBe("suspended");
    await status(M.T2, "reactivate");
  });
});

describe("roles: assignment, escalation and stale access", () => {
  it("a role change takes effect at once for RLS and is audited with before and after", async () => {
    expect(await roleIs(T2, ["teacher"])).toBe(true);
    const r = await t("iam_role_set_v1", PRIN, { p_membership_id: M.T2, p_role: "admin_staff", p_designation: null, p_reason: "moved to the office" });
    expect(r.role).toBe("admin_staff");
    expect(await roleIs(T2, ["teacher"])).toBe(false); expect(await roleIs(T2, ["admin_staff"])).toBe(true);
    const e = (await t("iam_events_list_v1", PRIN, { p: { action: "membership.role_changed", target_user_id: T2 } }))[0];
    expect(e).toMatchObject({ actor_user_id: PRIN, before: { role: "teacher" }, after: { role: "admin_staff" } });
    await t("iam_role_set_v1", PRIN, { p_membership_id: M.T2, p_role: "teacher", p_designation: null, p_reason: "back to teaching" });
  });
  it("privilege escalation is refused: no self change, no peer or higher role, no one below administrator acts", async () => {
    expect(await code(t("iam_role_set_v1", PRIN, { p_membership_id: MEM.pA, p_role: "principal", p_designation: null, p_reason: "self" }))).toBe("42501");
    expect(await code(t("iam_role_set_v1", PRIN, { p_membership_id: M.T2, p_role: "principal", p_designation: null, p_reason: "promote" }))).toBe("42501");
    expect(await code(t("iam_role_set_v1", PRIN, { p_membership_id: M.T2, p_role: "super_admin", p_designation: null, p_reason: "promote" }))).toBe("22023");
    expect(await code(t("iam_role_set_v1", OFFICE, { p_membership_id: M.T2, p_role: "admin_staff", p_designation: null, p_reason: "promote" }))).toBe("42501");
    expect(await code(t("iam_role_set_v1", T2, { p_membership_id: M.T3, p_role: "admin_staff", p_designation: null, p_reason: "promote" }))).toBe("42501");
    expect(await code(t("iam_role_set_v1", PRIN, { p_membership_id: M.T2, p_role: "parent", p_designation: null, p_reason: "swap" }))).toBe("22023");
    expect(await code(t("iam_role_set_v1", MAINP, { p_membership_id: M.T2, p_role: "accountant", p_designation: null, p_reason: "outside campus" }))).toBe("P0404");
    expect(await code(t("iam_role_set_v1", PRIN, { p_membership_id: M.T2, p_role: "accountant", p_designation: "BAD DESIG", p_reason: "shape" }))).toBe("22023");
    expect(await roleIs(T2, ["teacher"])).toBe(true);
  });
  it("a designated administrator (narrowed role) cannot use the identity functions", async () => {
    await db.exec(`update public.tenant_memberships set designation = 'vice_principal' where id = '${MEM.pA2}'`);
    expect(await code(status(M.T2, "suspend", PRIN2))).toBe("42501");
    await db.exec(`update public.tenant_memberships set designation = null where id = '${MEM.pA2}'`);
  });
  it("only a super admin makes a principal, and a principal cannot demote a peer", async () => {
    expect((await t("iam_role_set_v1", SA, { p_membership_id: M.T3, p_role: "principal", p_designation: null, p_reason: "new principal" })).role).toBe("principal");
    expect(await code(t("iam_role_set_v1", PRIN, { p_membership_id: M.T3, p_role: "teacher", p_designation: null, p_reason: "demote a peer" }))).toBe("42501");
    await t("iam_role_set_v1", SA, { p_membership_id: M.T3, p_role: "teacher", p_designation: null, p_reason: "undo" });
  });
  it("concurrent role changes to the same person do not interleave", async () => {
    const r = await Promise.allSettled([
      t("iam_role_set_v1", PRIN, { p_membership_id: M.T3, p_role: "admin_staff", p_designation: null, p_reason: "one", p_expected_role: "teacher" }),
      t("iam_role_set_v1", PRIN2, { p_membership_id: M.T3, p_role: "accountant", p_designation: null, p_reason: "two", p_expected_role: "teacher" }),
    ]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(r.filter((x) => x.status === "rejected").map((x) => ((x as PromiseRejectedResult).reason as RpcError).code)).toEqual(["P0409"]);
    await t("iam_role_set_v1", PRIN, { p_membership_id: M.T3, p_role: "teacher", p_designation: null, p_reason: "reset" });
  });
});

describe("multi-role and campus scope", () => {
  it("a teacher who is also a parent: the extra role works for RLS, ends on time, and can be removed", async () => {
    expect(await roleIs(T2, ["parent"])).toBe(false);
    await t("iam_extra_role_add_v1", PRIN, { p_membership_id: M.T2, p_role: "parent", p_ends_at: null, p_reason: "has a child here" });
    expect(await roleIs(T2, ["parent"])).toBe(true); expect(await roleIs(T2, ["teacher"])).toBe(true);
    expect(await code(t("iam_extra_role_add_v1", PRIN, { p_membership_id: M.T2, p_role: "parent", p_ends_at: null, p_reason: "again" }))).toBe("P0409");
    expect(await code(t("iam_extra_role_add_v1", PRIN, { p_membership_id: M.T2, p_role: "principal", p_ends_at: null, p_reason: "escalate" }))).toBe("22023");
    expect(await code(t("iam_extra_role_add_v1", PRIN, { p_membership_id: M.T2, p_role: "teacher", p_ends_at: null, p_reason: "same" }))).toBe("P0409");
    await t("iam_extra_role_remove_v1", PRIN, { p_membership_id: M.T2, p_role: "parent", p_reason: "child left" });
    expect(await roleIs(T2, ["parent"])).toBe(false);
    await t("iam_extra_role_add_v1", PRIN, { p_membership_id: M.T2, p_role: "student", p_ends_at: new Date(Date.now() + 3600_000).toISOString(), p_reason: "short course" });
    expect(await roleIs(T2, ["student"])).toBe(true);
    await db.exec(`update public.iam_extra_roles set ends_at = now() - interval '1 minute' where membership_id = '${M.T2}' and role = 'student'`);
    expect(await roleIs(T2, ["student"])).toBe(false);
  });
  it("campus scope goes through M28: assigned, visible to M28's resolver, never widened by clearing the last campus, and logged", async () => {
    await t("iam_scope_set_v1", PRIN, { p_membership_id: M.T2, p_campus_id: C.main, p_designation: null, p_reason: "works at Main" });
    expect((await q<{ s: Any }>(`select private.campus_scope_state('${A}', '${T2}') s`))[0]!.s).toMatchObject({ mode: "scoped", campus_ids: [C.main] });
    expect((await t("iam_member_get_v1", MAINP, { p_membership_id: M.T2 })).campuses.map((c: Any) => c.campus_id)).toEqual([C.main]);
    expect(await code(t("iam_scope_clear_v1", PRIN, { p_membership_id: M.T2, p_campus_id: C.main, p_reason: "would widen" }))).toBe("P0409");
    expect(await code(t("iam_scope_set_v1", MAINP, { p_membership_id: M.T2, p_campus_id: C.north, p_designation: null, p_reason: "not my campus" }))).toBe("42501");
    expect(await code(t("iam_scope_set_v1", PRIN, { p_membership_id: MEM.pA, p_campus_id: C.main, p_designation: null, p_reason: "self" }))).toBe("42501");
    expect(await code(t("iam_scope_set_v1", PRIN, { p_membership_id: M.GUARD, p_campus_id: C.main, p_designation: null, p_reason: "parents have none" }))).toBe("22023");
    const ev = await t("iam_events_list_v1", PRIN, { p: { category: "scope" } });
    expect(ev[0]).toMatchObject({ action: "scope.set", target_user_id: T2, campus_id: C.main });
  });
});

describe("invitation, onboarding, membership, role and campus", () => {
  it("rank rules on who may invite whom, and campus rules for scoped inviters", async () => {
    expect(await code(invite(OFFICE, "principal", [C.north]))).toBe("42501");
    expect(await code(invite(PRIN, "principal"))).toBe("42501");
    expect(await code(invite(TEACH, "teacher"))).toBe("42501");
    expect(await code(invite(OFFICE, "teacher"))).toBe("22023");
    expect(await code(invite(OFFICE, "teacher", [C.main]))).toBe("P0404");
    expect(await code(invite(PRIN, "teacher", [C.bMain]))).toBe("P0404");
    expect(await code(invite(PRIN, "parent", [C.main]))).toBe("22023");
    expect(await code(invite(PRIN, "teacher", [], 7, { p_expires_at: new Date(Date.now() + 90 * 86400_000).toISOString() }))).toBe("22023");
    expect((await invite(OFFICE, "teacher", [C.north])).campus_ids).toEqual([C.north]);
  });
  it("invitation to membership with campus scope: the accepted person is active, scoped to North, and the log shows it", async () => {
    await invite(OFFICE, "teacher", [C.north], 900, { p_email: "new.teacher@example.test" });
    const r = await call<Any>(rpc, "accept_tenant_invitation", { p_token_hash: sha(900), p_user_id: NEWU });
    expect(r.role).toBe("teacher");
    expect((await q<{ s: Any }>(`select private.campus_scope_state('${A}', '${NEWU}') s`))[0]!.s).toMatchObject({ mode: "scoped", campus_ids: [C.north] });
    expect(await code(call(rpc, "accept_tenant_invitation", { p_token_hash: sha(900), p_user_id: NEWU }))).toBe("P0409");
    const ev = await t("iam_events_list_v1", PRIN, { p: { target_user_id: NEWU } });
    expect(ev.map((e: Any) => e.action)).toEqual(expect.arrayContaining(["invite.accepted"]));
  });
  it("an invitation cannot lift a suspension or a termination", async () => {
    const mem = (await q<{ id: string }>(`select id from public.tenant_memberships where user_id='${NEWU}'`))[0]!.id;
    await status(mem, "suspend", PRIN, "pending investigation");
    await invite(PRIN, "teacher", [], 901, { p_email: "new.teacher@example.test" });
    expect(await code(call(rpc, "accept_tenant_invitation", { p_token_hash: sha(901), p_user_id: NEWU }))).toBe("P0409");
    expect(await member(NEWU)).toBe(false);
    await status(mem, "terminate", PRIN, "dismissed");
    expect(await member(NEWU)).toBe(false);
  });
  it("guardian logins link to their own record through the invitation and have no staff campus scope", async () => {
    const g = (await q<{ id: string }>(`insert into public.guardians (tenant_id, full_name, phone) values ('${A}', 'Synthetic Guardian', '+919800000099') returning id`))[0]!.id;
    await invite(PRIN, "parent", [], 910, { p_email: "guardian@example.test", p_target_type: "guardian", p_target_id: g });
    await call(rpc, "accept_tenant_invitation", { p_token_hash: sha(910), p_user_id: NEWU2 });
    expect((await q<{ user_id: string }>(`select user_id from public.guardians where id='${g}'`))[0]!.user_id).toBe(NEWU2);
    expect((await q<{ s: Any }>(`select private.campus_scope_state('${A}', '${NEWU2}') s`))[0]!.s.mode).toBe("self_only");
    expect(await code(t("iam_member_list_v1", NEWU2, { p: {} }))).toBe("42501");
    expect(await code(t("iam_events_list_v1", NEWU2, { p: {} }))).toBe("42501");
  });
});

describe("access requests and temporary grants", () => {
  let req = "";
  it("anyone active may ask; the same request cannot be opened twice; limits apply", async () => {
    req = (await t("iam_request_create_v1", T2, { p_kind: "extra_role", p_payload: { role: "parent" }, p_reason: "my child studies here" })).id;
    expect(await code(t("iam_request_create_v1", T2, { p_kind: "extra_role", p_payload: { role: "parent" }, p_reason: "again please" }))).toBe("P0409");
    expect(await code(t("iam_request_create_v1", T2, { p_kind: "extra_role", p_payload: { role: "teacher" }, p_reason: "same as main" }))).toBe("22023");
    expect(await code(t("iam_request_create_v1", T2, { p_kind: "permission", p_payload: { permission: "console:roles.manage", days: 3 }, p_reason: "give me admin" }))).toBe("22023");
    expect(await code(t("iam_request_create_v1", T2, { p_kind: "permission", p_payload: { permission: "sis:write", days: 80 }, p_reason: "too long" }))).toBe("22023");
    expect(await code(t("iam_request_create_v1", PRIN, { p_kind: "campus_scope", p_payload: { campus_id: C.north }, p_reason: "already everywhere" }))).toBe("22023");
    expect(await code(t("iam_request_create_v1", "99999999-0000-4000-8000-000000000001", { p_kind: "extra_role", p_payload: { role: "parent" }, p_reason: "stranger" }))).toBe("42501");
  });
  it("separation of duties: the requester cannot decide, a teacher cannot decide, a principal cannot decide a peer's request", async () => {
    expect(await code(t("iam_request_decide_v1", T2, { p_request_id: req, p_approve: true, p_note: null }))).toBe("42501");
    expect(await code(t("iam_request_decide_v1", TEACH, { p_request_id: req, p_approve: true, p_note: null }))).toBe("42501");
    const own = (await t("iam_request_create_v1", PRIN2, { p_kind: "permission", p_payload: { permission: "mis:read", days: 2 }, p_reason: "need reports" })).id;
    expect(await code(t("iam_request_decide_v1", PRIN2, { p_request_id: own, p_approve: true, p_note: null }))).toBe("42501");
    expect(await code(t("iam_request_decide_v1", PRIN, { p_request_id: own, p_approve: true, p_note: null }))).toBe("42501");
    expect(await code(t("iam_request_decide_v1", U.pB, { p_request_id: req, p_approve: true, p_note: null }, B))).toBe("P0404");
  });
  it("approval applies the change; rejection and cancel change nothing", async () => {
    expect((await t("iam_request_decide_v1", PRIN, { p_request_id: req, p_approve: true, p_note: "ok" })).status).toBe("approved");
    expect(await roleIs(T2, ["parent"])).toBe(true);
    expect(await code(t("iam_request_decide_v1", PRIN, { p_request_id: req, p_approve: true, p_note: null }))).toBe("P0409");
    await t("iam_extra_role_remove_v1", PRIN, { p_membership_id: M.T2, p_role: "parent", p_reason: "cleanup" });
    const r2 = (await t("iam_request_create_v1", T2, { p_kind: "extra_role", p_payload: { role: "student" }, p_reason: "course work" })).id;
    expect((await t("iam_request_decide_v1", PRIN, { p_request_id: r2, p_approve: false, p_note: "no" })).status).toBe("rejected");
    expect(await roleIs(T2, ["student"])).toBe(false);
    const r3 = (await t("iam_request_create_v1", T2, { p_kind: "extra_role", p_payload: { role: "student" }, p_reason: "course again" })).id;
    expect((await t("iam_request_cancel_v1", T2, { p_request_id: r3 })).status).toBe("cancelled");
    expect(await code(t("iam_request_cancel_v1", PRIN, { p_request_id: r3 }))).toBe("P0404");
    expect((await t("iam_request_list_v1", T2, {})).length).toBeGreaterThanOrEqual(3);
    expect((await t("iam_request_list_v1", PRIN, {})).length).toBeGreaterThanOrEqual(3);
    expect(await t("iam_request_list_v1", TEACH, {})).toEqual([]);
  });
  it("a campus request from a scoped person adds the campus through M28; an expired request cannot be approved", async () => {
    const r = (await t("iam_request_create_v1", T2, { p_kind: "campus_scope", p_payload: { campus_id: C.north }, p_reason: "covering North on Fridays" })).id;
    await t("iam_request_decide_v1", PRIN, { p_request_id: r, p_approve: true, p_note: null });
    expect((await q<{ s: Any }>(`select private.campus_scope_state('${A}', '${T2}') s`))[0]!.s.campus_ids.sort()).toEqual([C.main, C.north].sort());
    const old = (await t("iam_request_create_v1", T2, { p_kind: "extra_role", p_payload: { role: "student" }, p_reason: "old request" })).id;
    await db.exec(`update public.iam_access_requests set expires_at = now() - interval '1 day' where id = '${old}'`);
    expect((await t("iam_request_decide_v1", PRIN, { p_request_id: old, p_approve: true, p_note: null })).status).toBe("expired");
    expect(await roleIs(T2, ["student"])).toBe(false);
  });
  it("temporary grants: created, visible to the middleware, revoked at once, never for powers that cannot be lent", async () => {
    const g = await t("iam_grant_create_v1", PRIN, { p_membership_id: M.T2, p_permission: "sis:write", p_days: 5, p_reason: "cover for a week" });
    const ctx = async () => (await q<{ c: Any }>(`select public.iam_access_context_v1('${A}', '${T2}') c`))[0]!.c;
    expect((await ctx()).grants).toEqual(["sis:write"]); expect((await ctx()).mfa_required).toBe(false);
    for (const p of ["console:roles.manage", "invites:manage", "not a permission"]) {
      expect(await code(t("iam_grant_create_v1", PRIN, { p_membership_id: M.T2, p_permission: p, p_days: 5, p_reason: "nope nope" }))).toBe("42501");
    }
    expect(await code(t("iam_grant_create_v1", PRIN, { p_membership_id: M.T2, p_permission: "sis:write", p_days: 91, p_reason: "too long" }))).toBe("22023");
    expect(await code(t("iam_grant_create_v1", MAINP, { p_membership_id: M.T2, p_permission: "sis:write", p_days: 5, p_reason: "outside campus" }))).toBe("P0404");
    await t("iam_grant_revoke_v1", PRIN, { p_grant_id: g.id, p_reason: "cover over" });
    expect((await ctx()).grants).toEqual([]);
    expect(await code(t("iam_grant_revoke_v1", PRIN, { p_grant_id: g.id, p_reason: "twice please" }))).toBe("P0409");
    const g2 = await t("iam_grant_create_v1", PRIN, { p_membership_id: M.T2, p_permission: "mis:read", p_days: 1, p_reason: "one day only" });
    await db.exec(`update public.iam_access_grants set created_at = now() - interval '3 days', expires_at = now() - interval '1 day' where id = '${g2.id}'`);
    expect((await ctx()).grants).toEqual([]);
    expect((await call<Any>(rpc, "iam_sweep_v1", { p_tenant_id: A })).grants_expired).toBeGreaterThanOrEqual(1);
    expect(await code(t("iam_grant_list_v1", TEACH, {}))).toBe("42501");
  });
});

describe("security policy, MFA, reviews, inactive accounts and the immutable log", () => {
  it("the MFA policy is versioned, validated and reported per person", async () => {
    expect((await t("iam_policy_get_v1", PRIN, {})).mfa_required_roles).toEqual([]);
    expect((await t("iam_policy_set_v1", PRIN, { p: { mfa_required_roles: ["principal", "accountant"], inactive_days: 60 }, p_expected_version: 1 })).version).toBe(2);
    expect(await code(t("iam_policy_set_v1", PRIN, { p: { inactive_days: 90 }, p_expected_version: 1 }))).toBe("P0409");
    expect(await code(t("iam_policy_set_v1", PRIN, { p: { mfa_required_roles: ["wizard"] } }))).toBe("22023");
    expect(await code(t("iam_policy_set_v1", PRIN, { p: { max_grant_days: 500 } }))).toBe("22023");
    expect(await code(t("iam_policy_set_v1", OFFICE, { p: { mfa_required_roles: [] } }))).toBe("42501");
    const ctx = async (u: string) => (await q<{ c: Any }>(`select public.iam_access_context_v1('${A}', '${u}') c`))[0]!.c;
    expect((await ctx(PRIN)).mfa_required).toBe(true); expect((await ctx(ACCT)).mfa_required).toBe(true); expect((await ctx(OFFICE)).mfa_required).toBe(false);
    expect(await ctx(NEWU)).toBeNull();
    expect((await t("iam_events_list_v1", PRIN, { p: { category: "policy" } }))[0]).toMatchObject({ action: "policy.changed", after: { inactive_days: 60 } });
  });
  it("inactive accounts are found from last activity; activity is recorded at most hourly", async () => {
    await db.exec(`update public.tenant_memberships set created_at = now() - interval '200 days' where id in ('${M.T2}', '${MEM.legacy}')`);
    const l = await t("iam_inactive_v1", PRIN, {});
    expect(l.days).toBe(60); expect(l.items.map((x: Any) => x.membership_id)).toEqual(expect.arrayContaining([M.T2, MEM.legacy]));
    await call(rpc, "iam_touch_v1", { p_tenant_id: A, p_user_id: T2 });
    const first = (await q<{ t: string }>(`select last_active_at::text t from public.iam_member_state where membership_id='${M.T2}'`))[0]!.t;
    await call(rpc, "iam_touch_v1", { p_tenant_id: A, p_user_id: T2 });
    expect((await q<{ t: string }>(`select last_active_at::text t from public.iam_member_state where membership_id='${M.T2}'`))[0]!.t).toBe(first);
    expect((await t("iam_inactive_v1", PRIN, {})).items.map((x: Any) => x.membership_id)).not.toContain(M.T2);
    expect(await code(t("iam_inactive_v1", OFFICE, {}))).toBe("42501");
  });
  it("an access review snapshots staff, decides each person, applies suspensions, and only closes when complete", async () => {
    const rv = await t("iam_review_start_v1", PRIN, { p_title: "Termly access review" });
    expect(rv.items.length).toBeGreaterThan(3); expect(rv.items.every((i: Any) => i.membership_id !== MEM.pA)).toBe(true);
    expect(await code(t("iam_review_start_v1", PRIN, { p_title: "Second one" }))).toBe("P0409");
    expect(await code(t("iam_review_close_v1", PRIN, { p_review_id: rv.id }))).toBe("P0409");
    const legacy = rv.items.find((i: Any) => i.membership_id === MEM.legacy);
    expect((await t("iam_review_decide_v1", PRIN, { p_item_id: legacy.id, p_decision: "suspend", p_note: "no longer needed" })).decision).toBe("suspend");
    expect(await member(U.legacy)).toBe(false);
    expect(await code(t("iam_review_decide_v1", TEACH, { p_item_id: legacy.id, p_decision: "keep", p_note: null }))).toBe("42501");
    expect((await t("iam_review_list_v1", PRIN, {})).length).toBe(1);
  });
  it("the event log cannot be edited or deleted, even directly, and direct membership edits are still recorded", async () => {
    await expect(db.query(`update public.iam_events set action = 'x.y.z' where tenant_id = '${A}'`)).rejects.toThrow();
    await expect(db.query(`delete from public.iam_events where tenant_id = '${A}'`)).rejects.toThrow();
    await expect(db.query(`truncate public.iam_events`)).rejects.toThrow();
    await db.exec(`update public.tenant_memberships set status = 'suspended' where id = '${M.T3}'`);
    const e = (await t("iam_events_list_v1", PRIN, { p: { target_user_id: T3, action: "membership.status_changed" } }))[0];
    expect(e.meta.path).toBe("direct"); expect(e.actor_user_id).toBeNull();
    await db.exec(`update public.tenant_memberships set status = 'active' where id = '${M.T3}'`);
  });
  it("security events accept only known actions and keep no secrets", async () => {
    await call(rpc, "iam_security_event_v1", { p_tenant_id: A, p_user_id: T2, p_action: "security.mfa_required", p_meta: { permission: "sis:write", token: "SECRET-TOKEN", route: "/api/v1/students" } });
    expect(await code(call(rpc, "iam_security_event_v1", { p_tenant_id: A, p_user_id: T2, p_action: "security.password", p_meta: {} }))).toBe("22023");
    const e = (await t("iam_events_list_v1", PRIN, { p: { category: "security" } }))[0];
    expect(e.meta).toEqual({ permission: "sis:write", route: "/api/v1/students" });
    expect(JSON.stringify(await t("iam_events_list_v1", PRIN, { p: { limit: 500 } }))).not.toContain("SECRET-TOKEN");
  });
  it("the effective view explains a person's access and shows trust memberships", async () => {
    const trust = (await q<{ id: string }>(`insert into public.trusts (name, slug) values ('Synthetic Trust', 'syn-trust-iam') returning id`))[0]!.id;
    await db.exec(`insert into public.trust_memberships (trust_id, user_id, role, status) values ('${trust}', '${T2}', 'trust_analyst', 'active')`);
    const e = await t("iam_effective_v1", PRIN, { p_membership_id: M.T2 });
    expect(e.current).toMatchObject({ role: "teacher", status: "active" }); expect(e.current.campus_scope.mode).toBe("scoped");
    expect(e.trusts).toEqual([{ trust_id: trust, role: "trust_analyst", status: "active" }]);
    expect(e.explain.length).toBeGreaterThan(3);
    expect(await code(t("iam_effective_v1", TEACH, { p_membership_id: M.T2 }))).toBe("42501");
  });
});

describe("cross-module workflows: campus scope, trust and family access", () => {
  it("campus-scoped membership is what M28 enforces: Main yes, North no, and the scope follows the person after an approved request", async () => {
    const allows = async (u: string, c: string) => (await q<{ ok: boolean }>(`select private.campus_allows_user('${A}', '${u}', '${c}') ok`))[0]!.ok;
    await t("iam_scope_set_v1", PRIN, { p_membership_id: M.T3, p_campus_id: C.main, p_designation: null, p_reason: "joins Main campus" });
    expect(await allows(T3, C.main)).toBe(true); expect(await allows(T3, C.north)).toBe(false);
    const r = (await t("iam_request_create_v1", T3, { p_kind: "campus_scope", p_payload: { campus_id: C.north }, p_reason: "also teaches at North" })).id;
    expect(await allows(T3, C.north)).toBe(false);
    await t("iam_request_decide_v1", PRIN, { p_request_id: r, p_approve: true, p_note: null });
    expect(await allows(T3, C.north)).toBe(true);
    await status(M.T3, "suspend", PRIN, "ends access everywhere");
    expect(await member(T3)).toBe(false);
    await status(M.T3, "reactivate", PRIN, "back");
  });
  it("a trust member is not a school member: M27 only reports it, and M28 gives nothing without a valid grant", async () => {
    const trust = (await q<{ id: string }>(`select id from public.trusts where slug = 'syn-trust-iam'`))[0]!.id;
    expect(await member(T2)).toBe(true);
    expect((await q(`select * from public.trust_access_v1('${T2}', '${trust}')`))).toHaveLength(0);
    const ghost = id("f", 40);
    await db.exec(`insert into auth.users (id) values ('${ghost}')`);
    await db.exec(`insert into public.trust_memberships (trust_id, user_id, role, status) values ('${trust}', '${ghost}', 'trust_analyst', 'active')`);
    expect(await member(ghost)).toBe(false);
    expect((await q<{ m: Any }>(`select public.iam_me_v1('${A}', '${ghost}') m`))[0]!.m).toMatchObject({ current: null, trusts: [{ trust_id: trust, role: "trust_analyst" }] });
    expect(await code(t("iam_member_list_v1", ghost, { p: {} }))).toBe("42501");
  });
  it("a student sees only their own identity: no directory, no log, no policy, no requests of others", async () => {
    for (const fn of ["iam_member_list_v1", "iam_events_list_v1", "iam_policy_get_v1", "iam_inactive_v1", "iam_grant_list_v1", "iam_review_list_v1"]) {
      expect(await code(t(fn, STUD, fn === "iam_member_list_v1" || fn === "iam_events_list_v1" ? { p: {} } : {}))).toBe("42501");
    }
    expect(await t("iam_request_list_v1", STUD, {})).toEqual([]);
    expect((await q<{ m: Any }>(`select public.iam_me_v1('${A}', '${STUD}') m`))[0]!.m.current).toMatchObject({ role: "student", campus_scope: { mode: "self_only" } });
  });
});

describe("direct database access", () => {
  it("clients cannot read or write any identity table or run any identity function", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      for (const tb of ["iam_events", "iam_member_state", "iam_extra_roles", "iam_access_grants", "iam_access_requests", "iam_policy", "iam_reviews", "iam_review_items", "iam_invite_campuses"]) {
        expect(await as(db, { role, userId: PRIN }, () => denied(db.query(`select 1 from public.${tb} limit 1`)))).toBe("42501");
      }
      expect(await as(db, { role, userId: PRIN }, () => denied(db.query(`select public.iam_member_list_v1('${A}', '${PRIN}', '{}')`)))).toBe("42501");
      expect(await as(db, { role, userId: PRIN }, () => denied(db.query(`select private.iam_rank('principal')`)))).toBe("42501");
    }
  });
});
