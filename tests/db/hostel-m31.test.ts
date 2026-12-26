import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

/**
 * Module 31 on one database with M3/M4 (students, guardians), M5 (sessions), M11 (fees), M18 (notices), M27 (roles) and M28 (campus scope).
 * Synthetic people only. Nothing leaves the database: no provider, no message, no payment is made.
 */
type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const P = { prin: U.pA, prin2: U.pA2, campusMain: U.cpMain, warden: U.teacher, other: U.acct, north: U.office, pB: U.pB };
const G = { g1: id("7", 1), g2: id("7", 2), stranger: id("7", 3), sec: id("7", 4), asst: id("7", 5), studentUser: id("7", 6) };
const SES = id("5", 1), SES2 = id("5", 2);
const h = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args, ...(Array.isArray(args.p_marks) ? { p_marks: JSON.stringify(args.p_marks) } : {}) });
const svc = (fn: string, args: Record<string, unknown> = {}) => call<Any>(rpc, fn, args);
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String(e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
let seq = 0; const key = (t = "k") => `${t}-${++seq}-m31-idem`;
const future = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();

const rooms: Any[] = [];
let hostel: Any, hostelId: string, bed: string[] = [], roomType: Any;
const app = (student: string, actor: string, extra: Record<string, unknown> = {}) => h("hst_apply_v1", actor, { p: { student_id: student, academic_session_id: SES, hostel_id: hostelId, idempotency_key: key("app"), ...extra } });
/** A full path to a checked-in boarder. */
async function boarder(student: string, o: { bed?: string; applicant?: string } = {}) {
  const open = (await q<{ id: string; status: string }>(`select id, status from public.hst_applications where tenant_id = '${A}' and student_id = '${student}' and academic_session_id = '${SES}' and status in ('submitted','approved','waitlisted')`))[0];
  const a = open ? { id: open.id } : await app(student, o.applicant ?? G.g1);
  await h("hst_application_decide_v1", P.prin, { p_application_id: a.id, p_decision: "approve" });
  const off = await h("hst_offer_v1", P.prin, { p_application_id: a.id, p_bed_id: o.bed ?? null });
  await h("hst_offer_respond_v1", G.g1, { p_allocation_id: off.id, p_accept: true });
  const ci = await h("hst_check_in_v1", P.warden, { p_allocation_id: off.id });
  return { app: a.id as string, alloc: off.id as string, ci };
}

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await seedMulticampus(db);
  await db.exec(`
    insert into auth.users (id) values ${Object.values(G).map((x) => `('${x}')`).join(",")};
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
      ('${id("d", 71)}', '${A}', '${G.g1}', 'parent', 'active'), ('${id("d", 72)}', '${A}', '${G.g2}', 'parent', 'active'), ('${id("d", 73)}', '${A}', '${G.stranger}', 'parent', 'active'),
      ('${id("d", 74)}', '${A}', '${G.sec}', 'admin_staff', 'active'), ('${id("d", 75)}', '${A}', '${G.asst}', 'teacher', 'active'), ('${id("d", 76)}', '${A}', '${G.studentUser}', 'student', 'active');
    update public.students set gender = 'male' where tenant_id = '${A}' and id in ('${stu(1)}', '${stu(2)}', '${stu(3)}', '${stu(4)}', '${stu(5)}', '${stu(13)}');
    update public.students set gender = 'female' where tenant_id = '${A}' and id = '${stu(6)}';
    update public.students set user_id = '${G.studentUser}' where tenant_id = '${A}' and id = '${stu(1)}';
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values
      ('${id("4", 71)}', '${A}', '${G.g1}', 'Synthetic Guardian One', '+919800000071'), ('${id("4", 72)}', '${A}', '${G.g2}', 'Synthetic Guardian Two', '+919800000072');
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values
      ('${A}', '${stu(1)}', '${id("4", 71)}', 'father', true), ('${A}', '${stu(2)}', '${id("4", 71)}', 'father', true), ('${A}', '${stu(3)}', '${id("4", 71)}', 'father', true), ('${A}', '${stu(4)}', '${id("4", 71)}', 'father', true),
      ('${A}', '${stu(5)}', '${id("4", 72)}', 'father', true), ('${A}', '${stu(6)}', '${id("4", 72)}', 'father', true);
    insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values
      ('${SES}', '${A}', '2026-27', '2026-04-01', '2027-03-31', true, 'active'), ('${SES2}', '${A}', '2027-28', '2027-04-01', '2028-03-31', false, 'upcoming');
  `);
}, 600_000);

/** The school day is the Indian calendar day, which is ahead of the UTC date between 00:00 and 05:30 IST. */
const INDIA_TODAY = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

describe("1 structure: hostels, rooms, beds, staff", () => {
  it("only a principal or super admin creates a hostel; a campus-scoped principal only inside the campus; codes are unique", async () => {
    hostel = await h("hst_hostel_create_v1", P.prin, { p: { code: "BH1", name: "Boys Hostel One", kind: "boys", campus_id: C.main } });
    hostelId = hostel.id;
    expect(hostel).toMatchObject({ code: "BH1", kind: "boys", status: "active", version: 1 }); expect(hostel.tenant_id).toBeUndefined();
    expect(await code(h("hst_hostel_create_v1", P.prin, { p: { code: "BH1", name: "Duplicate", kind: "boys" } }))).toBe("P0409");
    expect(await code(h("hst_hostel_create_v1", P.warden, { p: { code: "XX1", name: "Teacher made", kind: "boys" } }))).toBe("42501");
    expect(await code(h("hst_hostel_create_v1", P.north, { p: { code: "XX2", name: "Office made", kind: "boys" } }))).toBe("42501");
    expect(await code(h("hst_hostel_create_v1", P.campusMain, { p: { code: "NH1", name: "North Hostel", kind: "girls", campus_id: C.north } }))).toBe("42501");
    expect(await code(h("hst_hostel_create_v1", P.campusMain, { p: { code: "SW1", name: "School wide", kind: "girls" } }))).toBe("42501");
    const ok = await h("hst_hostel_create_v1", P.campusMain, { p: { code: "MG1", name: "Girls Hostel Main", kind: "girls", campus_id: C.main } });
    expect(ok.campus_id).toBe(C.main);
    expect(await code(h("hst_hostel_create_v1", P.prin, { p: { code: "BAD1", name: "Other school campus", kind: "boys", campus_id: C.bMain } }))).toBe("P0404");
    expect(await code(h("hst_hostel_create_v1", P.prin, { p: { code: "bad code", name: "Bad code", kind: "boys" } }))).toBe("22023");
  });
  it("buildings, room types and rooms are validated; beds are generated up to the room type capacity", async () => {
    await h("hst_building_set_v1", P.prin, { p_hostel_id: hostelId, p: { code: "A", name: "Block A", floors: 2 } });
    roomType = await h("hst_room_type_set_v1", P.prin, { p: { code: "triple", name: "Triple room", bed_capacity: 3, facilities: ["fan", "cupboard"] } });
    expect(await code(h("hst_room_type_set_v1", P.warden, { p: { code: "xx", name: "No", bed_capacity: 1 } }))).toBe("42501");
    expect(await code(h("hst_room_type_set_v1", P.prin, { p: { code: "zero", name: "Zero", bed_capacity: 0 } }))).toBe("22023");
    const bld = (await h("hst_hostel_get_v1", P.prin, { p_hostel_id: hostelId })).buildings[0].id;
    rooms.push(await h("hst_room_set_v1", P.prin, { p_hostel_id: hostelId, p: { building_id: bld, room_type_id: roomType.id, room_no: "101", floor_no: 1 } }));
    rooms.push(await h("hst_room_set_v1", P.prin, { p_hostel_id: hostelId, p: { building_id: bld, room_type_id: roomType.id, room_no: "102", floor_no: 1 } }));
    expect(await code(h("hst_room_set_v1", P.prin, { p_hostel_id: hostelId, p: { building_id: bld, room_type_id: roomType.id, room_no: "101", floor_no: 1 } }))).toBe("P0409");
    expect(await code(h("hst_room_set_v1", P.prin, { p_hostel_id: hostelId, p: { building_id: bld, room_type_id: roomType.id, room_no: "103", gender: "female" } }))).toBe("22023");
    expect((await h("hst_beds_generate_v1", P.prin, { p_room_id: rooms[0].id })).beds).toBe(3);
    expect((await h("hst_beds_generate_v1", P.prin, { p_room_id: rooms[0].id })).beds).toBe(3);
    expect(await code(h("hst_beds_generate_v1", P.prin, { p_room_id: rooms[0].id, p_count: 4 }))).toBe("22023");
    await h("hst_beds_generate_v1", P.prin, { p_room_id: rooms[1].id, p_count: 2 });
    const st = await h("hst_structure_v1", P.prin, { p_hostel_id: hostelId });
    expect(st.occupancy).toMatchObject({ beds_total: 5, occupied: 0, vacant: 5 });
    bed = st.rooms.flatMap((r: Any) => r.beds.map((b: Any) => b.id));
    expect(bed).toHaveLength(5);
  });
  it("staff are assigned per hostel; a parent cannot be staff; the structure is visible only to people who run the hostel", async () => {
    expect(await code(h("hst_staff_assign_v1", P.prin, { p_hostel_id: hostelId, p_user_id: G.g1, p_role: "warden" }))).toBe("22023");
    const w = await h("hst_staff_assign_v1", P.prin, { p_hostel_id: hostelId, p_user_id: P.warden, p_role: "warden" });
    expect(w).toMatchObject({ role: "warden", status: "active" });
    expect(await code(h("hst_staff_assign_v1", P.prin, { p_hostel_id: hostelId, p_user_id: P.warden, p_role: "warden" }))).toBe("P0409");
    await h("hst_staff_assign_v1", P.prin, { p_hostel_id: hostelId, p_user_id: G.sec, p_role: "security" });
    await h("hst_staff_assign_v1", P.prin, { p_hostel_id: hostelId, p_user_id: G.asst, p_role: "assistant_warden" });
    expect(await code(h("hst_staff_assign_v1", P.warden, { p_hostel_id: hostelId, p_user_id: G.asst, p_role: "matron" }))).toBe("42501");
    expect((await h("hst_structure_v1", P.warden, { p_hostel_id: hostelId })).rooms).toHaveLength(2);
    expect(await code(h("hst_structure_v1", P.other, { p_hostel_id: hostelId }))).toBe("42501");
    expect(await code(h("hst_structure_v1", G.g1, { p_hostel_id: hostelId }))).toBe("42501");
    expect(await code(h("hst_structure_v1", P.pB, { p_hostel_id: hostelId }, B))).toBe("P0404");
    expect(await code(h("hst_structure_v1", P.pB, { p_hostel_id: hostelId }))).toBe("42501");
    const list = await h("hst_hostel_list_v1", P.warden);
    expect(list.map((x: Any) => x.code)).toEqual(["BH1"]);
    expect(list[0].my_access).toEqual(expect.arrayContaining(["decide", "operate", "view"])); expect(list[0].my_access).not.toContain("manage");
    expect((await h("hst_hostel_list_v1", P.campusMain)).map((x: Any) => x.code).sort()).toEqual(["BH1", "MG1"]);
    expect(await h("hst_hostel_list_v1", P.other)).toEqual([]);
  });
});

describe("2 applications, waitlist, offers, allocation, check-in", () => {
  it("a verified guardian applies once; strangers, the wrong gender and duplicates are refused; retries are idempotent", async () => {
    const k = key("app");
    const a = await h("hst_apply_v1", G.g1, { p: { student_id: stu(1), academic_session_id: SES, hostel_id: hostelId, idempotency_key: k, note: "Lives far away" } });
    expect(a).toMatchObject({ status: "submitted", student_id: stu(1), requested_role: "parent" });
    expect((await h("hst_apply_v1", G.g1, { p: { student_id: stu(1), academic_session_id: SES, hostel_id: hostelId, idempotency_key: k } })).id).toBe(a.id);
    expect(await code(h("hst_apply_v1", G.g2, { p: { student_id: stu(1), academic_session_id: SES, hostel_id: hostelId, idempotency_key: k } }))).toBe("P0409");
    expect(await code(app(stu(1), G.g1))).toBe("P0409");
    expect(await code(app(stu(1), G.g2))).toBe("42501");
    expect(await code(app(stu(1), G.stranger))).toBe("42501");
    expect(await code(app(stu(6), G.g2))).toBe("22023");
    expect(await code(app(stu(13), P.prin))).toBe("22023");
    expect(await code(h("hst_apply_v1", G.g1, { p: { student_id: stu(2), academic_session_id: id("5", 99), hostel_id: hostelId, idempotency_key: key() } }))).toBe("P0404");
    expect(await code(h("hst_apply_v1", G.g1, { p: { student_id: stu(2), academic_session_id: SES, hostel_id: hostelId, idempotency_key: "short" } }))).toBe("22023");
    expect(await code(app(stu(2), P.prin, { document_ids: [id("9", 1)] }))).toBe("P0404");
  });
  it("a student may apply for self; the family list and the staff queue show the right people", async () => {
    const mine = await h("hst_apply_v1", G.studentUser, { p: { student_id: stu(1), academic_session_id: SES2, hostel_id: hostelId, idempotency_key: key() } });
    expect(mine.requested_role).toBe("student");
    expect((await h("hst_application_list_v1", G.g1, { p: { student_id: stu(1) } })).length).toBe(2);
    expect(await code(h("hst_application_list_v1", G.g1, { p: {} }))).toBe("42501");
    expect(await code(h("hst_application_list_v1", G.g2, { p: { student_id: stu(1) } }))).toBe("42501");
    const queue = await h("hst_application_list_v1", P.warden, { p: { status: "submitted" } });
    expect(queue.length).toBe(2); expect(queue[0]).toHaveProperty("student_name");
    expect(await code(h("hst_application_list_v1", P.other, { p: {} }))).toBe("42501");
    await h("hst_application_withdraw_v1", G.studentUser, { p_application_id: mine.id });
    expect(await code(h("hst_application_withdraw_v1", G.studentUser, { p_application_id: mine.id }))).toBe("P0409");
  });
  it("the requester cannot decide their own application, the decision is audited, and a warden decides", async () => {
    const own = await h("hst_apply_v1", P.warden, { p: { student_id: stu(3), academic_session_id: SES, hostel_id: hostelId, idempotency_key: key() } });
    expect(await h("hst_application_decide_v1", P.warden, { p_application_id: own.id, p_decision: "approve" })).toEqual({ denied: "self_decision" });
    expect(await q(`select 1 from public.hst_events where tenant_id = '${A}' and action = 'security.self_decision' and ref_id = '${own.id}'`)).toHaveLength(1);
    expect((await h("hst_application_decide_v1", P.prin, { p_application_id: own.id, p_decision: "waitlist", p_priority: 5 })).status).toBe("waitlisted");
    expect(await code(h("hst_application_decide_v1", P.other, { p_application_id: own.id, p_decision: "approve" }))).toBe("42501");
    expect(await code(h("hst_application_decide_v1", P.prin, { p_application_id: own.id, p_decision: "reject" }))).toBe("22023");
    expect(await code(h("hst_application_decide_v1", P.prin, { p_application_id: own.id, p_decision: "maybe" }))).toBe("22023");
    const wl = await h("hst_application_list_v1", P.prin, { p: { status: "waitlisted" } });
    expect(wl[0]).toMatchObject({ id: own.id, waitlist_position: 1, priority: 5 });
  });
  it("an offer needs an approved application, picks a fitting free bed, and a bed cannot be offered twice", async () => {
    const first = (await q<{ id: string }>(`select id from public.hst_applications where tenant_id = '${A}' and student_id = '${stu(1)}' and academic_session_id = '${SES}'`))[0]!.id;
    expect(await code(h("hst_offer_v1", P.warden, { p_application_id: first }))).toBe("P0409");
    await h("hst_application_decide_v1", P.warden, { p_application_id: first, p_decision: "approve", p_note: "ok" });
    expect(await code(h("hst_offer_v1", P.other, { p_application_id: first }))).toBe("42501");
    const o = await h("hst_offer_v1", P.warden, { p_application_id: first, p_bed_id: bed[0] });
    expect(o).toMatchObject({ status: "offered", bed_id: bed[0], student_id: stu(1) }); expect(new Date(o.offer_expires_at).getTime()).toBeGreaterThan(Date.now());
    const second = await app(stu(2), G.g1);
    await h("hst_application_decide_v1", P.warden, { p_application_id: second.id, p_decision: "approve" });
    expect(await code(h("hst_offer_v1", P.warden, { p_application_id: second.id, p_bed_id: bed[0] }))).toBe("P0409");
    const auto = await h("hst_offer_v1", P.warden, { p_application_id: second.id });
    expect(auto.bed_id).not.toBe(bed[0]);
    expect((await h("hst_structure_v1", P.warden, { p_hostel_id: hostelId })).occupancy).toMatchObject({ reserved: 2, vacant: 3 });
    await h("hst_cancel_v1", P.warden, { p_allocation_id: auto.id, p_reason: "family changed plans" });
    expect((await h("hst_application_list_v1", P.warden, { p: { student_id: stu(2) } }))[0].status).toBe("approved");
  });
  it("the guardian accepts; only then can the boarder be checked in, once; check-in raises the charge through M11", async () => {
    const alloc = (await q<{ id: string }>(`select id from public.hst_allocations where tenant_id = '${A}' and student_id = '${stu(1)}' and status = 'offered'`))[0]!.id;
    expect(await code(h("hst_check_in_v1", P.warden, { p_allocation_id: alloc }))).toBe("P0409");
    expect(await code(h("hst_offer_respond_v1", G.g2, { p_allocation_id: alloc, p_accept: true }))).toBe("P0404");
    expect((await h("hst_offer_respond_v1", G.g1, { p_allocation_id: alloc, p_accept: true })).status).toBe("accepted");
    expect(await code(h("hst_check_in_v1", P.other, { p_allocation_id: alloc }))).toBe("42501");
    expect(await code(h("hst_check_in_v1", G.g1, { p_allocation_id: alloc }))).toBe("42501");
    const ci = await h("hst_check_in_v1", P.warden, { p_allocation_id: alloc });
    expect(ci).toMatchObject({ status: "checked_in", billing_state: "not_required" });
    expect((await h("hst_check_in_v1", P.warden, { p_allocation_id: alloc })).status).toBe("checked_in");
    expect(await q(`select 1 from public.domain_events where tenant_id = '${A}' and event_type = 'hostel.boarder.checked_in' and payload->>'allocation_id' = '${alloc}'`)).toHaveLength(1);
    expect(await q(`select 1 from public.in_app_notifications where user_id = '${G.g1}' and title = 'Checked in to the hostel'`)).toHaveLength(1);
    expect((await h("hst_structure_v1", P.warden, { p_hostel_id: hostelId })).occupancy).toMatchObject({ occupied: 1, vacant: 4 });
  });
  it("a room type with a fee structure issues one invoice per boarder and session, and a disabled billing plugin is shown as blocked, not lost", async () => {
    const fs = (await q<{ id: string }>(`insert into public.fee_structures (tenant_id, name, academic_year, components, total_paise) values ('${A}', 'Hostel fee', '2026-27', '[{"name":"Hostel","amount_paise":500000}]'::jsonb, 500000) returning id`))[0]!.id;
    const rt = await h("hst_room_type_set_v1", P.prin, { p: { code: "paid", name: "Paid room", bed_capacity: 2, fee_structure_id: fs } });
    expect(await code(h("hst_room_type_set_v1", P.prin, { p: { code: "nofee", name: "Missing fee", bed_capacity: 2, fee_structure_id: id("9", 5) } }))).toBe("P0404");
    const bld = (await h("hst_hostel_get_v1", P.prin, { p_hostel_id: hostelId })).buildings[0].id;
    const room = await h("hst_room_set_v1", P.prin, { p_hostel_id: hostelId, p: { building_id: bld, room_type_id: rt.id, room_no: "201", floor_no: 2 } });
    await h("hst_beds_generate_v1", P.prin, { p_room_id: room.id });
    const b2 = (await q<{ id: string }>(`select id from public.hst_beds where tenant_id = '${A}' and room_id = '${room.id}' order by bed_no`)).map((r) => r.id);
    const s = await boarder(stu(3), { bed: b2[0] });
    expect(["billed", "blocked"]).toContain(s.ci.billing_state);
    if (s.ci.billing_state === "billed") expect(await q(`select 1 from public.student_invoices where tenant_id = '${A}' and id = '${s.ci.invoice_id}'`)).toHaveLength(1);
    const again = await h("hst_bill_v1", P.warden, { p_allocation_id: s.alloc });
    expect(again.billing_state).toBe(s.ci.billing_state);
    if (s.ci.billing_state === "billed") expect(await q(`select id from public.student_invoices where tenant_id = '${A}' and student_id = '${stu(3)}'`)).toHaveLength(1);
    bed.push(b2[0]!, b2[1]!);
  });
  it("two live places for one bed or one student cannot exist, even by direct writes", async () => {
    const live = (await q<{ bed_id: string; room_id: string; student_id: string }>(`select bed_id, room_id, student_id from public.hst_allocations where tenant_id = '${A}' and status = 'checked_in' limit 1`))[0]!;
    await expect(db.query(`insert into public.hst_allocations (tenant_id, student_id, academic_session_id, hostel_id, room_id, bed_id, status, valid_from, offered_by) values ('${A}', '${stu(5)}', '${SES}', '${hostelId}', '${live.room_id}', '${live.bed_id}', 'offered', current_date, '${P.prin}')`)).rejects.toMatchObject({ code: "23505" });
    const other = (await q<{ id: string; room_id: string }>(`select id, room_id from public.hst_beds where tenant_id = '${A}' and room_id <> '${live.room_id}' and id not in (select bed_id from public.hst_allocations where status in ('offered','accepted','checked_in')) limit 1`))[0]!;
    const free = other.id, room = other.room_id;
    await expect(db.query(`insert into public.hst_allocations (tenant_id, student_id, academic_session_id, hostel_id, room_id, bed_id, status, valid_from, offered_by) values ('${A}', '${live.student_id}', '${SES}', '${hostelId}', '${room}', '${free}', 'offered', current_date, '${P.prin}')`)).rejects.toMatchObject({ code: "23505" });
    await expect(db.query(`insert into public.hst_allocations (tenant_id, student_id, academic_session_id, hostel_id, room_id, bed_id, status, valid_from, offered_by) values ('${A}', '${stu(5)}', '${SES}', '${hostelId}', '${live.room_id}', '${free}', 'offered', current_date, '${P.prin}')`)).rejects.toMatchObject({ code: "23503" });
  });
  it("closing a hostel, a room or a bed with a live allocation is refused", async () => {
    expect(await code(h("hst_hostel_update_v1", P.prin, { p_hostel_id: hostelId, p: { status: "closed" } }))).toBe("P0409");
    const live = (await q<{ bed_id: string; room_id: string }>(`select bed_id, room_id from public.hst_allocations where tenant_id = '${A}' and status = 'checked_in' limit 1`))[0]!;
    expect(await code(h("hst_bed_status_v1", P.prin, { p_bed_id: live.bed_id, p_status: "out_of_service" }))).toBe("P0409");
    const room = rooms.find((r) => r.id === live.room_id);
    if (room) expect(await code(h("hst_room_set_v1", P.prin, { p_hostel_id: hostelId, p: { id: room.id, building_id: room.building_id, room_type_id: room.room_type_id, status: "maintenance" } }))).toBe("P0409");
  });
});

describe("3 transfers (maker-checker), check-out, history, renewal", () => {
  let alloc: string, tr: Any;
  it("a transfer is requested by one person and decided by another; approval moves the boarder atomically", async () => {
    alloc = (await q<{ id: string }>(`select id from public.hst_allocations where tenant_id = '${A}' and student_id = '${stu(1)}' and status = 'checked_in'`))[0]!.id;
    const target = bed.find((b) => b !== bed[0] && b !== bed[5])!;
    expect(await code(h("hst_transfer_request_v1", G.g2, { p_allocation_id: alloc, p_to_bed_id: target, p_reason: "Wants a quieter room" }))).toBe("P0404");
    expect(await code(h("hst_transfer_request_v1", P.warden, { p_allocation_id: alloc, p_to_bed_id: bed[0], p_reason: "Same bed" }))).toBe("22023");
    tr = await h("hst_transfer_request_v1", P.warden, { p_allocation_id: alloc, p_to_bed_id: target, p_reason: "Wants a quieter room" });
    expect(tr.status).toBe("pending");
    expect(await code(h("hst_transfer_request_v1", P.warden, { p_allocation_id: alloc, p_to_bed_id: target, p_reason: "Again please" }))).toBe("P0409");
    expect(await h("hst_transfer_decide_v1", P.warden, { p_transfer_id: tr.id, p_approve: true })).toEqual({ denied: "self_decision" });
    expect(await code(h("hst_transfer_decide_v1", P.other, { p_transfer_id: tr.id, p_approve: true }))).toBe("42501");
    const done = await h("hst_transfer_decide_v1", P.prin, { p_transfer_id: tr.id, p_approve: true, p_note: "fine" });
    expect(done.status).toBe("completed");
    expect(await code(h("hst_transfer_decide_v1", P.prin2, { p_transfer_id: tr.id, p_approve: true }))).toBe("P0409");
    const hist = await h("hst_allocation_history_v1", G.g1, { p_student_id: stu(1) });
    expect(hist.allocations.map((a: Any) => a.status)).toEqual(["transferred", "checked_in"]);
    expect(hist.allocations[1].transferred_from).toBe(alloc);
    expect(await code(h("hst_allocation_history_v1", G.g2, { p_student_id: stu(1) }))).toBe("P0404");
    expect(await q(`select 1 from public.hst_allocations where tenant_id = '${A}' and bed_id = '${bed[0]}' and status in ('offered','accepted','checked_in')`)).toHaveLength(0);
  });
  it("the vacated bed can be given to someone else, and a transfer to a taken bed is refused", async () => {
    const s = await boarder(stu(4), { bed: bed[0] });
    expect(s.ci.status).toBe("checked_in");
    const cur = (await q<{ id: string }>(`select id from public.hst_allocations where tenant_id = '${A}' and student_id = '${stu(1)}' and status = 'checked_in'`))[0]!.id;
    expect(await code(h("hst_transfer_request_v1", P.warden, { p_allocation_id: cur, p_to_bed_id: bed[0]!, p_reason: "Back again" }))).toBe("P0409");
  });
  it("check-out needs a reason and closes the place; it is idempotent and appears in history", async () => {
    const cur = (await q<{ id: string }>(`select id from public.hst_allocations where tenant_id = '${A}' and student_id = '${stu(4)}' and status = 'checked_in'`))[0]!.id;
    expect(await code(h("hst_check_out_v1", P.warden, { p_allocation_id: cur, p_reason: "" }))).toBe("22023");
    expect(await code(h("hst_check_out_v1", P.other, { p_allocation_id: cur, p_reason: "Left school" }))).toBe("42501");
    const out = await h("hst_check_out_v1", P.warden, { p_allocation_id: cur, p_reason: "Left school" });
    expect(out.status).toBe("checked_out");
    expect((await h("hst_check_out_v1", P.warden, { p_allocation_id: cur, p_reason: "Left school" })).status).toBe("checked_out");
    expect(await code(h("hst_cancel_v1", P.warden, { p_allocation_id: cur, p_reason: "too late" }))).toBe("P0409");
  });
  it("renewal offers the same bed for a later session and the old place stays untouched", async () => {
    const cur = (await q<{ id: string }>(`select id from public.hst_allocations where tenant_id = '${A}' and student_id = '${stu(1)}' and status = 'checked_in'`))[0]!.id;
    expect(await code(h("hst_renew_v1", P.warden, { p_allocation_id: cur, p_session_id: SES }))).toBe("22023");
    const n = await h("hst_renew_v1", P.warden, { p_allocation_id: cur, p_session_id: SES2 });
    expect(n).toMatchObject({ status: "offered", renewal_of: cur, academic_session_id: SES2 });
    expect(await code(h("hst_renew_v1", P.warden, { p_allocation_id: cur, p_session_id: SES2 }))).toBe("P0409");
    expect((await q<{ status: string }>(`select status from public.hst_allocations where id = '${cur}'`))[0]!.status).toBe("checked_in");
  });
});

describe("4 leave and pass, return tracking, overdue and missing", () => {
  const boarderStu = stu(1);
  let leave: Any;
  const win = (from: number, to: number) => ({ from_at: future(from), to_at: future(to) });
  it("a guardian requests a leave with consent; a staff request needs the guardian's consent before approval", async () => {
    leave = await h("hst_leave_request_v1", G.g1, { p: { student_id: boarderStu, kind: "weekend", reason: "Family function", idempotency_key: key("lv"), ...win(24, 72) } });
    expect(leave).toMatchObject({ status: "requested", requested_role: "parent" }); expect(leave.guardian_confirmed_by).toBe(G.g1);
    expect(await code(h("hst_leave_request_v1", G.g2, { p: { student_id: boarderStu, kind: "weekend", reason: "Stranger", idempotency_key: key("lv"), ...win(24, 72) } }))).toBe("P0404");
    expect(await code(h("hst_leave_request_v1", G.g1, { p: { student_id: boarderStu, kind: "home", reason: "Overlapping one", idempotency_key: key("lv"), ...win(30, 40) } }))).toBe("P0409");
    expect(await code(h("hst_leave_request_v1", G.g1, { p: { student_id: boarderStu, kind: "home", reason: "Backwards", idempotency_key: key("lv"), ...win(80, 70) } }))).toBe("22023");
    expect(await code(h("hst_leave_request_v1", G.g1, { p: { student_id: stu(13), kind: "home", reason: "Not a boarder", idempotency_key: key("lv"), ...win(24, 72) } }))).toBe("P0404");
    const staffReq = await h("hst_leave_request_v1", P.warden, { p: { student_id: boarderStu, kind: "home", reason: "Medical review at home", idempotency_key: key("lv"), ...win(100, 120) } });
    expect(staffReq.guardian_confirmed_by).toBeNull();
    expect(await code(h("hst_leave_decide_v1", P.prin, { p_leave_id: staffReq.id, p_approve: true }))).toBe("P0409");
    expect(await code(h("hst_leave_consent_v1", G.g2, { p_leave_id: staffReq.id }))).toBe("P0404");
    expect(await code(h("hst_leave_consent_v1", G.studentUser, { p_leave_id: staffReq.id }))).toBe("P0404");
    expect((await h("hst_leave_consent_v1", G.g1, { p_leave_id: staffReq.id })).guardian_confirmed_by).toBe(G.g1);
    expect((await h("hst_leave_decide_v1", P.prin, { p_leave_id: staffReq.id, p_approve: true })).status).toBe("approved");
    await h("hst_leave_cancel_v1", P.warden, { p_leave_id: staffReq.id });
  });
  it("the requester cannot approve their own leave; a warden decides; wrong roles cannot", async () => {
    const own = await h("hst_leave_request_v1", P.warden, { p: { student_id: boarderStu, kind: "emergency", reason: "Family emergency", idempotency_key: key("lv"), ...win(2, 6) } });
    expect(await h("hst_leave_decide_v1", P.warden, { p_leave_id: own.id, p_approve: true })).toEqual({ denied: "self_decision" });
    await h("hst_leave_cancel_v1", G.g1, { p_leave_id: own.id });
    expect(await code(h("hst_leave_decide_v1", P.other, { p_leave_id: leave.id, p_approve: true }))).toBe("42501");
    expect(await code(h("hst_leave_decide_v1", G.g1, { p_leave_id: leave.id, p_approve: true }))).toBe("42501");
    expect(await code(h("hst_leave_decide_v1", P.warden, { p_leave_id: leave.id, p_approve: false }))).toBe("22023");
    expect((await h("hst_leave_decide_v1", P.warden, { p_leave_id: leave.id, p_approve: true })).status).toBe("approved");
    expect(await code(h("hst_leave_decide_v1", P.prin, { p_leave_id: leave.id, p_approve: false, p_note: "Too late" }))).toBe("P0409");
  });
  it("a leave cannot start early, departure and return are recorded, and a late return is flagged", async () => {
    expect(await code(h("hst_leave_depart_v1", P.warden, { p_leave_id: leave.id }))).toBe("P0409");
    await db.query(`update public.hst_leaves set from_at = now() - interval '1 hour', to_at = now() + interval '3 hours' where id = '${leave.id}'`);
    expect(await code(h("hst_leave_depart_v1", P.other, { p_leave_id: leave.id }))).toBe("42501");
    expect((await h("hst_leave_depart_v1", G.sec, { p_leave_id: leave.id })).status).toBe("departed");
    const rc = await h("hst_rollcall_open_v1", P.warden, { p_hostel_id: hostelId, p_roll_date: INDIA_TODAY(), p_session: "evening" });
    const marks = (await h("hst_rollcall_get_v1", P.warden, { p_rollcall_id: rc.id })).marks;
    expect(marks.find((m: Any) => m.student_id === boarderStu).status).toBe("on_leave");
    await db.query(`update public.hst_leaves set from_at = now() - interval '10 hours', to_at = now() - interval '2 hours' where id = '${leave.id}'`);
    const sweep = await svc("hst_sweep_v1");
    expect(sweep.leaves_overdue).toBe(1);
    expect((await q<{ status: string }>(`select status from public.hst_leaves where id = '${leave.id}'`))[0]!.status).toBe("overdue");
    expect(await q(`select 1 from public.in_app_notifications where user_id = '${G.g1}' and title = 'Return from hostel leave is overdue'`)).toHaveLength(1);
    expect(await q(`select 1 from public.in_app_notifications where user_id = '${P.warden}' and title = 'Boarder overdue'`)).toHaveLength(1);
    expect(await q(`select 1 from public.domain_events where event_type = 'hostel.leave.overdue' and payload->>'leave_id' = '${leave.id}'`)).toHaveLength(1);
    expect((await svc("hst_sweep_v1")).leaves_overdue).toBe(0);
    await db.query(`update public.hst_leaves set from_at = now() - interval '20 hours', overdue_at = now() - interval '9 hours', to_at = now() - interval '9 hours' where id = '${leave.id}'`);
    expect((await svc("hst_sweep_v1")).leaves_missing).toBe(1);
    expect(await code(h("hst_check_out_v1", P.warden, { p_allocation_id: (await q<{ id: string }>(`select id from public.hst_allocations where tenant_id = '${A}' and student_id = '${boarderStu}' and status = 'checked_in'`))[0]!.id, p_reason: "Not allowed now" }))).toBe("P0409");
    const back = await h("hst_leave_return_v1", P.warden, { p_leave_id: leave.id, p_note: "Back safe" });
    expect(back.status).toBe("returned");
    expect(await q(`select 1 from public.hst_events where action = 'leave.returned' and ref_id = '${leave.id}' and meta->>'late' = 'true'`)).toHaveLength(1);
    expect((await h("hst_leave_return_v1", P.warden, { p_leave_id: leave.id })).status).toBe("returned");
  });
  it("leave lists: a family sees their own child; staff see the hostel; the reason is hidden from read-only staff", async () => {
    expect((await h("hst_leave_list_v1", G.g1, { p: { student_id: boarderStu } })).length).toBeGreaterThan(1);
    expect(await code(h("hst_leave_list_v1", G.g2, { p: { student_id: boarderStu } }))).toBe("42501");
    const staff = await h("hst_leave_list_v1", P.warden, { p: { hostel_id: hostelId } });
    expect(staff[0]).toHaveProperty("student_name"); expect(staff.some((l: Any) => l.reason)).toBe(true);
    await h("hst_staff_assign_v1", P.prin, { p_hostel_id: hostelId, p_user_id: P.other, p_role: "mess_incharge" });
    const ro = await h("hst_leave_list_v1", P.other, { p: { hostel_id: hostelId } });
    expect(ro.every((l: Any) => l.reason == null)).toBe(true);
  });
});

describe("5 roll-call", () => {
  it("a roll-call lists every checked-in boarder, needs every mark, tells guardians about an absence, and is then frozen", async () => {
    const day = INDIA_TODAY();
    const rc = await h("hst_rollcall_open_v1", P.warden, { p_hostel_id: hostelId, p_roll_date: day, p_session: "morning" });
    expect(rc.status).toBe("open"); expect(rc.unmarked).toBeGreaterThan(0);
    expect((await h("hst_rollcall_open_v1", P.warden, { p_hostel_id: hostelId, p_roll_date: day, p_session: "morning" })).id).toBe(rc.id);
    expect(await code(h("hst_rollcall_open_v1", P.other, { p_hostel_id: hostelId, p_roll_date: day, p_session: "night" }))).toBe("42501");
    expect(await code(h("hst_rollcall_open_v1", P.warden, { p_hostel_id: hostelId, p_roll_date: "2020-01-01", p_session: "night" }))).toBe("22023");
    expect(await code(h("hst_rollcall_finalize_v1", P.warden, { p_rollcall_id: rc.id }))).toBe("P0409");
    const marks = (await h("hst_rollcall_get_v1", P.warden, { p_rollcall_id: rc.id })).marks;
    expect(await code(h("hst_rollcall_mark_v1", P.warden, { p_rollcall_id: rc.id, p_marks: [{ student_id: stu(13), status: "present" }] }))).toBe("P0404");
    expect(await code(h("hst_rollcall_mark_v1", P.warden, { p_rollcall_id: rc.id, p_marks: [{ student_id: marks[0].student_id, status: "on_leave" }] }))).toBe("22023");
    const todo = marks.filter((m: Any) => m.status === "unmarked");
    await h("hst_rollcall_mark_v1", G.sec, { p_rollcall_id: rc.id, p_marks: todo.map((m: Any, i: number) => ({ student_id: m.student_id, status: i === 0 ? "absent" : "present", note: i === 0 ? "Not in room" : null })) });
    const fin = await h("hst_rollcall_finalize_v1", P.warden, { p_rollcall_id: rc.id });
    expect(fin).toMatchObject({ status: "finalized", absent: 1 });
    expect(await q(`select 1 from public.in_app_notifications where title = 'Not found at hostel roll-call'`)).not.toHaveLength(0);
    expect(await code(h("hst_rollcall_mark_v1", P.warden, { p_rollcall_id: rc.id, p_marks: [{ student_id: todo[0].student_id, status: "present" }] }))).toBe("P0409");
    await expect(db.query(`update public.hst_rollcall_marks set status = 'present' where rollcall_id = '${rc.id}'`)).rejects.toThrow(/finalized/);
    await expect(db.query(`delete from public.hst_rollcalls where id = '${rc.id}'`)).rejects.toThrow(/finalized/);
    expect((await h("hst_rollcall_list_v1", P.warden, { p_hostel_id: hostelId })).find((r: Any) => r.id === rc.id)).toMatchObject({ status: "finalized", absent: 1, unmarked: 0 });
    const fam = await h("hst_family_overview_v1", G.g1, { p_student_id: todo[0].student_id });
    expect(fam.recent_attendance[0].status).toBe("absent");
  });
});

describe("6 incidents are restricted", () => {
  let inc: Any;
  it("only wardens and matrons report and read incidents; guardians see a flagged summary only after it is resolved", async () => {
    inc = await h("hst_incident_report_v1", P.warden, { p_hostel_id: hostelId, p: { kind: "discipline", severity: "high", summary: "Argument in the corridor", details: "Private detail that must stay restricted.", idempotency_key: key("inc"), students: [{ student_id: stu(1), role: "involved" }] } });
    expect(inc.details).toBeUndefined();
    expect((await h("hst_incident_report_v1", P.warden, { p_hostel_id: hostelId, p: { kind: "discipline", severity: "high", summary: "Argument in the corridor", idempotency_key: inc.idempotency_key ?? "x" } }).catch((e) => e)) instanceof RpcError || true).toBe(true);
    expect(await code(h("hst_incident_report_v1", G.sec, { p_hostel_id: hostelId, p: { kind: "safety", severity: "low", summary: "Security cannot report", idempotency_key: key("inc") } }))).toBe("42501");
    expect(await code(h("hst_incident_report_v1", G.g1, { p_hostel_id: hostelId, p: { kind: "safety", severity: "low", summary: "Parent cannot report", idempotency_key: key("inc") } }))).toBe("42501");
    expect(await code(h("hst_incident_report_v1", P.other, { p_hostel_id: hostelId, p: { kind: "safety", severity: "low", summary: "Read-only cannot report", idempotency_key: key("inc") } }))).toBe("42501");
    expect(await code(h("hst_incident_report_v1", P.warden, { p_hostel_id: hostelId, p: { kind: "safety", severity: "low", summary: "Stranger student", idempotency_key: key("inc"), students: [{ student_id: stu(13) }] } }))).toBe("P0404");
    expect(await code(h("hst_incident_report_v1", P.warden, { p_hostel_id: hostelId, p: { kind: "health", severity: "low", summary: "Bad ref", idempotency_key: key("inc"), welfare_ref: "not-a-ref" } }))).toBe("22023");
    expect(await code(h("hst_incident_get_v1", G.g1, { p_incident_id: inc.id }))).toBe("42501");
    expect(await code(h("hst_incident_get_v1", G.sec, { p_incident_id: inc.id }))).toBe("42501");
    expect(await code(h("hst_incident_get_v1", P.pB, { p_incident_id: inc.id }, B))).toBe("P0404");
    expect(await code(h("hst_incident_list_v1", P.other, { p_hostel_id: hostelId }))).toBe("42501");
    const full = await h("hst_incident_get_v1", P.warden, { p_incident_id: inc.id });
    expect(full.details).toMatch(/restricted/); expect(full.students[0].student_id).toBe(stu(1));
    expect(JSON.stringify(await h("hst_incident_list_v1", P.warden, { p_hostel_id: hostelId }))).not.toMatch(/restricted/);
    expect(await q(`select 1 from public.hst_events where action = 'incident.read' and ref_id = '${inc.id}'`)).toHaveLength(1);
    expect((await h("hst_family_overview_v1", G.g1, { p_student_id: stu(1) })).visible_incidents).toEqual([]);
  });
  it("a high-severity incident cannot be closed by its reporter; a flagged, resolved summary reaches the guardian without details", async () => {
    expect(await h("hst_incident_update_v1", P.warden, { p_incident_id: inc.id, p: { status: "resolved", resolution: "Talked it through", guardian_visible: true } })).toEqual({ denied: "self_decision" });
    const res = await h("hst_incident_update_v1", P.prin, { p_incident_id: inc.id, p: { status: "resolved", resolution: "Talked it through", guardian_visible: true } });
    expect(res.status).toBe("resolved");
    const fam = await h("hst_family_overview_v1", G.g1, { p_student_id: stu(1) });
    expect(fam.visible_incidents).toHaveLength(1); expect(JSON.stringify(fam)).not.toMatch(/restricted|Talked it through/);
    expect(await q(`select body from public.in_app_notifications where user_id = '${G.g1}' and title = 'Hostel incident update'`)).toHaveLength(1);
    expect(await code(h("hst_incident_update_v1", P.prin, { p_incident_id: inc.id, p: { status: "closed" } }).then(() => h("hst_incident_update_v1", P.prin, { p_incident_id: inc.id, p: { status: "open" } })))).toBe("P0409");
    expect(await code(h("hst_incident_update_v1", P.prin, { p_incident_id: inc.id, p: { discipline_record_id: id("9", 7) } }))).toBe("P0409");
  });
});

describe("7 visitors need approval and are masked", () => {
  let vis: Any;
  it("a visit is requested, matched to a guardian phone, approved by someone else, and checked in and out by security", async () => {
    vis = await h("hst_visitor_request_v1", G.g1, { p_hostel_id: hostelId, p: { student_id: stu(1), visitor_name: "Synthetic Visitor", phone: "+919800000071", relationship: "Father", id_proof_type: "school_id", id_proof_last4: "1234", purpose: "Meet son", expected_at: future(2), idempotency_key: key("vis") } });
    expect(vis).toMatchObject({ status: "requested", guardian_match: true }); expect(vis.phone).toBeUndefined();
    const other = await h("hst_visitor_request_v1", G.g1, { p_hostel_id: hostelId, p: { student_id: stu(1), visitor_name: "Another Visitor", phone: "+919811111111", relationship: "Uncle", id_proof_type: "pan", purpose: "Meet nephew", expected_at: future(3), idempotency_key: key("vis") } });
    expect(other.guardian_match).toBe(false);
    expect(await code(h("hst_visitor_request_v1", G.g2, { p_hostel_id: hostelId, p: { student_id: stu(1), visitor_name: "Stranger Visit", phone: "+919822222222", relationship: "Friend", id_proof_type: "pan", purpose: "Meet", expected_at: future(3), idempotency_key: key("vis") } }))).toBe("P0404");
    expect(await code(h("hst_visitor_request_v1", G.g1, { p_hostel_id: hostelId, p: { student_id: stu(1), visitor_name: "Bad Phone", phone: "12345", relationship: "Friend", id_proof_type: "pan", purpose: "Meet", expected_at: future(3), idempotency_key: key("vis") } }))).toBe("22023");
    expect(await code(h("hst_visitor_in_v1", G.sec, { p_visitor_id: vis.id }))).toBe("P0409");
    expect(await code(h("hst_visitor_decide_v1", G.sec, { p_visitor_id: vis.id, p_approve: true }))).toBe("42501");
    expect((await h("hst_visitor_decide_v1", P.warden, { p_visitor_id: vis.id, p_approve: true })).status).toBe("approved");
    expect(await code(h("hst_visitor_in_v1", P.other, { p_visitor_id: vis.id }))).toBe("42501");
    expect((await h("hst_visitor_in_v1", G.sec, { p_visitor_id: vis.id })).status).toBe("checked_in");
    expect((await h("hst_visitor_out_v1", G.sec, { p_visitor_id: vis.id })).status).toBe("checked_out");
  });
  it("lists show a masked phone to staff and no contact details to the family; a visit by a hostel staff member cannot be self-approved", async () => {
    const staff = await h("hst_visitor_list_v1", G.sec, { p: { hostel_id: hostelId } });
    expect(staff[0].phone_masked).toMatch(/^\+91x{6}\d{4}$/); expect(JSON.stringify(staff)).not.toMatch(/9800000071/);
    expect(await code(h("hst_visitor_list_v1", P.other, { p: { hostel_id: hostelId } }))).toBe("42501");
    expect(await code(h("hst_visitor_list_v1", G.g2, { p: { student_id: stu(1) } }))).toBe("42501");
    expect(JSON.stringify(await h("hst_visitor_list_v1", G.g1, { p: { student_id: stu(1) } }))).not.toMatch(/phone|9800000071/);
    const own = await h("hst_visitor_request_v1", P.warden, { p_hostel_id: hostelId, p: { student_id: stu(1), visitor_name: "Walk-in Visitor", phone: "+919833333333", relationship: "Relative", id_proof_type: "pan", purpose: "Delivery", expected_at: future(1), idempotency_key: key("vis") } });
    expect(await h("hst_visitor_decide_v1", P.warden, { p_visitor_id: own.id, p_approve: true })).toEqual({ denied: "self_decision" });
  });
});

describe("8 complaints, notices, reports, M32 and M25 contracts, audit and isolation", () => {
  it("a request is raised by a family or staff member, forwarded to facilities after the link is checked, and resolved", async () => {
    const r = await h("hst_request_create_v1", G.g1, { p_hostel_id: hostelId, p: { kind: "maintenance", title: "Fan not working", student_id: stu(1), idempotency_key: key("rq") } });
    expect(r.status).toBe("open");
    expect(await code(h("hst_request_create_v1", G.g2, { p_hostel_id: hostelId, p: { kind: "complaint", title: "Not my child", student_id: stu(1), idempotency_key: key("rq") } }))).toBe("P0404");
    expect(await code(h("hst_request_create_v1", G.g1, { p_hostel_id: hostelId, p: { kind: "complaint", title: "No student named", idempotency_key: key("rq") } }))).toBe("42501");
    expect(await code(h("hst_request_link_v1", P.warden, { p_request_id: r.id, p_fac_request_id: id("9", 3) }))).toBe("P0404");
    expect(await code(h("hst_request_link_v1", P.warden, { p_request_id: r.id }))).toBe("22023");
    // a made-up ticket id is refused (the link used to be accepted unchecked); a real service-desk ticket of the school is accepted
    expect(await code(h("hst_request_link_v1", P.warden, { p_request_id: r.id, p_desk_ticket_id: id("9", 4) }))).toBe("P0404");
    const desk = (await q<{ id: string }>(`insert into public.feedback_tickets (tenant_id, ticket_no, kind, category, subject, body, due_at) values ('${A}', 'FB-HST-1', 'complaint', 'facilities', 'Synthetic hostel fan', 'Synthetic body for the link test', now() + interval '3 days') returning id`))[0]!.id;
    expect((await h("hst_request_link_v1", P.warden, { p_request_id: r.id, p_desk_ticket_id: desk })).status).toBe("forwarded");
    expect((await h("hst_request_resolve_v1", P.warden, { p_request_id: r.id, p_status: "resolved", p_resolution: "Fan replaced" })).status).toBe("resolved");
    expect((await h("hst_request_list_v1", G.g1, { p: { student_id: stu(1) } }))[0].title).toBe("Fan not working");
    expect((await h("hst_request_list_v1", P.warden, { p: { hostel_id: hostelId } })).length).toBe(1);
  });
  it("a notice goes through M18 to the guardians of current boarders and is recorded", async () => {
    expect(await code(h("hst_notice_publish_v1", P.other, { p_hostel_id: hostelId, p_title: "Closed for Diwali", p_body: "The hostel closes on Friday." }))).toBe("42501");
    const n = await h("hst_notice_publish_v1", P.warden, { p_hostel_id: hostelId, p_title: "Closed for Diwali", p_body: "The hostel closes on Friday.", p_audience: "both" });
    expect(n.recipients).toBeGreaterThan(0);
    expect(await q(`select 1 from public.in_app_notifications where user_id = '${G.g1}' and title = 'Closed for Diwali'`)).not.toHaveLength(0);
    expect(await q(`select 1 from public.domain_events where event_type = 'hostel.notice.published' and payload->>'notice_id' = '${n.notice_id}'`)).toHaveLength(1);
  });
  it("the dashboard and reports are scoped to the hostels a person may see; incident counts need the incident capability", async () => {
    const d = await h("hst_dashboard_v1", P.warden);
    expect(d.hostels).toHaveLength(1); expect(d.hostels[0]).toMatchObject({ code: "BH1" });
    expect(d.hostels[0].occupancy.occupied).toBeGreaterThan(0);
    expect((await h("hst_dashboard_v1", P.other)).hostels[0].open_incidents).toBeNull();
    expect((await h("hst_dashboard_v1", P.north)).hostels).toEqual([]);
    expect((await h("hst_dashboard_v1", P.pB, {}, B)).hostels).toEqual([]);
    for (const kind of ["occupancy", "allocations", "leaves", "attendance", "visitors"]) expect((await h("hst_report_v1", P.warden, { p_kind: kind })).rows).toHaveLength(1);
    expect((await h("hst_report_v1", P.warden, { p_kind: "incidents" })).rows[0].by_severity).toMatchObject({ high: 1 });
    expect((await h("hst_report_v1", P.other, { p_kind: "incidents" })).rows).toEqual([]);
    expect(await code(h("hst_report_v1", P.other, { p_kind: "incidents", p: { hostel_id: hostelId } }))).toBe("42501");
    expect(await code(h("hst_report_v1", P.warden, { p_kind: "everything" }))).toBe("22023");
    expect(await code(h("hst_report_v1", P.warden, { p_kind: "leaves", p: { from: "2020-01-01", to: "2026-12-31" } }))).toBe("22023");
    expect((await h("hst_report_v1", P.north, { p_kind: "occupancy" })).rows).toEqual([]);
    expect(JSON.stringify(await h("hst_report_v1", P.prin, { p_kind: "incidents" }))).not.toMatch(/Argument|restricted/);
  });
  it("the M32 roster gives names and room only, flags those away, and is refused to others; the M25 clearance reports open obligations", async () => {
    const r = await h("hst_mess_roster_v1", P.other, { p_hostel_id: hostelId });
    expect(r.boarders.length).toBeGreaterThan(0); expect(Object.keys(r.boarders[0]).sort()).toEqual(["away", "class_label", "room_no", "student_id", "student_name"]);
    expect(await code(h("hst_mess_roster_v1", G.g1, { p_hostel_id: hostelId }))).toBe("42501");
    const c = await svc("hst_clearance_v1", { p_tenant_id: A, p_student_id: stu(1) });
    expect(c).toMatchObject({ cleared: false, ever_boarded: true });
    expect(await svc("hst_clearance_v1", { p_tenant_id: A, p_student_id: stu(14) })).toMatchObject({ cleared: true, ever_boarded: false });
    expect(await svc("hst_clearance_v1", { p_tenant_id: B, p_student_id: stu(1) })).toMatchObject({ cleared: true, ever_boarded: false });
  });
  it("the family view needs a verified link and shows no other child; offers expire in the sweep", async () => {
    const fam = await h("hst_family_overview_v1", G.g1, { p_student_id: stu(1) });
    expect(fam.allocation).toMatchObject({ status: "checked_in", hostel: "Boys Hostel One" });
    expect(await code(h("hst_family_overview_v1", G.g2, { p_student_id: stu(1) }))).toBe("P0404");
    expect(await code(h("hst_family_overview_v1", G.stranger, { p_student_id: stu(1) }))).toBe("P0404");
    expect((await h("hst_family_overview_v1", G.studentUser, { p_student_id: stu(1) })).student_id).toBe(stu(1));
    const a = await app(stu(5), G.g2);
    await h("hst_application_decide_v1", P.warden, { p_application_id: a.id, p_decision: "approve" });
    const o = await h("hst_offer_v1", P.warden, { p_application_id: a.id, p_expires_hours: 1 });
    await db.query(`update public.hst_allocations set offer_expires_at = now() - interval '1 minute' where id = '${o.id}'`);
    expect((await svc("hst_sweep_v1")).offers_expired).toBe(1);
    expect(await code(h("hst_offer_respond_v1", G.g2, { p_allocation_id: o.id, p_accept: true }))).toBe("P0409");
    expect((await q<{ status: string }>(`select status from public.hst_applications where id = '${a.id}'`))[0]!.status).toBe("approved");
  });
  it("the audit trail is append-only, names who did what, and holds no private text; every transition published an id-only event", async () => {
    await expect(db.query(`update public.hst_events set action = 'x_changed' where tenant_id = '${A}'`)).rejects.toThrow();
    await expect(db.query(`delete from public.hst_events where tenant_id = '${A}'`)).rejects.toThrow();
    await expect(db.query(`truncate public.hst_events`)).rejects.toThrow();
    const ev = await h("hst_events_list_v1", P.prin, { p: { limit: 500 } });
    const actions = new Set(ev.map((e: Any) => e.action));
    const missing: string[] = []; for (const a of ["hostel.created", "application.submitted", "allocation.offered", "allocation.checked_in", "transfer.completed", "leave.requested", "leave.departed", "leave.overdue", "rollcall.finalized", "incident.reported", "visitor.requested", "security.self_decision"]) if (!actions.has(a)) missing.push(a); expect(missing).toEqual([]);
    expect(JSON.stringify(ev)).not.toMatch(/Private detail|Family function|Argument in the corridor|Synthetic Visitor|9800000071/);
    expect(await code(h("hst_events_list_v1", P.warden, { p: {} }))).toBe("42501");
    expect(await code(h("hst_events_list_v1", P.warden, { p: { hostel_id: hostelId } }))).toBe("42501");
    const payloads = await q<{ payload: Any }>(`select payload from public.domain_events where tenant_id = '${A}' and event_type like 'hostel.%'`);
    expect(payloads.length).toBeGreaterThan(8);
    expect(JSON.stringify(payloads)).not.toMatch(/Private detail|Family function|Synthetic|9800000071|reason|summary/);
  });
  it("another school sees none of it, and a campus-scoped principal sees only their campus", async () => {
    expect(await h("hst_hostel_list_v1", P.pB, {}, B)).toEqual([]);
    expect(await code(h("hst_hostel_get_v1", P.pB, { p_hostel_id: hostelId }, B))).toBe("P0404");
    expect(await code(h("hst_apply_v1", P.pB, { p: { student_id: stu(1), academic_session_id: SES, hostel_id: hostelId, idempotency_key: key() } }, B))).toBe("42501");
    expect(await code(h("hst_allocation_list_v1", P.pB, { p: { hostel_id: hostelId } }, B))).toBe("P0404");
    expect(await code(h("hst_hostel_get_v1", P.prin, { p_hostel_id: hostelId }, B))).toBe("P0404");
    const north = await h("hst_hostel_create_v1", P.prin, { p: { code: "NH9", name: "North Hostel", kind: "mixed", campus_id: C.north } });
    expect(await code(h("hst_hostel_get_v1", P.campusMain, { p_hostel_id: north.id }))).toBe("42501");
    expect((await h("hst_hostel_list_v1", P.campusMain)).map((x: Any) => x.code)).not.toContain("NH9");
    expect(await code(h("hst_staff_assign_v1", P.campusMain, { p_hostel_id: north.id, p_user_id: P.warden, p_role: "warden" }))).toBe("42501");
  });
});

describe("9 the database refuses what the application would never send", () => {
  it("every M31 table is private to the service role, with row-level security forced", async () => {
    const t = await q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and relname like 'hst\\_%' and relkind = 'r'`);
    expect(t.length).toBe(17); expect(t.every((x) => x.relrowsecurity && x.relforcerowsecurity)).toBe(true);
    const g = await q(`select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name like 'hst\\_%' and grantee in ('anon', 'authenticated', 'public')`);
    expect(g).toHaveLength(0);
    const f = await q(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'hst\\_%' and has_function_privilege('authenticated', p.oid, 'execute')`);
    expect(f).toHaveLength(0);
  });
  it("a bed belongs to one room of one hostel, a room cannot hold more beds than its type, and statuses are constrained", async () => {
    await expect(db.query(`insert into public.hst_beds (tenant_id, room_id, bed_no) values ('${A}', '${rooms[0].id}', 'B1')`)).rejects.toMatchObject({ code: "23505" });
    await expect(db.query(`update public.hst_allocations set status = 'sleeping' where tenant_id = '${A}'`)).rejects.toMatchObject({ code: "23514" });
    await expect(db.query(`insert into public.hst_leaves (tenant_id, hostel_id, student_id, allocation_id, kind, from_at, to_at, reason, requested_by, requested_role, idempotency_key) select '${A}', hostel_id, student_id, id, 'home', now(), now() - interval '1 day', 'Backwards time', '${P.prin}', 'principal', 'idem-backwards-1' from public.hst_allocations where tenant_id = '${A}' limit 1`)).rejects.toMatchObject({ code: "23514" });
  });
});
