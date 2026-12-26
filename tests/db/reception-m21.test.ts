import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

/**
 * Module 21 on one database with Modules 3, 18, 25, 27 and 28. Synthetic data only. The seven journeys the module must support, plus the
 * direct-call attempts (wrong role, wrong campus, wrong school) that the screens never make.
 */
type Any = ReturnType<typeof JSON.parse>;
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const GUARD_MAIN = id("b", 91), RECEP_ALL = id("b", 92), HOST = id("b", 93), HOST_N = id("b", 94), PG1 = id("b", 95), PG2 = id("b", 96), PB = id("b", 97), GUARD_N = id("b", 98);
const SH = { HOST: id("f", 91), HOST_N: id("f", 92), NOUSER: id("f", 93) };
const G1 = id("f", 81), G2 = id("f", 82), G3 = id("f", 83), G4 = id("f", 84);
const A = T.A;
const plusMin = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
/**
 * The rules compare visit dates with "today" in India, so the suite runs on a fixed clock: booking "in ten minutes"
 * just before midnight would otherwise land tomorrow. PGlite reads Date.now, so database and test agree. The clock
 * starts at the given moment and keeps ticking, because "latest first" lists need distinct timestamps.
 */
const CLOCK = "2026-12-15T11:00:00+05:30";
const realNow = Date.now.bind(Date);
const setClock = (at: string) => { const offset = Date.parse(at) - realNow(); vi.spyOn(Date, "now").mockImplementation(() => realNow() + offset); };

let db: PGlite, rpc: Rpc;
const t = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String(e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<R>(sql, p)).rows;
const create = (actor: string, p: Record<string, unknown>) => t("reception_visit_create_v1", actor, { p });
let n = 0;
const phone = () => `+9198111${String(10000 + ++n)}`;
const walkIn = (over: Record<string, unknown> = {}) => ({ visit_kind: "walk_in", visitor_name: "Synthetic Visitor", phone: phone(), purpose: "Meet the accountant", ...over });

afterAll(() => { vi.restoreAllMocks(); });

beforeAll(async () => {
  setClock(CLOCK);
  db = await createDb(); rpc = pgliteRpc(db);
  await seedMulticampus(db);
  await db.exec(`
    insert into auth.users (id) values ('${GUARD_MAIN}'), ('${RECEP_ALL}'), ('${HOST}'), ('${HOST_N}'), ('${PG1}'), ('${PG2}'), ('${PB}'), ('${GUARD_N}');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
      ('${id("d", 91)}', '${A}', '${GUARD_MAIN}', 'admin_staff', 'active'), ('${id("d", 92)}', '${A}', '${RECEP_ALL}', 'admin_staff', 'active'),
      ('${id("d", 93)}', '${A}', '${HOST}', 'teacher', 'active'), ('${id("d", 94)}', '${A}', '${HOST_N}', 'teacher', 'active'),
      ('${id("d", 95)}', '${A}', '${PG1}', 'parent', 'active'), ('${id("d", 96)}', '${A}', '${PG2}', 'parent', 'active'), ('${id("d", 97)}', '${T.B}', '${PB}', 'principal', 'active'),
      ('${id("d", 98)}', '${A}', '${GUARD_N}', 'admin_staff', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values
      ('${A}', '${id("d", 91)}', 'campus', '${C.main}'), ('${A}', '${id("d", 93)}', 'campus', '${C.main}'), ('${A}', '${id("d", 94)}', 'campus', '${C.north}'), ('${A}', '${id("d", 98)}', 'campus', '${C.north}');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) values ('${A}', '${id("d", 92)}', 'campus', null, '*');
    insert into public.staff_profiles (id, tenant_id, user_id, employee_code, full_name, phone, department) values
      ('${SH.HOST}', '${A}', '${HOST}', 'R-1', 'Synthetic Host Teacher', '+919800000071', 'Maths'), ('${SH.HOST_N}', '${A}', '${HOST_N}', 'R-2', 'Synthetic North Teacher', '+919800000072', 'Science'),
      ('${SH.NOUSER}', '${A}', null, 'R-3', 'Synthetic Staff No Login', null, 'Admin');
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values
      ('${G1}', '${A}', '${PG1}', 'Synthetic Father One', '+919800000081'), ('${G2}', '${A}', '${PG2}', 'Synthetic Mother One', '+919800000082'),
      ('${G3}', '${A}', null, 'Synthetic Stranger', '+919800000083'), ('${G4}', '${A}', null, 'Synthetic North Parent', '+919800000084');
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary, can_pickup) values
      ('${A}', '${stu(1)}', '${G1}', 'father', true, true), ('${A}', '${stu(1)}', '${G2}', 'mother', false, false), ('${A}', '${stu(13)}', '${G4}', 'father', true, true);
  `);
}, 300_000);

describe("journey 1: pre-registered visitor, check-in, host notification, check-out", () => {
  let visit: Any;
  it("a receptionist books an appointment with a host, who is told", async () => {
    const r = await create(GUARD_MAIN, { visit_kind: "appointment", visitor_name: "Synthetic Vendor Rep", phone: phone(), purpose: "Quote review", host_staff_id: SH.HOST, campus_id: C.main, expected_start: plusMin(10), expected_end: plusMin(40) });
    expect(r.blocked).toBe(false); visit = r.visit;
    expect(visit.status).toBe("expected"); expect(visit.campus_id).toBe(C.main); expect(visit.pass_no).toMatch(/^VIS\/\d{4}-\d{2}-\d{2}\/\d{3}$/); expect(visit.pass_code).toMatch(/^[0-9A-F]{8}$/);
    const note = await q(`select title, body from public.in_app_notifications where user_id = '${HOST}' order by created_at desc`);
    expect(note[0]!.title).toBe("Visitor scheduled");
  });
  it("the same host cannot be booked twice for overlapping times", async () => {
    expect(await code(create(GUARD_MAIN, { visit_kind: "appointment", visitor_name: "Synthetic Two", phone: phone(), purpose: "x1", host_staff_id: SH.HOST, campus_id: C.main, expected_start: plusMin(20), expected_end: plusMin(50) }))).toBe("P0409");
  });
  it("can be moved, and a clash on the new time is refused", async () => {
    const other = await create(GUARD_MAIN, { visit_kind: "appointment", visitor_name: "Synthetic Later", phone: phone(), purpose: "later", host_staff_id: SH.HOST, campus_id: C.main, expected_start: plusMin(120), expected_end: plusMin(150) });
    expect(await code(t("reception_visit_reschedule_v1", GUARD_MAIN, { p_id: other.visit.id, p_start: plusMin(15), p_end: plusMin(35) }))).toBe("P0409");
    const moved = await t("reception_visit_reschedule_v1", GUARD_MAIN, { p_id: other.visit.id, p_start: plusMin(180), p_end: plusMin(210) });
    expect(moved.visit.status).toBe("expected");
  });
  it("checking in needs an ID, then the host is told the visitor has arrived", async () => {
    expect(await code(t("reception_visit_checkin_v1", GUARD_MAIN, { p_id: visit.id, p: {} }))).toBe("22023");
    const r = await t("reception_visit_checkin_v1", GUARD_MAIN, { p_id: visit.id, p: { id_proof_type: "driving_license", id_proof_last4: "4321", badge_no: "B-17" } });
    expect(r.visit.status).toBe("checked_in"); expect(r.visit.badge_no).toBe("B-17");
    expect((await q(`select title from public.in_app_notifications where user_id = '${HOST}' order by created_at desc`))[0]!.title).toBe("Your visitor has arrived");
  });
  it("a second check-in is refused, and the visitor is on the dashboard", async () => {
    expect(await code(t("reception_visit_checkin_v1", GUARD_MAIN, { p_id: visit.id, p: { id_proof_type: "pan" } }))).toBe("P0409");
    const d = await t("reception_dashboard_v1", GUARD_MAIN);
    expect(d.counts.on_campus).toBeGreaterThanOrEqual(1); expect(d.on_campus.map((x: Any) => x.id)).toContain(visit.id);
  });
  it("check-out closes the visit once", async () => {
    const out = await t("reception_visit_checkout_v1", GUARD_MAIN, { p_id: visit.id });
    expect(out.visit.status).toBe("checked_out"); expect(out.visit.checked_out_at).toBeTruthy();
    expect(await code(t("reception_visit_checkout_v1", GUARD_MAIN, { p_id: visit.id }))).toBe("P0409");
  });
  it("history shows the whole trail and masks the phone in lists", async () => {
    const got = await t("reception_visit_get_v1", GUARD_MAIN, { p_id: visit.id });
    expect(got.timeline.map((x: Any) => x.action)).toEqual(["reception.visit.created", "reception.visit.checked_in", "reception.visit.checked_out"]);
    const list = await t("reception_visit_list_v1", GUARD_MAIN, { p_filters: { q: "vendor rep" } });
    expect(list.total).toBe(1); expect(list.rows[0].phone).toMatch(/^\*{6}\d{4}$/);
  });
  it("an appointment just past midnight is for tomorrow until the day turns", async () => {
    const resume = Date.now() + 1000;
    setClock("2026-12-15T23:55:00+05:30");
    const late = await create(GUARD_MAIN, { visit_kind: "appointment", visitor_name: "Synthetic Night Visitor", phone: phone(), purpose: "late", host_staff_id: SH.NOUSER, campus_id: C.main, expected_start: plusMin(10) });
    const checkIn = () => t("reception_visit_checkin_v1", GUARD_MAIN, { p_id: late.visit.id, p: { id_proof_type: "pan" } });
    expect(await code(checkIn())).toBe("22023");
    setClock("2026-12-16T00:01:00+05:30");
    expect((await checkIn()).visit.status).toBe("checked_in");
    await t("reception_visit_checkout_v1", GUARD_MAIN, { p_id: late.visit.id });
    setClock(new Date(resume).toISOString()); // never backwards past earlier rows
  });
  it("a visit for a different day cannot be checked in today", async () => {
    const far = await create(GUARD_MAIN, { visit_kind: "appointment", visitor_name: "Synthetic Next Week", phone: phone(), purpose: "later", host_staff_id: SH.NOUSER, campus_id: C.main, expected_start: plusMin(60 * 24 * 3) });
    expect(await code(t("reception_visit_checkin_v1", GUARD_MAIN, { p_id: far.visit.id, p: { id_proof_type: "pan" } }))).toBe("22023");
    const gone = await t("reception_visit_cancel_v1", GUARD_MAIN, { p_id: far.visit.id, p_reason: "Visitor cancelled" });
    expect(gone.visit.status).toBe("cancelled");
  });
});

describe("journey 2: walk-in, approval, visitor pass", () => {
  let visit: Any;
  it("a walk-in waits for the host, who is told, and cannot be checked in first", async () => {
    visit = (await create(GUARD_MAIN, walkIn({ host_staff_id: SH.HOST, campus_id: C.main, visitor_type: "guest" }))).visit;
    expect(visit.status).toBe("pending_host_approval");
    expect((await q(`select title from public.in_app_notifications where user_id = '${HOST}' order by created_at desc`))[0]!.title).toBe("A visitor is waiting for you");
    expect(await code(t("reception_visit_checkin_v1", GUARD_MAIN, { p_id: visit.id, p: { id_proof_type: "pan" } }))).toBe("P0409");
    expect(await code(t("reception_pass_v1", GUARD_MAIN, { p_id: visit.id }))).toBe("P0409");
  });
  it("the host sees it in their own list; another teacher cannot see or decide it", async () => {
    const mine = await t("reception_my_visitors_v1", HOST);
    expect(mine.rows.map((x: Any) => x.id)).toContain(visit.id);
    expect((await t("reception_my_visitors_v1", HOST_N)).rows).toEqual([]);
    expect(await code(t("reception_visit_decide_v1", HOST_N, { p_id: visit.id, p_decision: "approve" }))).toBe("P0404");
  });
  it("the host approves; the visitor is checked in and a pass is issued that the gate can verify", async () => {
    const r = await t("reception_visit_decide_v1", HOST, { p_id: visit.id, p_decision: "approve", p_badge_no: "B-3" });
    expect(r.visit.status).toBe("checked_in");
    const pass = await t("reception_pass_v1", GUARD_MAIN, { p_id: visit.id });
    expect(pass.qr_payload).toBe(`DRQ-VISIT:${visit.pass_code}:${visit.pass_no}`); expect(pass.pass.host_name).toBe("Synthetic Host Teacher"); expect(pass.pass.student).toBeUndefined();
    const ok = await t("reception_pass_verify_v1", GUARD_MAIN, { p_code: visit.pass_code.toLowerCase() });
    expect(ok.valid).toBe(true);
    expect((await t("reception_pass_verify_v1", GUARD_MAIN, { p_code: "ZZZZZZZZ" })).valid).toBe(false);
  });
  it("deciding twice is refused, and a refusal needs a reason", async () => {
    expect(await code(t("reception_visit_decide_v1", HOST, { p_id: visit.id, p_decision: "deny", p_note: "too late" }))).toBe("P0409");
    const w2 = (await create(GUARD_MAIN, walkIn({ host_staff_id: SH.HOST, campus_id: C.main }))).visit;
    expect(await code(t("reception_visit_decide_v1", HOST, { p_id: w2.id, p_decision: "deny" }))).toBe("22023");
    const d = await t("reception_visit_decide_v1", HOST, { p_id: w2.id, p_decision: "deny", p_note: "Not expected today" });
    expect(d.visit.status).toBe("denied"); expect(d.visit.denial_reason).toBe("Not expected today");
  });
  it("two desks registering the same walk-in at once: one wins", async () => {
    const p = walkIn({ campus_id: C.main, phone: "+919811199999", host_staff_id: SH.NOUSER });
    const res = await Promise.allSettled([create(GUARD_MAIN, p), create(RECEP_ALL, p)]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const bad = res.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((bad.reason as RpcError).code).toBe("P0409");
  });
});

describe("journey 3: guardian visit tied to a verified child", () => {
  it("the guardian's name and phone come from the family record, not from the desk", async () => {
    const r = await create(GUARD_MAIN, { visit_kind: "guardian", student_id: stu(1), guardian_id: G1, visitor_name: "Someone Else", phone: "+910000000000", purpose: "Parent-teacher chat" });
    expect(r.visit.visitor_name).toBe("Synthetic Father One"); expect(r.visit.status).toBe("expected"); expect(r.visit.campus_id).toBe(C.main); expect(r.visit.student_linked).toBe(true);
    const full = await t("reception_visit_get_v1", GUARD_MAIN, { p_id: r.visit.id });
    expect(full.visit.student.name).toBe("Synthetic 1");
    expect(full.visit.phone).toBe("+919800000081");
    const ci = await t("reception_visit_checkin_v1", GUARD_MAIN, { p_id: r.visit.id, p: { id_proof_type: "school_id" } });
    expect(ci.visit.status).toBe("checked_in");
  });
  it("a guardian who is not linked to the child is refused", async () => {
    expect(await code(create(GUARD_MAIN, { visit_kind: "guardian", student_id: stu(1), guardian_id: G3, visitor_name: "x", phone: phone(), purpose: "Visit" }))).toBe("42501");
    expect(await code(create(GUARD_MAIN, { visit_kind: "guardian", student_id: stu(1), guardian_id: G4, visitor_name: "x", phone: phone(), purpose: "Visit" }))).toBe("42501");
  });
  it("a receptionist at another campus cannot see the child, and the child's campus cannot be overridden", async () => {
    expect(await code(create(GUARD_N, { visit_kind: "guardian", student_id: stu(1), guardian_id: G1, visitor_name: "x", phone: phone(), purpose: "Visit" }))).toBe("P0404");
    expect(await code(create(RECEP_ALL, { visit_kind: "guardian", student_id: stu(13), guardian_id: G4, campus_id: C.main, visitor_name: "x", phone: phone(), purpose: "Visit" }))).toBe("22023");
    const ok = await create(RECEP_ALL, { visit_kind: "guardian", student_id: stu(13), guardian_id: G4, visitor_name: "x", phone: phone(), purpose: "Visit" });
    expect(ok.visit.campus_id).toBe(C.north);
  });
  it("only a guardian visit may link a child", async () => {
    expect(await code(create(GUARD_MAIN, walkIn({ campus_id: C.main, student_id: stu(1), guardian_id: G1 })))).toBe("22023");
  });
});

describe("journey 4: student pickup, authorised person, handover record", () => {
  let pass: Any;
  it("the desk is shown who may collect the child, decided by the server", async () => {
    const c = await t("reception_pickup_candidates_v1", GUARD_MAIN, { p_student_id: stu(1) });
    const by = Object.fromEntries(c.guardians.map((g: Any) => [g.name, g]));
    expect(by["Synthetic Father One"].authorized).toBe(true); expect(by["Synthetic Father One"].phone).toBe("+919800000081");
    expect(by["Synthetic Mother One"].authorized).toBe(false); expect(by["Synthetic Mother One"].phone).toBeNull();
    expect(c.guardians).toHaveLength(2);
  });
  it("a guardian who may not collect, or who is not linked, is refused and the attempt is recorded", async () => {
    for (const g of [G2, G3, G4]) {
      const r = await t("reception_pickup_request_v1", GUARD_MAIN, { p: { student_id: stu(1), guardian_id: g, reason: "Doctor appointment", verification_method: "guardian_in_person" } });
      expect(r.authorized).toBe(false); expect(JSON.stringify(r)).not.toMatch(/restrict|custody|link/i);
    }
    const audit = await q(`select metadata->>'reason' as reason from public.dpdp_audit_logs where action = 'reception.pickup.refused' order by created_at`);
    expect(audit.map((a) => a.reason)).toEqual(["pickup_not_allowed", "no_link", "no_link"]);
    expect(await q(`select 1 from public.student_gate_passes where tenant_id = '${A}'`)).toHaveLength(0);
  });
  it("a free-typed person cannot be used at all", async () => {
    expect(await code(t("reception_pickup_request_v1", GUARD_MAIN, { p: { student_id: stu(1), reason: "x1", verification_method: "otp_verified" } }))).toBe("22023");
    expect(await code(t("reception_pickup_request_v1", GUARD_MAIN, { p: { student_id: stu(1), guardian_id: G1, authorization_id: G2, reason: "x1" } }))).toBe("22023");
    await expect(db.query(`insert into public.student_gate_passes (tenant_id, pass_no, student_id, pickup_person_name, pickup_person_phone, relationship, reason, verification_method, status, created_by)
      values ('${A}', 'SGP/x/1', '${stu(1)}', 'Anyone', '+910000000000', 'friend', 'x1', 'otp_verified', 'pending_approval', '${GUARD_MAIN}')`)).rejects.toThrow(/verified person/);
  });
  it("a request for a child at another campus is refused", async () => {
    expect(await code(t("reception_pickup_request_v1", GUARD_N, { p: { student_id: stu(1), guardian_id: G1, reason: "x1" } }))).toBe("P0404");
  });
  it("the code goes to the guardian's app, never back to the desk", async () => {
    const r = await t("reception_pickup_request_v1", GUARD_MAIN, { p: { student_id: stu(1), guardian_id: G1, reason: "Family event", verification_method: "otp_verified" } });
    expect(r.authorized).toBe(true); expect(r.otp_sent).toBe(true); pass = r.pass;
    expect(JSON.stringify(r)).not.toMatch(/\b\d{6}\b/);
    expect(pass.person_name).toBe("Synthetic Father One"); expect(pass.verified_basis).toBe("guardian_verified"); // M4 is installed on the integration line, so M21 records M4-verified access (the pre-M4 fallback is "guardian_link") expect(pass.campus_id).toBe(C.main);
    const note = await q<{ body: string }>(`select body from public.in_app_notifications where user_id = '${PG1}' order by created_at desc`);
    expect(note[0]!.body).toMatch(/pickup code is \d{6}/);
  });
  it("a second open pickup for the same child is refused; releasing needs approval first", async () => {
    expect(await code(t("reception_pickup_request_v1", GUARD_MAIN, { p: { student_id: stu(1), guardian_id: G1, reason: "again", verification_method: "otp_verified" } }))).toBe("P0409");
    expect(await code(t("reception_pickup_handover_v1", GUARD_MAIN, { p_id: pass.id, p_otp: "000000" }))).toBe("P0409");
  });
  it("the office approves; a wrong code does not release and counts attempts", async () => {
    const ap = await t("reception_pickup_decide_v1", GUARD_MAIN, { p_id: pass.id, p_decision: "approve" });
    expect(ap.approved).toBe(true);
    const wrong = await t("reception_pickup_handover_v1", GUARD_MAIN, { p_id: pass.id, p_otp: "000000" });
    expect(wrong).toMatchObject({ released: false, reason: "otp_mismatch" });
    expect((await q(`select otp_attempts from public.student_gate_passes where id = '${pass.id}'`))[0]!.otp_attempts).toBe(1);
    expect((await t("reception_pickup_handover_v1", GUARD_MAIN, { p_id: pass.id })).released).toBe(false);
  });
  it("direct writes cannot release a child without a handover record", async () => {
    await expect(db.query(`update public.student_gate_passes set status = 'exited', exited_at = now() where id = '${pass.id}'`)).rejects.toThrow(/handover/);
  });
  it("the right code releases the child once, with a handover record and a note to the guardian", async () => {
    const code6 = ((await q<{ body: string }>(`select body from public.in_app_notifications where user_id = '${PG1}' and title = 'Pickup code'`))[0]!.body.match(/\d{6}/) as RegExpMatchArray)[0];
    const done = await t("reception_pickup_handover_v1", GUARD_MAIN, { p_id: pass.id, p_otp: code6 });
    expect(done.released).toBe(true); expect(done.pass.status).toBe("exited"); expect(done.pass.handover.person_name).toBe("Synthetic Father One");
    expect(await q(`select * from public.reception_pickup_handovers where pass_id = '${pass.id}'`)).toHaveLength(1);
    expect(await code(t("reception_pickup_handover_v1", GUARD_MAIN, { p_id: pass.id, p_otp: code6 }))).toBe("P0409");
    expect((await q(`select title from public.in_app_notifications where user_id = '${PG1}' order by created_at desc`))[0]!.title).toBe("Your child has left school");
  });
  it("other methods need a principal, and a photo ID check", async () => {
    const r = await t("reception_pickup_request_v1", GUARD_MAIN, { p: { student_id: stu(2), guardian_id: null, authorization_id: null, reason: "x1" } }).catch((e: RpcError) => e.code);
    expect(r).toBe("22023");
    await db.exec(`insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, can_pickup) values ('${A}', '${stu(2)}', '${G1}', 'father', true)`);
    const req = await t("reception_pickup_request_v1", GUARD_MAIN, { p: { student_id: stu(2), guardian_id: G1, reason: "Phone call from home", verification_method: "guardian_in_person" } });
    expect(await code(t("reception_pickup_decide_v1", GUARD_MAIN, { p_id: req.pass.id, p_decision: "approve" }))).toBe("42501");
    await t("reception_pickup_decide_v1", C_PRINCIPAL(), { p_id: req.pass.id, p_decision: "approve" });
    expect(await code(t("reception_pickup_handover_v1", GUARD_MAIN, { p_id: req.pass.id }))).toBe("22023");
    const done = await t("reception_pickup_handover_v1", GUARD_MAIN, { p_id: req.pass.id, p_id_checked: true });
    expect(done.released).toBe(true); expect(done.pass.handover.id_checked).toBe(true);
  });
  it("a guardian whose pickup right is withdrawn after approval is not released", async () => {
    await db.exec(`insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, can_pickup) values ('${A}', '${stu(3)}', '${G1}', 'father', true)`);
    const req = await t("reception_pickup_request_v1", GUARD_MAIN, { p: { student_id: stu(3), guardian_id: G1, reason: "Dentist", verification_method: "guardian_in_person" } });
    await t("reception_pickup_decide_v1", C_PRINCIPAL(), { p_id: req.pass.id, p_decision: "approve" });
    await db.exec(`update public.student_guardians set can_pickup = false where student_id = '${stu(3)}' and guardian_id = '${G1}'`);
    const r = await t("reception_pickup_handover_v1", GUARD_MAIN, { p_id: req.pass.id, p_id_checked: true });
    expect(r).toMatchObject({ released: false, reason: "authorization_changed" });
    expect((await q(`select status from public.student_gate_passes where id = '${req.pass.id}'`))[0]!.status).toBe("denied");
  });
});

function C_PRINCIPAL() { return U.pA; }

describe("journey 5: contractor and delivery, campus-specific access", () => {
  let contractor: Any;
  it("a contractor is booked for the north campus for three days; the main-campus gate cannot touch it", async () => {
    const start = plusMin(5);
    const r = await create(GUARD_N, { visit_kind: "contractor", visitor_name: "Synthetic Electrician", phone: phone(), purpose: "Rewire lab", company_name: "Synthetic Works", access_zone: "Science lab", campus_id: C.north,
      expected_start: start, valid_until: new Date(Date.now() + 330 * 60_000 + 2 * 86_400_000).toISOString().slice(0, 10) });
    contractor = r.visit; expect(contractor.visitor_type).toBe("contractor"); expect(contractor.status).toBe("expected"); expect(contractor.valid_until).toBeTruthy();
    expect(await code(t("reception_visit_checkin_v1", GUARD_MAIN, { p_id: contractor.id, p: { id_proof_type: "pan" } }))).toBe("P0404");
    expect(await code(t("reception_visit_get_v1", GUARD_MAIN, { p_id: contractor.id }))).toBe("P0404");
    expect((await t("reception_visit_list_v1", GUARD_MAIN, { p_filters: { q: "Electrician" } })).total).toBe(0);
    expect(await code(create(GUARD_MAIN, { visit_kind: "contractor", visitor_name: "Synthetic Painter", phone: phone(), purpose: "Paint", campus_id: C.north, expected_start: start }))).toBe("42501");
  });
  it("the north gate checks them in, and a document from the vault is attached by reference", async () => {
    const ci = await t("reception_visit_checkin_v1", GUARD_N, { p_id: contractor.id, p: { id_proof_type: "driving_license", vehicle_no: "KA01AB1234" } });
    expect(ci.visit.status).toBe("checked_in");
    await db.exec(`insert into public.documents (id, tenant_id, title, category, created_by) values ('${id("f", 71)}', '${A}', 'Synthetic work permit', 'procurement', '${GUARD_N}')`).catch(() => undefined);
    const has = (await q(`select 1 from public.documents where id = '${id("f", 71)}'`)).length;
    if (has) {
      const l = await t("reception_doc_link_v1", GUARD_N, { p_visit_id: contractor.id, p_document_id: id("f", 71), p_doc_kind: "work_permit", p_label: "Work permit" });
      expect(l.document_ref).toBe(`m25:doc:${id("f", 71)}`);
      expect(await code(t("reception_doc_link_v1", GUARD_N, { p_visit_id: contractor.id, p_document_id: id("f", 71), p_doc_kind: "work_permit", p_label: "Again" }))).toBe("P0409");
      expect((await t("reception_visit_get_v1", GUARD_N, { p_id: contractor.id })).documents).toHaveLength(1);
    }
    expect(await code(t("reception_doc_link_v1", GUARD_N, { p_visit_id: contractor.id, p_document_id: id("f", 72), p_doc_kind: "work_permit", p_label: "Missing" }))).toBe("P0404");
  });
  it("a delivery goes straight through to check-in, with no approval step", async () => {
    const d = (await create(GUARD_MAIN, { visit_kind: "delivery", visitor_name: "Synthetic Courier", phone: phone(), purpose: "Parcel", company_name: "Synthetic Couriers", item_description: "2 cartons", campus_id: C.main })).visit;
    expect(d.status).toBe("expected");
    expect((await t("reception_visit_checkin_v1", GUARD_MAIN, { p_id: d.id, p: { id_proof_type: "other" } })).visit.status).toBe("checked_in");
  });
  it("a closed campus takes no new visitors", async () => {
    expect(await code(create(RECEP_ALL, walkIn({ campus_id: C.south })))).toBe("P0409");
    expect(await code(create(RECEP_ALL, walkIn({})))).toBe("22023");
  });
});

describe("journey 6: emergency visitor report", () => {
  it("lists exactly who is on campus now, for the campus asked for, and records the report", async () => {
    const main = await t("reception_emergency_v1", GUARD_MAIN, { p_campus_id: C.main });
    const names = main.visitors.map((v: Any) => v.visitor_name);
    expect(names).toContain("Synthetic Courier"); expect(names).toContain("Synthetic Father One"); expect(names).not.toContain("Synthetic Electrician");
    expect(main.visitors.every((v: Any) => v.campus_id === C.main)).toBe(true);
    expect(main.totals.on_campus).toBe(main.visitors.length);
    const north = await t("reception_emergency_v1", GUARD_N, { p_campus_id: C.north });
    expect(north.visitors.map((v: Any) => v.visitor_name)).toContain("Synthetic Electrician");
    expect(north.visitors.find((v: Any) => v.visitor_name === "Synthetic Electrician").phone).toMatch(/^\+91/);
    expect(await q(`select 1 from public.dpdp_audit_logs where action = 'reception.emergency.report'`)).toHaveLength(2);
  });
  it("the whole school sees every campus, a scoped gate only theirs", async () => {
    const all = await t("reception_emergency_v1", RECEP_ALL);
    expect(new Set(all.visitors.map((v: Any) => v.campus_id))).toEqual(new Set([C.main, C.north]));
    const scoped = await t("reception_emergency_v1", GUARD_MAIN);
    expect(scoped.visitors.every((v: Any) => v.campus_id === C.main)).toBe(true);
    expect(await code(t("reception_emergency_v1", GUARD_MAIN, { p_campus_id: C.north }))).toBe("P0404");
  });
  it("visitors are marked accounted or missing, and checking out clears the mark", async () => {
    const e = await t("reception_emergency_v1", GUARD_MAIN, { p_campus_id: C.main });
    const [a, b] = e.visitors;
    await t("reception_emergency_mark_v1", GUARD_MAIN, { p_id: a.id, p_state: "accounted" });
    await t("reception_emergency_mark_v1", GUARD_MAIN, { p_id: b.id, p_state: "missing" });
    const after = await t("reception_emergency_v1", GUARD_MAIN, { p_campus_id: C.main });
    expect(after.totals).toMatchObject({ accounted: 1, missing: 1 });
    await t("reception_visit_checkout_v1", GUARD_MAIN, { p_id: b.id });
    expect((await t("reception_emergency_v1", GUARD_MAIN, { p_campus_id: C.main })).totals.missing).toBe(0);
    expect(await code(t("reception_emergency_mark_v1", GUARD_MAIN, { p_id: b.id, p_state: "accounted" }))).toBe("P0409");
  });
});

describe("restricted and blocked visitors", () => {
  let blockId: string;
  it("only a principal can list or add restrictions; the desk cannot", async () => {
    expect(await code(t("reception_block_list_v1", GUARD_MAIN))).toBe("42501");
    expect(await code(t("reception_block_save_v1", GUARD_MAIN, { p: { person_name: "Synthetic Banned", phone: "+919811100001", level: "blocked", reason: "Threatened staff" } }))).toBe("42501");
    expect(await code(t("reception_block_save_v1", C_PRINCIPAL(), { p: { person_name: "Synthetic Banned", level: "blocked", reason: "Threatened staff" } }))).toBe("22023");
    const r = await t("reception_block_save_v1", C_PRINCIPAL(), { p: { person_name: "Synthetic Banned", phone: "+919811100001", level: "blocked", reason: "Threatened staff" } });
    blockId = r.id;
    expect(await code(t("reception_block_save_v1", C_PRINCIPAL(), { p: { person_name: "Synthetic Banned", phone: "09811100001", level: "blocked", reason: "Again" } }))).toBe("P0409");
    await t("reception_block_save_v1", C_PRINCIPAL(), { p: { person_name: "Synthetic Careful", phone: "+919811100002", level: "restricted", reason: "Dispute with a parent" } });
    await t("reception_block_save_v1", C_PRINCIPAL(), { p: { person_name: "Synthetic Watched", phone: "+919811100003", level: "watch", reason: "Seen near the fence" } });
  });
  it("a scoped principal cannot add a school-wide or another campus's restriction", async () => {
    const cp = U.cpMain;
    expect(await code(t("reception_block_save_v1", cp, { p: { person_name: "Synthetic Banned", phone: "+919811100009", level: "blocked", reason: "Reason" } }))).toBe("42501");
    expect(await code(t("reception_block_save_v1", cp, { p: { person_name: "Synthetic Banned", phone: "+919811100009", level: "blocked", reason: "Reason", campus_id: C.north } }))).toBe("P0404");
  });
  it("a blocked person is not registered, however the number is written, and the attempt is recorded without the reason", async () => {
    const r = await create(GUARD_MAIN, walkIn({ campus_id: C.main, phone: "098111 00001" }));
    expect(r).toEqual({ blocked: true });
    expect(await q(`select 1 from public.gate_visitors where phone_norm = '9811100001'`)).toHaveLength(0);
    const a = await q<{ metadata: Any }>(`select metadata from public.dpdp_audit_logs where action = 'reception.visit.blocked'`);
    expect(JSON.stringify(a)).not.toMatch(/Threatened|Banned/);
    await expect(db.query(`insert into public.gate_visitors (tenant_id, pass_no, visitor_name, phone, visitor_type, purpose, status, logged_by) values ('${A}', 'VIS/x/1', 'Anyone', '+919811100001', 'guest', 'Visit', 'checked_in', '${GUARD_MAIN}')`)).rejects.toThrow(/visitor_not_permitted/);
  });
  it("a restricted person waits for a principal; a host or the desk cannot let them in", async () => {
    const r = (await create(GUARD_MAIN, walkIn({ campus_id: C.main, phone: "+919811100002", host_staff_id: SH.HOST }))).visit;
    expect(r.status).toBe("pending_host_approval"); expect(r.requires_principal).toBe(true); expect(r.restricted).toBe(true);
    expect(await code(t("reception_visit_decide_v1", HOST, { p_id: r.id, p_decision: "approve" }))).toBe("42501");
    expect(await code(t("reception_visit_decide_v1", GUARD_MAIN, { p_id: r.id, p_decision: "approve" }))).toBe("42501");
    await expect(db.query(`update public.gate_visitors set status = 'checked_in', checked_in_at = now() where id = '${r.id}'`)).rejects.toThrow(/principal/);
    const ok = await t("reception_visit_decide_v1", C_PRINCIPAL(), { p_id: r.id, p_decision: "approve" });
    expect(ok.visit.status).toBe("checked_in");
  });
  it("a restriction added after a pre-registration is caught at check-in", async () => {
    const pre = (await create(GUARD_MAIN, { visit_kind: "delivery", visitor_name: "Synthetic Late Flag", phone: "+919811100004", purpose: "Parcel", campus_id: C.main })).visit;
    await t("reception_block_save_v1", C_PRINCIPAL(), { p: { person_name: "Synthetic Late Flag", phone: "+919811100004", level: "blocked", reason: "Added later" } });
    expect(await t("reception_visit_checkin_v1", GUARD_MAIN, { p_id: pre.id, p: { id_proof_type: "pan" } })).toEqual({ blocked: true });
    expect((await t("reception_visit_get_v1", GUARD_MAIN, { p_id: pre.id })).visit.status).toBe("denied");
  });
  it("a watched person is registered but flagged; the list shows the reason only to a principal; lifting works once", async () => {
    const w = (await create(GUARD_MAIN, walkIn({ campus_id: C.main, phone: "+919811100003", host_staff_id: SH.NOUSER }))).visit;
    expect(w.restricted).toBe(true); expect(w.requires_principal).toBe(false);
    const list = await t("reception_block_list_v1", C_PRINCIPAL());
    expect(list.find((b: Any) => b.id === blockId).reason).toBe("Threatened staff"); expect(list.find((b: Any) => b.id === blockId).phone).toBe("******0001");
    await t("reception_block_lift_v1", C_PRINCIPAL(), { p_id: blockId, p_note: "Resolved" });
    expect(await code(t("reception_block_lift_v1", C_PRINCIPAL(), { p_id: blockId }))).toBe("P0409");
    expect((await create(GUARD_MAIN, walkIn({ campus_id: C.main, phone: "+919811100001", host_staff_id: SH.NOUSER }))).blocked).toBe(false);
  });
});

describe("journey 7: wrong role, wrong campus, wrong school", () => {
  let visit: Any;
  beforeAll(async () => { visit = (await create(GUARD_MAIN, walkIn({ campus_id: C.main, host_staff_id: SH.NOUSER }))).visit; });
  const ROLE_FNS = ["reception_dashboard_v1", "reception_visit_list_v1", "reception_analytics_v1", "reception_emergency_v1", "reception_hosts_v1"];
  it("teachers, parents and strangers cannot use any desk function", async () => {
    for (const who of [HOST, PG1, PB, "a0000000-0000-4000-8000-0000000000ff"]) {
      for (const fn of ROLE_FNS) expect(await code(t(fn, who)), `${fn} as ${who}`).toBe("42501");
      expect(await code(t("reception_visit_create_v1", who, { p: walkIn({ campus_id: C.main }) }))).toBe("42501");
      expect(await code(t("reception_visit_checkout_v1", who, { p_id: visit.id }))).toBe("42501");
      expect(await code(t("reception_pickup_request_v1", who, { p: { student_id: stu(1), guardian_id: G1, reason: "x1" } }))).toBe("42501");
      expect(await code(t("reception_student_search_v1", who, { p_q: "Synth" }))).toBe("42501");
    }
  });
  it("the desk cannot manage restrictions or read the audit trail; a principal can", async () => {
    expect(await code(t("reception_audit_list_v1", GUARD_MAIN))).toBe("42501");
    const log = await t("reception_audit_list_v1", C_PRINCIPAL(), { p_filters: { action: "pickup" } });
    expect(log.total).toBeGreaterThan(3); expect(log.rows[0].action).toMatch(/^reception\.pickup/);
    const scoped = await t("reception_audit_list_v1", U.cpMain);
    expect(scoped.rows.every((r: Any) => r.campus_id === C.main)).toBe(true);
  });
  it("another school's principal sees nothing of this school", async () => {
    expect(await code(t("reception_visit_get_v1", PB, { p_id: visit.id }, T.B))).toBe("P0404");
    expect(await code(t("reception_visit_checkout_v1", PB, { p_id: visit.id }, T.B))).toBe("P0404");
    expect((await t("reception_visit_list_v1", PB, {}, T.B)).total).toBe(0);
    expect(await code(t("reception_visit_get_v1", PB, { p_id: visit.id }))).toBe("42501");     // their login has no role in school A
    expect(await code(t("reception_pickup_candidates_v1", PB, { p_student_id: stu(1) }, T.B))).toBe("P0404");
  });
  it("a visitor id from the other campus is not found, never forbidden", async () => {
    for (const fn of ["reception_visit_get_v1", "reception_visit_checkout_v1", "reception_pass_v1"]) expect(await code(t(fn, GUARD_N, { p_id: visit.id })), fn).toBe("P0404");
    expect(await code(t("reception_visit_cancel_v1", GUARD_N, { p_id: visit.id, p_reason: "no way" }))).toBe("P0404");
    expect(await code(t("reception_dashboard_v1", GUARD_N, { p_campus_id: C.main }))).toBe("P0404");
    expect(await code(t("reception_visit_list_v1", GUARD_N, { p_filters: { campus_id: C.main } }))).toBe("P0404");
  });
  it("student search is confined to the caller's campus and returns no family data", async () => {
    const mine = await t("reception_student_search_v1", GUARD_MAIN, { p_q: "Synthetic 1" });
    expect(mine.every((s: Any) => s.campus_id === C.main)).toBe(true); expect(Object.keys(mine[0]).sort()).toEqual(["admission_no", "campus_id", "class_label", "full_name", "id", "section"]);
    expect((await t("reception_student_search_v1", GUARD_N, { p_q: "Synthetic 1" })).map((s: Any) => s.full_name)).toEqual(["Synthetic 13", "Synthetic 14", "Synthetic 15", "Synthetic 16"].filter((x) => x.startsWith("Synthetic 1")));
  });
  it("dashboard, analytics and host search respect the scope", async () => {
    const d = await t("reception_dashboard_v1", GUARD_MAIN);
    for (const list of [d.on_campus, d.expected, d.pending]) expect(list.every((v: Any) => v.campus_id === C.main)).toBe(true);
    const an = await t("reception_analytics_v1", GUARD_MAIN);
    expect(an.totals.visits).toBeGreaterThan(5); expect(an.pickups.released).toBe(2); expect(an.refused_attempts).toBeGreaterThanOrEqual(4);
    const north = await t("reception_analytics_v1", GUARD_N);
    expect(north.totals.visits).toBe(2); expect(north.pickups.requested).toBe(0);
    const hosts = await t("reception_hosts_v1", GUARD_MAIN, { p_campus_id: C.main });
    expect(hosts.map((h: Any) => h.full_name)).toContain("Synthetic Host Teacher"); expect(hosts.map((h: Any) => h.full_name)).not.toContain("Synthetic North Teacher");
    expect(JSON.stringify(hosts)).not.toMatch(/phone|email/);
  });
  it("a host not working at the campus is refused", async () => {
    expect(await code(create(GUARD_MAIN, walkIn({ campus_id: C.main, host_staff_id: SH.HOST_N })))).toBe("22023");
  });
  it("bad input is a validation error, not a crash", async () => {
    expect(await code(create(GUARD_MAIN, walkIn({ campus_id: C.main, visit_kind: "teleport" })))).toBe("22023");
    expect(await code(create(GUARD_MAIN, walkIn({ campus_id: C.main, visitor_name: "" })))).toBe("22023");
    expect(await code(create(GUARD_MAIN, walkIn({ campus_id: C.main, phone: "12" })))).toBe("22023");
    expect(await code(create(GUARD_MAIN, walkIn({ campus_id: C.main, id_proof_last4: "123456" })))).toBe("22023");
    expect(await code(create(GUARD_MAIN, { visit_kind: "appointment", visitor_name: "Synthetic Nobody", phone: phone(), purpose: "x1", campus_id: C.main, expected_start: plusMin(10) }))).toBe("22023");
    expect(await code(create(GUARD_MAIN, walkIn({ campus_id: C.main, host_staff_id: id("f", 99) })))).toBe("P0404");
    expect(await code(t("reception_visit_decide_v1", GUARD_MAIN, { p_id: visit.id, p_decision: "maybe" }))).toBe("22023");
    expect(await code(t("reception_analytics_v1", GUARD_MAIN, { p_from: "2020-01-01", p_to: "2026-01-01" }))).toBe("22023");
  });
});
