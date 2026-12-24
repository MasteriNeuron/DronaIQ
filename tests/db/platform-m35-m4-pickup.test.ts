/**
 * Platform hardening, Priority P1 (safety critical): M35 extended-day check-out must honour M4 (custody orders, protective holds, disputed or suspended links).
 * Synthetic data only.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { call, type Rpc } from "@/lib/db/rpc";

type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A;
const h = (fn: string, actor: string, args: Record<string, unknown> = {}) => call<Any>(rpc, fn, { p_tenant_id: A, p_actor_id: actor, ...args });
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const uid = (n: number) => `f${String(n).padStart(7, "0")}-0000-4000-8000-0000000000b4`;
const X = { coord: uid(1), inst: uid(2), p1: uid(3), p2: uid(4), p3: uid(5), p4: uid(6), p5: uid(7) };
const G = { g1: "f0000099-0000-4000-8000-0000000000b1", g2: "f0000099-0000-4000-8000-0000000000b2", g3: "f0000099-0000-4000-8000-0000000000b3", g4: "f0000099-0000-4000-8000-0000000000b4", g5: "f0000099-0000-4000-8000-0000000000b5" };
const TODAY = new Date().toISOString().slice(0, 10);
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
let n = 0; const key = () => `m4p-${String(++n).padStart(6, "0")}-synthetic`;
let sess: string;
const checkin = (s: number) => h("ext_checkin_v1", X.inst, { p: { session_id: sess, student_id: stu(s), idempotency_key: key() } });
const checkout = (s: number, extra: Record<string, unknown>) => h("ext_checkout_v1", X.inst, { p: { session_id: sess, student_id: stu(s), verification_method: "guardian_id_check", idempotency_key: key(), ...extra } });
const custody = async (student: number, guardian: string, kind = "no_pickup") => {
  const o = (await q<{ id: string }>(`insert into public.fam_custody_orders (tenant_id, code, student_id, order_kind, order_ref, issued_by, effective_from, summary, status, created_by, approved_by, approved_at)
    values ('${A}', 'CO-${++n}', '${stu(student)}', 'court_order', 'CASE-${n}', 'Synthetic Family Court', '${day(-5)}', 'Synthetic order for tests', 'active', '${U.pA}', '${U.pA2 ?? X.coord}', now()) returning id`))[0]!.id;
  await db.exec(`insert into public.fam_custody_restrictions (tenant_id, order_id, student_id, guardian_id, kind) values ('${A}', '${o}', '${stu(student)}', '${guardian}', '${kind}')`);
  return o;
};

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); await seedMulticampus(db);
  const users = Object.values(X);
  await db.exec(`insert into auth.users (id) values ${users.map((u) => `('${u}')`).join(",")};
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${A}', '${X.coord}', 'admin_staff', 'active'), ('${A}', '${X.inst}', 'teacher', 'active'),
      ${[X.p1, X.p2, X.p3, X.p4, X.p5].map((u) => `('${A}', '${u}', 'parent', 'active')`).join(",")};
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${A}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id in ('${X.coord}', '${X.inst}');
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values ${Object.values(G).map((g, i) => `('${g}', '${A}', '${[X.p1, X.p2, X.p3, X.p4, X.p5][i]}', 'Synthetic Guardian ${i + 1}', '+91980000020${i + 1}')`).join(",")};
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary, can_pickup) values ${Object.values(G).map((g, i) => `('${A}', '${stu(i + 1)}', '${g}', 'mother', true, true)`).join(",")}`);
  await h("ext_duty_assign_v1", U.pA, { p_user_id: X.coord, p_role: "coordinator", p_campus_id: null });
  await h("ext_duty_assign_v1", U.pA, { p_user_id: X.inst, p_role: "instructor", p_campus_id: null });
  const prog = await h("ext_programme_save_v1", X.coord, { p: { campus_id: C.main, code: "EXT-M4-1", title: "Synthetic after-school programme", category: "after_school", starts_on: TODAY, ends_on: day(60), capacity: 20, waitlist_limit: 5, fee_amount_paise: 0, requires_approval: false } });
  await h("ext_programme_status_v1", X.coord, { p_programme_id: prog.id, p_status: "published" });
  for (let i = 1; i <= 5; i++) await h("ext_enrol_v1", X.coord, { p: { programme_id: prog.id, student_id: stu(i), idempotency_key: key() } });
  sess = (await h("ext_session_create_v1", X.coord, { p: { programme_id: prog.id, title: "Synthetic session", session_date: TODAY, starts_at: "15:30", ends_at: "17:00", venue_label: "Room 1" } })).id;
  await h("ext_staff_assign_v1", X.coord, { p: { programme_id: prog.id, session_id: sess, staff_user_id: X.inst, role: "instructor" } });
  for (let i = 1; i <= 5; i++) await checkin(i);
}, 600_000);

describe("M35 check-out consults M4", () => {
  it("baseline: a verified guardian with pickup rights collects the child", async () => {
    const r = await checkout(1, { guardian_id: G.g1 });
    expect(r.denied).toBeUndefined(); expect(r.attendance.status).toMatch(/checked_out/);
  });
  it("a custody order with a no-pickup restriction stops that guardian, directly and through a pickup authorisation, and is audited", async () => {
    await custody(2, G.g2);
    const direct = await checkout(2, { guardian_id: G.g2 });
    expect(direct.denied).toBe("m4_restricted_by_order");
    const auth = await h("ext_pickup_auth_save_v1", X.coord, { p: { student_id: stu(2), campus_id: C.main, guardian_id: G.g2, person_name: "Synthetic Guardian 2", relationship: "mother", auth_type: "guardian_default" } });
    const viaAuth = await checkout(2, { authorisation_id: auth.id });
    expect(viaAuth.denied).toBe("m4_restricted_by_order");
    expect((await q(`select 1 from public.ext_audit where action = 'security.m4_restricted_by_order'`)).length).toBeGreaterThan(0);
    expect((await q<{ c: string }>(`select checked_out_at c from public.ext_attendance where student_id = '${stu(2)}'`))[0]!.c).toBeNull();
  });
  it("lifting the restriction restores the right at once", async () => {
    await custody(3, G.g3);
    expect((await checkout(3, { guardian_id: G.g3 })).denied).toBe("m4_restricted_by_order");
    await db.exec(`update public.fam_custody_restrictions set status = 'lifted' where student_id = '${stu(3)}'`);
    expect((await checkout(3, { guardian_id: G.g3 })).denied).toBeUndefined();
  });
  it("a disputed or suspended link stops the guardian", async () => {
    await db.exec(`update public.student_guardians set verification_status = 'disputed' where student_id = '${stu(4)}'`);
    expect((await checkout(4, { guardian_id: G.g4 })).denied).toBe("m4_link_disputed");
    await db.exec(`update public.student_guardians set verification_status = 'verified', access_state = 'suspended' where student_id = '${stu(4)}'`);
    expect((await checkout(4, { guardian_id: G.g4 })).denied).toBe("m4_link_suspended");
  });
  it("a protective hold on the child stops every release, delegates included, until it is resolved", async () => {
    await db.exec(`insert into public.fam_cases (tenant_id, code, kind, student_id, severity, summary, protective_hold, opened_by) values ('${A}', 'CASE-H${++n}', 'custody_dispute', '${stu(5)}', 'high', 'Synthetic protective hold for tests', true, '${X.coord}')`);
    const auth = await h("ext_pickup_auth_save_v1", X.coord, { p: { student_id: stu(5), campus_id: C.main, person_name: "Synthetic Relative", relationship: "uncle", auth_type: "guardian_delegate" } });
    expect((await checkout(5, { authorisation_id: auth.id })).denied).toBe("m4_protective_hold");
    expect((await checkout(5, { guardian_id: G.g5 })).denied).toBe("m4_protective_hold");
    await db.exec(`update public.fam_cases set status = 'resolved', resolved_by = '${U.pA}', outcome = 'no_change', resolved_at = now() where student_id = '${stu(5)}'`);
    expect((await checkout(5, { authorisation_id: auth.id })).denied).toBeUndefined();
  });
});
