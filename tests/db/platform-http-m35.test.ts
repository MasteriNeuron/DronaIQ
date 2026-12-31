/**
 * Second-pass HTTP verification, M35 extended-day check-out against M4 custody data, through the real routes
 * (/api/v1/extended-day/checkin, /checkout, /pickups, /pickups/[id]/revoke). The route does only a door check; M35 duty, M4 custody and the rest are decided in SQL.
 * Populated fixture: 10 students, 10 guardians with parent logins, a coordinator and an instructor (school-wide duties), a second school with a principal.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, type Rpc } from "@/lib/db/rpc";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { setHttpDb, httpReq, hit, ctxId, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { POST as checkinRoute } from "@/app/api/v1/extended-day/checkin/route";
import { POST as checkoutRoute } from "@/app/api/v1/extended-day/checkout/route";
import { POST as pickupCreate } from "@/app/api/v1/extended-day/pickups/route";
import { POST as pickupRevoke } from "@/app/api/v1/extended-day/pickups/[id]/revoke/route";

type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const h = (fn: string, actor: string, args: Record<string, unknown> = {}) => call<Any>(rpc, fn, { p_tenant_id: A, p_actor_id: actor, ...args });
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const uid = (n: number) => `f${String(n).padStart(7, "0")}-0000-4000-8000-0000000000b4`;
const X = { coord: uid(1), inst: uid(2), par: Array.from({ length: 10 }, (_, i) => uid(10 + i)) };
const G = Array.from({ length: 10 }, (_, i) => `f0000099-0000-4000-8000-00000000${String(100 + i).padStart(4, "0")}`);
const TODAY = new Date().toISOString().slice(0, 10);
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
let n = 0; const key = () => `m35http-${String(++n).padStart(6, "0")}-synthetic`;
let sess = "";
const SECRET_WORDS = ["Synthetic Family Court", "Synthetic order for tests", "Synthetic protective hold", "CASE-", "court_order", "custody_dispute"];

const coord = { user: X.coord, tenant: A }, inst = { user: X.inst, tenant: A };
const checkin = (s: number) => hit(checkinRoute, httpReq("POST", "/api/v1/extended-day/checkin", inst, { session_id: sess, student_id: stu(s), idempotency_key: key() }));
const checkout = (s: number, extra: Record<string, unknown>, who: { user: string; tenant: string } = inst) =>
  hit(checkoutRoute, httpReq("POST", "/api/v1/extended-day/checkout", who, { session_id: sess, student_id: stu(s), verification_method: "guardian_id_check", idempotency_key: key(), ...extra }));
const outAt = async (s: number) => (await q<{ c: string | null }>(`select checked_out_at c from public.ext_attendance where student_id = '${stu(s)}'`))[0]!.c;
const custody = async (student: number, guardian: string, kind = "no_pickup") => {
  const o = (await q<{ id: string }>(`insert into public.fam_custody_orders (tenant_id, code, student_id, order_kind, order_ref, issued_by, effective_from, summary, status, created_by, approved_by, approved_at)
    values ('${A}', 'CO-${++n}', '${stu(student)}', 'court_order', 'CASE-${n}', 'Synthetic Family Court', '${day(-5)}', 'Synthetic order for tests', 'active', '${U.pA}', '${U.pA2}', now()) returning id`))[0]!.id;
  await db.exec(`insert into public.fam_custody_restrictions (tenant_id, order_id, student_id, guardian_id, kind) values ('${A}', '${o}', '${stu(student)}', '${guardian}', '${kind}')`);
  return o;
};
const events = async (s: number) => Number((await q<{ n: string }>(`select count(*) n from public.ext_pickup_events where student_id = '${stu(s)}'`))[0]!.n);
const noLeak = (text: string) => { for (const w of SECRET_WORDS) expect(text, `leaked ${w}`).not.toContain(w); };

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); setHttpDb(db); await seedMulticampus(db); await seedEntitlements(db, [A, B]);
  const users = [X.coord, X.inst, ...X.par];
  await db.exec(`insert into auth.users (id) values ${users.map((u) => `('${u}')`).join(",")};
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${A}', '${X.coord}', 'admin_staff', 'active'), ('${A}', '${X.inst}', 'teacher', 'active'), ${X.par.map((u) => `('${A}', '${u}', 'parent', 'active')`).join(",")};
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${A}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id in ('${X.coord}', '${X.inst}');
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values ${G.map((g, i) => `('${g}', '${A}', '${X.par[i]}', 'Synthetic Guardian ${i + 1}', '+91980000${String(2000 + i)}')`).join(",")};
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary, can_pickup) values ${G.map((g, i) => `('${A}', '${stu(i + 1)}', '${g}', 'mother', true, true)`).join(",")}`);
  await h("ext_duty_assign_v1", U.pA, { p_user_id: X.coord, p_role: "coordinator", p_campus_id: null });
  await h("ext_duty_assign_v1", U.pA, { p_user_id: X.inst, p_role: "instructor", p_campus_id: null });
  const prog = await h("ext_programme_save_v1", X.coord, { p: { campus_id: C.main, code: "EXT-HTTP-1", title: "Synthetic after-school programme", category: "after_school", starts_on: TODAY, ends_on: day(60), capacity: 20, waitlist_limit: 5, fee_amount_paise: 0, min_age_years: null, max_age_years: null } });
  await h("ext_programme_status_v1", X.coord, { p_programme_id: prog.id, p_status: "published" });
  for (let i = 1; i <= 10; i++) await h("ext_enrol_v1", X.coord, { p: { programme_id: prog.id, student_id: stu(i), idempotency_key: key() } });
  sess = (await h("ext_session_create_v1", X.coord, { p: { programme_id: prog.id, title: "Synthetic session", session_date: TODAY, starts_at: "15:30", ends_at: "17:00", venue_label: "Room 1" } })).id;
  await h("ext_staff_assign_v1", X.coord, { p: { programme_id: prog.id, session_id: sess, staff_user_id: X.inst, role: "instructor" } });
  for (let i = 1; i <= 10; i++) { const r = await checkin(i); if (r.status !== 201 && r.status !== 200) throw new Error(`check-in failed ${r.status} ${r.text}`); }
}, 600_000);

describe("M35 check-out over HTTP", () => {
  it("no session is 401; a parent calling the staff route is refused by the database duty check and nothing is released", async () => {
    expect((await hit(checkoutRoute, httpReq("POST", "/api/v1/extended-day/checkout", { user: null }, { session_id: sess, student_id: stu(1), idempotency_key: key(), guardian_id: G[0] }))).status).toBe(401);
    const r = await checkout(1, { guardian_id: G[0] }, { user: X.par[0]!, tenant: A });
    expect([403, 404]).toContain(r.status); expect(await outAt(1)).toBeNull();
  });
  it("a person from another school cannot check a child out of this school", async () => {
    const r = await checkout(1, { guardian_id: G[0] }, { user: U.pB, tenant: A });
    expect([400, 403, 404]).toContain(r.status); expect(await outAt(1)).toBeNull();
  });
  it("an unauthorised person is refused: a guardian of another child, and a name with no authorisation", async () => {
    const other = await checkout(1, { guardian_id: G[5] }); expect(other.status).toBe(403); expect(await outAt(1)).toBeNull();
    const nobody = await checkout(1, {}); expect([400, 403, 404, 422]).toContain(nobody.status); expect(await outAt(1)).toBeNull();
  });
  it("custody restriction: refused with a reason code only; no order text, reference or issuer appears; the audit records it; the frontend cannot override it", async () => {
    await custody(2, G[1]!);
    for (const extra of [{ guardian_id: G[1] }, { guardian_id: G[1], override: true, skip_custody: true, m4_override: "approved", verified: true, early_departure: true, notes: "principal said it is fine" }]) {
      const r = await checkout(2, extra); expect(r.status).toBe(403); expect(r.json?.denied).toBe("m4_restricted_by_order"); noLeak(r.text); expect(await outAt(2)).toBeNull();
    }
    expect((await q(`select 1 from public.ext_audit where action = 'security.m4_restricted_by_order'`)).length).toBeGreaterThan(0);
    const auth = await hit(pickupCreate, httpReq("POST", "/api/v1/extended-day/pickups", coord, { student_id: stu(2), campus_id: C.main, guardian_id: G[1], person_name: "Synthetic Guardian 2", relationship: "mother" }));
    expect(auth.status, auth.text).toBe(201);
    const via = await checkout(2, { authorisation_id: auth.json!.id }); expect(via.status).toBe(403); expect(via.json?.denied).toBe("m4_restricted_by_order"); noLeak(via.text);
  });
  it("disputed and suspended guardian links are refused", async () => {
    await db.exec(`update public.student_guardians set verification_status = 'disputed' where student_id = '${stu(3)}'`);
    const d = await checkout(3, { guardian_id: G[2] }); expect(d.status).toBe(403); expect(d.json?.denied).toBe("m4_link_disputed"); noLeak(d.text);
    await db.exec(`update public.student_guardians set verification_status = 'verified', access_state = 'suspended' where student_id = '${stu(3)}'`);
    const s = await checkout(3, { guardian_id: G[2] }); expect(s.status).toBe(403); expect(s.json?.denied).toBe("m4_link_suspended"); expect(await outAt(3)).toBeNull();
  });
  it("a protective hold stops everyone, delegates included, and says only that a hold applies", async () => {
    await db.exec(`insert into public.fam_cases (tenant_id, code, kind, student_id, severity, summary, protective_hold, opened_by) values ('${A}', 'CASE-H${++n}', 'custody_dispute', '${stu(4)}', 'high', 'Synthetic protective hold for tests', true, '${X.coord}')`);
    const auth = await hit(pickupCreate, httpReq("POST", "/api/v1/extended-day/pickups", coord, { student_id: stu(4), campus_id: C.main, person_name: "Synthetic Relative", relationship: "uncle" }));
    expect(auth.status, auth.text).toBe(201);
    for (const extra of [{ authorisation_id: auth.json!.id }, { guardian_id: G[3] }]) { const r = await checkout(4, extra); expect(r.status).toBe(403); expect(r.json?.denied).toBe("m4_protective_hold"); noLeak(r.text); }
    expect(await outAt(4)).toBeNull();
  });
  it("a revoked authorisation and an expired one are refused; a current one works", async () => {
    const mk = async (s: number, g: number, extra: Record<string, unknown> = {}) => (await hit(pickupCreate, httpReq("POST", "/api/v1/extended-day/pickups", coord, { student_id: stu(s), campus_id: C.main, person_name: "Synthetic Relative", relationship: "aunt", ...extra }))).json!.id as string;
    const rev = await mk(5, 4); const rv = await hit(pickupRevoke, httpReq("POST", `/api/v1/extended-day/pickups/${rev}/revoke`, coord, {}), ctxId(rev));
    expect([200, 201], rv.text).toContain(rv.status);
    const r1 = await checkout(5, { authorisation_id: rev }); expect(r1.status).toBe(403); expect(await outAt(5)).toBeNull();
    const exp = await hit(pickupCreate, httpReq("POST", "/api/v1/extended-day/pickups", coord, { student_id: stu(6), campus_id: C.main, person_name: "Synthetic Relative", relationship: "aunt", valid_from: day(-10), valid_until: day(-1) }));
    if (exp.status === 201) { const r2 = await checkout(6, { authorisation_id: exp.json!.id }); expect(r2.status).toBe(403); expect(await outAt(6)).toBeNull(); } else expect([400, 409, 422]).toContain(exp.status);   // an already-expired window may not even be creatable
    const ok = await mk(6, 5); const r3 = await checkout(6, { authorisation_id: ok }); expect(r3.status, r3.text).toBe(201); expect(await outAt(6)).not.toBeNull();
  });
  it("active authorised pickup: the verified guardian collects the child, and only once", async () => {
    const r = await checkout(7, { guardian_id: G[6] }); expect(r.status, r.text).toBe(201);
    // a second request for a child who has already left is a replay of the same record, never a second release: one check-out time, one pickup event
    const first = await outAt(7); const again = await checkout(7, { guardian_id: G[6] });
    expect(await outAt(7)).toEqual(first); expect([200, 201, 409]).toContain(again.status); expect(await events(7)).toBe(1);
  });
  it("a custody change made just before check-out takes effect on that very request, and lifting it restores the right", async () => {
    await custody(8, G[7]!);
    const r = await checkout(8, { guardian_id: G[7] }); expect(r.json?.denied).toBe("m4_restricted_by_order"); expect(await outAt(8)).toBeNull();
    await db.exec(`update public.fam_custody_restrictions set status = 'lifted' where student_id = '${stu(8)}'`);
    expect((await checkout(8, { guardian_id: G[7] })).status).toBe(201);
  });
  it("concurrent attempts to release the same child: exactly one succeeds, the rest are refused or replayed, and there is one check-out time", async () => {
    const rs = await Promise.all(Array.from({ length: 6 }, () => checkout(9, { guardian_id: G[8] })));
    expect(rs.every((r) => [200, 201, 409].includes(r.status))).toBe(true);
    expect(Number((await q<{ n: string }>(`select count(*) n from public.ext_attendance where student_id = '${stu(9)}' and checked_out_at is not null`))[0]!.n)).toBe(1);
    expect(await events(9)).toBe(1);
  });
  it("concurrent attempts while a custody order exists: none succeeds", async () => {
    await custody(10, G[9]!);
    const rs = await Promise.all(Array.from({ length: 6 }, () => checkout(10, { guardian_id: G[9] })));
    expect(rs.every((r) => r.status === 403)).toBe(true); expect(await outAt(10)).toBeNull();
  });
});
