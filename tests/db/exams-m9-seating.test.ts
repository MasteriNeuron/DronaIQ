import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { createExamSeatingService } from "@/lib/modules/exams/seating";
import type { LedgerDb } from "@/lib/modules/exams/ledger";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = { principal: "10000000-0000-4000-8000-0000000000a1", principalB: "10000000-0000-4000-8000-0000000000b1", t1: "10000000-0000-4000-8000-0000000000d1",
  t2: "10000000-0000-4000-8000-0000000000d2", stu1: "10000000-0000-4000-8000-0000000000e1", stu2: "10000000-0000-4000-8000-0000000000e2" };

let db: PGlite;
const rpc = (): Rpc => pgliteRpc(db);
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const fc = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } throw new Error("expected failure"); };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(rpc(), fn, args);
const ins = async (sql: string, p: unknown[]) => (await one<{ id: string }>(sql, p)).id;
const at = (d: number, h: number, m = 0) => `2026-09-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+05:30`;

interface Org { t: string; cls: string; session: string; secA: string; secB: string; term: string; sched: string[]; ses: string[]; stu: string[]; staff: string[] }
let A: Org, B: Org;
const V = (o: Org, code: string, cap: number, extra: Record<string, unknown> = {}) =>
  R<{ venue_id: string }>("upsert_exam_venue", { p_tenant_id: o.t, p_actor_user_id: U.principal, p_code: code, p_name: `Hall ${code}`, p_capacity: cap, ...extra }).then((r) => r.venue_id);
const room = (o: Org, ses: string, venue: string) => R("assign_exam_room", { p_tenant_id: o.t, p_session_id: ses, p_venue_id: venue, p_actor_user_id: U.principal });

async function seed(t: string, tag: string): Promise<Org> {
  const session = await ins(`insert into public.academic_sessions (tenant_id, name, starts_on, ends_on) values ($1,'2026-27','2026-04-01','2027-03-31') returning id`, [t]);
  const cls = await ins(`insert into public.classes (tenant_id, name, code) values ($1,'Class 8','C8') returning id`, [t]);
  const secA = await ins(`insert into public.sections (tenant_id, class_id, name) values ($1,$2,'A') returning id`, [t, cls]);
  const secB = await ins(`insert into public.sections (tenant_id, class_id, name) values ($1,$2,'B') returning id`, [t, cls]);
  const term = await ins(`insert into public.exam_terms (tenant_id, academic_session_id, name, term_code, status, starts_on, ends_on) values ($1,$2,'HY','HY','scheduled','2026-09-14','2026-09-30') returning id`, [t, session]);
  const sched: string[] = [], ses: string[] = [];
  for (const [i, code] of ["MAT", "SCI", "ENG"].entries()) {
    const sub = await ins(`insert into public.subjects (tenant_id, name, code) values ($1,$2,$2) returning id`, [t, code]);
    const sc = await ins(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ($1,$2,$3,$4) returning id`, [t, term, cls, sub]);
    sched.push(sc);
    ses.push((await R<{ session_id: string }>("create_exam_session", { p_tenant_id: t, p_schedule_id: sc, p_actor_user_id: U.principal, p_starts_at: at(14 + i * 2, 9), p_ends_at: at(14 + i * 2, 12) })).session_id);
  }
  const stu: string[] = [];
  for (let i = 1; i <= 8; i++) {
    const s = await ins(`insert into public.students (tenant_id, admission_no, full_name, class_label) values ($1,$2,$3,'8') returning id`, [t, `${tag}${i}`, `S${tag}${i}`]);
    await db.query(`insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, roll_no) values ($1,$2,$3,$4,$5,$6)`, [t, s, session, cls, i <= 5 ? secA : secB, i]);
    stu.push(s);
  }
  const staff: string[] = [];
  for (let i = 1; i <= 4; i++) staff.push(await ins(`insert into public.staff_profiles (tenant_id, employee_code, full_name) values ($1,$2,$3) returning id`, [t, `${tag}E${i}`, `Staff ${i}`]));
  return { t, cls, session, secA, secB, term, sched, ses, stu, staff };
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${TA}', '${U.principal}', 'principal', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active'),
      ('${TA}', '${U.t1}', 'teacher', 'active'), ('${TA}', '${U.t2}', 'teacher', 'active'), ('${TA}', '${U.stu1}', 'student', 'active'), ('${TA}', '${U.stu2}', 'student', 'active');
  `);
  A = await seed(TA, "A"); B = await seed(TB, "B");
  await db.query(`update public.staff_profiles set user_id=$1 where id=$2`, [U.t1, A.staff[0]]);
  await db.query(`update public.students set user_id=$1 where id=$2`, [U.stu1, A.stu[0]]);
  await db.query(`update public.students set user_id=$1 where id=$2`, [U.stu2, A.stu[1]]);
  for (const s of A.ses) await R("allocate_exam_candidates", { p_tenant_id: A.t, p_session_id: s, p_actor_user_id: U.principal });
}, 180_000);

describe("venues and rooms", () => {
  it("validates venue capacity and accessible seats", async () => {
    await expect(q(`insert into public.exam_venues (tenant_id, code, name, capacity, accessible_seats) values ($1,'X','X',10,11)`, [A.t])).rejects.toMatchObject({ code: "23514" });
    await expect(q(`insert into public.exam_venues (tenant_id, code, name, capacity) values ($1,'Y','Y',0)`, [A.t])).rejects.toMatchObject({ code: "23514" });
  });
  it("assigns a room once (replay-safe) and refuses the same room for an overlapping sitting", async () => {
    const hall = await V(A, "H1", 4, { p_seat_columns: 2, p_accessible_seats: 1 });
    expect(await room(A, A.ses[0]!, hall)).toMatchObject({ status: "applied", replayed: false });
    expect(await room(A, A.ses[0]!, hall)).toMatchObject({ replayed: true });
    const spare = (await R<{ session_id: string }>("create_exam_session", { p_tenant_id: A.t, p_schedule_id: A.sched[0], p_actor_user_id: U.principal, p_starts_at: at(14, 10), p_ends_at: at(14, 13), p_batch_label: "spare" })).session_id;
    expect((await room(A, spare, hall)).status).toBe("rejected");
    await expect(q(`insert into public.exam_session_rooms (tenant_id, session_id, venue_id, assigned_by) values ($1,$2,$3,$4)`, [A.t, spare, hall, U.principal])).rejects.toMatchObject({ code: "P0409" });
  });
  it("reports capacity exceeded in the conflict check", async () => {
    const c = await R<{ capacity: { candidates: number; seats: number; exceeded: boolean } }>("check_exam_session_conflicts", { p_tenant_id: A.t, p_session_id: A.ses[0] });
    expect(c.capacity).toEqual({ candidates: 8, seats: 4, exceeded: true });
  });
  it("a room that is too small blocks seating and writes nothing", async () => {
    expect(await fc(R("generate_exam_seating_plan", { p_tenant_id: A.t, p_session_id: A.ses[0], p_actor_user_id: U.principal }))).toBe("P0422");
    expect((await one<{ n: number }>(`select count(*)::int n from public.exam_seating_plans where session_id=$1`, [A.ses[0]])).n).toBe(0);
  });
  it("needs a room before a plan can be generated", async () => {
    expect(await fc(R("generate_exam_seating_plan", { p_tenant_id: A.t, p_session_id: A.ses[1], p_actor_user_id: U.principal }))).toBe("P0422");
  });
});

describe("deterministic seating", () => {
  let plan: string, hall1: string, hall2: string;
  beforeAll(async () => {
    hall1 = (await one<{ id: string }>(`select id from public.exam_venues where tenant_id=$1 and code='H1'`, [A.t])).id;
    hall2 = await V(A, "H2", 6, { p_seat_columns: 3, p_accessible_seats: 2 });
    await room(A, A.ses[0]!, hall2);
  });
  it("seats every candidate exactly once, within capacity, in documented order", async () => {
    const r = await R<{ plan_id: string; seated: number; version: number }>("generate_exam_seating_plan", { p_tenant_id: A.t, p_session_id: A.ses[0], p_actor_user_id: U.principal });
    plan = r.plan_id;
    expect([r.seated, r.version]).toEqual([8, 1]);
    const seats = await q<{ venue_id: string; seat_no: number; student_id: string }>(`select venue_id, seat_no, student_id from public.exam_seat_allocations where plan_id=$1`, [plan]);
    expect(new Set(seats.map((s) => s.student_id)).size).toBe(8);
    expect(new Set(seats.map((s) => `${s.venue_id}:${s.seat_no}`)).size).toBe(8);
    expect(seats.filter((s) => s.venue_id === hall1).length).toBe(4);                      // rooms fill in code order: H1 first
    const first = await one<{ student_id: string }>(`select student_id from public.exam_seat_allocations where plan_id=$1 and venue_id=$2 and seat_no=1`, [plan, hall1]);
    expect(first.student_id).toBe(A.stu[0]);                                              // section A roll 1 is first
  });
  it("derives row and column from the room layout", async () => {
    const s = await one<{ seat_row: number; seat_col: number }>(`select seat_row, seat_col from public.exam_seat_allocations where plan_id=$1 and venue_id=$2 and seat_no=3`, [plan, hall1]);
    expect([s.seat_row, s.seat_col]).toEqual([2, 1]);                                      // 2 columns: seat 3 is row 2, column 1
  });
  it("is reproducible: verification passes and a second run gives identical seats", async () => {
    expect(await R("verify_exam_seating_plan", { p_tenant_id: A.t, p_plan_id: plan })).toMatchObject({ reproducible: true, mismatches: 0, snapshot_intact: true });
    const again = await R<{ plan_id: string; input_sha256: string }>("generate_exam_seating_plan", { p_tenant_id: A.t, p_session_id: A.ses[0], p_actor_user_id: U.principal });
    expect(again.input_sha256).toBe((await one<{ input_sha256: string }>(`select input_sha256 from public.exam_seating_plans where id=$1`, [plan])).input_sha256);
    const dump = async (p: string) => (await q<{ student_id: string; venue_id: string; seat_no: number }>(`select student_id, venue_id, seat_no from public.exam_seat_allocations where plan_id=$1 order by student_id`, [p])).map((r) => `${r.student_id}/${r.venue_id}/${r.seat_no}`);
    expect(await dump(again.plan_id)).toEqual(await dump(plan));
    expect((await one<{ status: string }>(`select status from public.exam_seating_plans where id=$1`, [plan])).status).toBe("superseded");
    plan = again.plan_id;
  });
  it("tampering with the stored snapshot is detected", async () => {
    const copy = await ins(`insert into public.exam_seating_plans (tenant_id, session_id, version, strategy, input_snapshot_json, input_sha256, candidate_count, generated_by)
      select tenant_id, session_id, 99, strategy, input_snapshot_json || '{"x":1}'::jsonb, input_sha256, candidate_count, generated_by from public.exam_seating_plans where id=$1 returning id`, [plan]);
    expect((await R<{ snapshot_intact: boolean }>("verify_exam_seating_plan", { p_tenant_id: A.t, p_plan_id: copy })).snapshot_intact).toBe(false);
    await db.query(`delete from public.exam_seating_plans where id=$1`, [copy]);
  });
  it("alternate_section interleaves sections so neighbours differ", async () => {
    const r = await R<{ plan_id: string }>("generate_exam_seating_plan", { p_tenant_id: A.t, p_session_id: A.ses[0], p_actor_user_id: U.principal, p_strategy: "alternate_section" });
    const rows = await q<{ name: string }>(`select sc.name from public.exam_seat_allocations a join public.exam_session_candidates c on c.session_id=a.session_id and c.student_id=a.student_id
      join public.sections sc on sc.id=c.section_id where a.plan_id=$1 and a.venue_id=$2 order by a.seat_no`, [r.plan_id, hall1]);
    expect(rows.map((x) => x.name)).toEqual(["A", "B", "A", "B"]);
    plan = r.plan_id;
  });
  it("approved accessible-seat needs land on accessible seats, and the database refuses a manual move off them", async () => {
    await R("record_exam_seating_need", { p_tenant_id: A.t, p_actor_user_id: U.principal, p_student_id: A.stu[7], p_need_kind: "accessible_seat", p_source_ref: "SPED-2026-014" });
    plan = (await R<{ plan_id: string }>("generate_exam_seating_plan", { p_tenant_id: A.t, p_session_id: A.ses[0], p_actor_user_id: U.principal })).plan_id;
    const s = await one<{ venue_id: string; seat_no: number; reason: string }>(`select venue_id, seat_no, reason from public.exam_seat_allocations where plan_id=$1 and student_id=$2`, [plan, A.stu[7]]);
    expect([s.venue_id, s.seat_no]).toEqual([hall1, 1]);                                   // H1 has one accessible seat: seat 1
    expect(s.reason).toMatch(/accessible/);
    expect(await fc(R("override_exam_seat", { p_tenant_id: A.t, p_plan_id: plan, p_student_id: A.stu[7], p_venue_id: hall2, p_seat_no: 6, p_actor_user_id: U.principal, p_reason: "Wants a window seat" }))).toBe("P0409");
  });
  it("fails clearly when approved needs outnumber accessible seats", async () => {
    // H1 provides 1 and H2 provides 2 accessible seats: 3 needs fit, a 4th does not
    for (const [i, ref] of [[6, "SPED-2026-015"], [5, "SPED-2026-016"]] as const) await R("record_exam_seating_need", { p_tenant_id: A.t, p_actor_user_id: U.principal, p_student_id: A.stu[i], p_need_kind: "accessible_seat", p_source_ref: ref });
    const ok = await R<{ seated: number }>("generate_exam_seating_plan", { p_tenant_id: A.t, p_session_id: A.ses[0], p_actor_user_id: U.principal });
    expect(ok.seated).toBe(8);
    await R("record_exam_seating_need", { p_tenant_id: A.t, p_actor_user_id: U.principal, p_student_id: A.stu[4], p_need_kind: "accessible_seat", p_source_ref: "SPED-2026-017" });
    expect(await fc(R("generate_exam_seating_plan", { p_tenant_id: A.t, p_session_id: A.ses[0], p_actor_user_id: U.principal }))).toBe("P0422");
    await db.query(`delete from public.exam_seating_needs where tenant_id=$1 and source_ref in ('SPED-2026-015','SPED-2026-016','SPED-2026-017')`, [A.t]);
    plan = (await R<{ plan_id: string }>("generate_exam_seating_plan", { p_tenant_id: A.t, p_session_id: A.ses[0], p_actor_user_id: U.principal })).plan_id;
  });
  it("needs must carry an approved accommodation reference", async () => {
    expect(await fc(R("record_exam_seating_need", { p_tenant_id: A.t, p_actor_user_id: U.principal, p_student_id: A.stu[2], p_need_kind: "accessible_seat", p_source_ref: "" }))).toBe("22023");
  });
  it("a manual override needs a reason, takes only empty seats, and is recorded append-only", async () => {
    const base = { p_tenant_id: A.t, p_plan_id: plan, p_student_id: A.stu[2], p_actor_user_id: U.principal };
    expect(await fc(R("override_exam_seat", { ...base, p_venue_id: hall2, p_seat_no: 6, p_reason: "x" }))).toBe("22023");
    const taken = await one<{ venue_id: string; seat_no: number }>(`select venue_id, seat_no from public.exam_seat_allocations where plan_id=$1 and student_id=$2`, [plan, A.stu[0]]);
    expect((await R<{ status: string }>("override_exam_seat", { ...base, p_venue_id: taken.venue_id, p_seat_no: taken.seat_no, p_reason: "Wants that seat" })).status).toBe("rejected");
    expect(await fc(R("override_exam_seat", { ...base, p_venue_id: hall1, p_seat_no: 5, p_reason: "Beyond capacity" }))).toBe("P0409");
    const free = await q<{ venue_id: string; n: number }>(`select v.id as venue_id, g.n from public.exam_venues v cross join lateral generate_series(1, v.capacity) g(n)
      where v.tenant_id=$1 and v.id=$2 and not exists (select 1 from public.exam_seat_allocations a where a.plan_id=$3 and a.venue_id=v.id and a.seat_no=g.n) order by g.n`, [A.t, hall2, plan]);
    const target = free.find((f) => f.n > 2)!;
    expect((await R<{ status: string }>("override_exam_seat", { ...base, p_venue_id: target.venue_id, p_seat_no: target.n, p_reason: "Closer to the door, doctor's note" })).status).toBe("applied");
    expect(await one(`select source, override_reason from public.exam_seat_allocations where plan_id=$1 and student_id=$2`, [plan, A.stu[2]])).toMatchObject({ source: "manual", override_reason: "Closer to the door, doctor's note" });
    expect((await q(`select 1 from public.exam_seat_overrides where plan_id=$1`, [plan])).length).toBe(1);
    expect(await denied(db.query(`delete from public.exam_seat_overrides where plan_id=$1`, [plan]))).toBe("P0414");
    expect(await R("verify_exam_seating_plan", { p_tenant_id: A.t, p_plan_id: plan })).toMatchObject({ reproducible: true, manual_overrides: 1 });
  });
  it("the database refuses duplicate seats, duplicate candidates and seats beyond capacity", async () => {
    const a = await one<{ venue_id: string; seat_no: number; student_id: string }>(`select venue_id, seat_no, student_id from public.exam_seat_allocations where plan_id=$1 and student_id<>$2 and seat_no>2 limit 1`, [plan, A.stu[7]]);
    const ins2 = (student: string, venue: string, seat: number) => q(`insert into public.exam_seat_allocations (tenant_id, plan_id, session_id, venue_id, student_id, seat_no, seat_row, seat_col, reason) values ($1,$2,$3,$4,$5,$6,0,0,'t')`, [A.t, plan, A.ses[0], venue, student, seat]);
    await expect(ins2(A.stu[3]!, a.venue_id, a.seat_no)).rejects.toMatchObject({ code: "23505" });   // seat already held
    await expect(ins2(a.student_id, hall1, 2)).rejects.toMatchObject({ code: "23505" });             // candidate already seated
    await expect(ins2(A.stu[3]!, hall1, 9)).rejects.toMatchObject({ code: "P0409" });                // beyond capacity
  });
  it("publishes a complete plan; students then see only their own seat", async () => {
    expect((await R<{ status: string }>("publish_exam_seating_plan", { p_tenant_id: A.t, p_plan_id: plan, p_actor_user_id: U.principal })).status).toBe("published");
    expect((await R<{ replayed: boolean }>("publish_exam_seating_plan", { p_tenant_id: A.t, p_plan_id: plan, p_actor_user_id: U.principal })).replayed).toBe(true);
    const seesAs = async (u: string) => (await as(db, { role: "authenticated", userId: u }, () => db.query<{ student_id: string }>(`select student_id from public.exam_seat_allocations where plan_id='${plan}'`))).rows.map((r) => r.student_id);
    expect(await seesAs(U.stu1)).toEqual([A.stu[0]]);
    expect(await seesAs(U.stu2)).toEqual([A.stu[1]]);
    expect((await seesAs(U.principal)).length).toBe(8);
    expect(await seesAs(U.t2)).toEqual([]);
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='examination.seating.published'`, [A.t])).length).toBe(1);
  });
  it("a later override on a published plan emits a change event", async () => {
    const free = await one<{ n: number }>(`select g.n from generate_series(3, 6) g(n) where not exists (select 1 from public.exam_seat_allocations a where a.plan_id=$1 and a.venue_id=$2 and a.seat_no=g.n) limit 1`, [plan, hall2]);
    await R("override_exam_seat", { p_tenant_id: A.t, p_plan_id: plan, p_student_id: A.stu[3], p_venue_id: hall2, p_seat_no: free.n, p_actor_user_id: U.principal, p_reason: "Swapped to avoid a neighbour clash" });
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='examination.seating.changed'`, [A.t])).length).toBe(1);
  });
});

describe("invigilation", () => {
  let hall1: string, hall2: string;
  const asg = (ses: string, venue: string, staff: string, role = "invigilator") => R<{ status: string; duty_id?: string; problems?: { code: string }[] }>("assign_exam_invigilator",
    { p_tenant_id: A.t, p_session_id: ses, p_venue_id: venue, p_staff_id: staff, p_actor_user_id: U.principal, p_role: role });
  beforeAll(async () => {
    hall1 = (await one<{ id: string }>(`select id from public.exam_venues where tenant_id=$1 and code='H1'`, [A.t])).id;
    hall2 = (await one<{ id: string }>(`select id from public.exam_venues where tenant_id=$1 and code='H2'`, [A.t])).id;
  });
  it("assigns an eligible invigilator, once per session", async () => {
    expect((await asg(A.ses[0]!, hall1, A.staff[0]!, "chief")).status).toBe("applied");
    expect((await asg(A.ses[0]!, hall1, A.staff[0]!)).problems![0]!.code).toBe("already_assigned");
  });
  it("refuses an inactive staff member, someone on approved leave, and a room not assigned to the session; a pending leave request does not block", async () => {
    await db.query(`update public.staff_profiles set status='exited' where id=$1`, [A.staff[3]]);
    expect((await asg(A.ses[0]!, hall1, A.staff[3]!)).problems!.map((p) => p.code)).toContain("staff_inactive");
    await db.query(`insert into public.staff_leave_requests (tenant_id, academic_session_id, staff_id, leave_type, starts_on, ends_on, total_days, reason, status) values ($1,$2,$3,'cl','2026-09-14','2026-09-14',1,'family','approved')`, [A.t, A.session, A.staff[1]]);
    expect((await asg(A.ses[0]!, hall1, A.staff[1]!)).problems!.map((p) => p.code)).toContain("on_approved_leave");
    await db.query(`insert into public.staff_leave_requests (tenant_id, academic_session_id, staff_id, leave_type, starts_on, ends_on, total_days, reason, status) values ($1,$2,$3,'cl','2026-09-14','2026-09-14',1,'pending one','pending')`, [A.t, A.session, A.staff[2]]);
    expect((await asg(A.ses[0]!, hall1, A.staff[2]!)).status).toBe("applied");
    expect(await fc(asg(A.ses[1]!, hall1, A.staff[1]!))).toBe("P0409");                       // hall1 is not assigned to session 1
  });
  it("refuses an overlapping duty (including the reporting buffer) while allowing other days", async () => {
    await room(A, A.ses[1]!, hall1);                                                           // session 1 is on 16 Sep
    expect((await asg(A.ses[1]!, hall1, A.staff[0]!)).status).toBe("applied");
    const spare = (await R<{ session_id: string }>("create_exam_session", { p_tenant_id: A.t, p_schedule_id: A.sched[2], p_actor_user_id: U.principal, p_starts_at: at(16, 12, 20), p_ends_at: at(16, 15, 20), p_batch_label: "afternoon" })).session_id;
    await R("assign_exam_room", { p_tenant_id: A.t, p_session_id: spare, p_venue_id: hall2, p_actor_user_id: U.principal });
    expect((await asg(spare, hall2, A.staff[0]!)).problems!.map((p) => p.code)).toContain("duty_conflict");   // 12:20 is inside the 15-minute post-duty buffer of the 09:00-12:00 duty
    await expect(q(`insert into public.exam_invigilation_duties (tenant_id, session_id, venue_id, staff_id, assigned_by) values ($1,$2,$3,$4,$5)`, [A.t, spare, hall2, A.staff[0], U.principal])).rejects.toMatchObject({ code: "P0409" });
  });
  it("enforces a configurable workload limit", async () => {
    await db.query(`update public.exam_terms set max_duties_per_staff=2 where id=$1`, [A.term]);
    const spare = (await one<{ id: string }>(`select id from public.exam_sessions where tenant_id=$1 and batch_label='afternoon'`, [A.t])).id;
    await room(A, A.ses[2]!, hall2);
    const r = await asg(A.ses[2]!, hall2, A.staff[0]!);
    expect(r.problems!.map((p) => p.code)).toContain("workload_limit");                        // staff 0 already holds 2 duties in this term
    expect(spare).toBeTruthy();
    await db.query(`update public.exam_terms set max_duties_per_staff=null where id=$1`, [A.term]);
  });
  it("only the invigilator can confirm their duty; management can act on their behalf (audited)", async () => {
    const duty = (await one<{ id: string }>(`select id from public.exam_invigilation_duties where tenant_id=$1 and staff_id=$2 and session_id=$3`, [A.t, A.staff[0], A.ses[0]])).id;
    expect(await fc(R("respond_exam_duty", { p_tenant_id: A.t, p_duty_id: duty, p_actor_user_id: U.t2, p_response: "confirm" }))).toBe("42501");
    expect((await R<{ status: string }>("respond_exam_duty", { p_tenant_id: A.t, p_duty_id: duty, p_actor_user_id: U.t1, p_response: "confirm" })).status).toBe("confirmed");
    const dutyB = (await one<{ id: string }>(`select id from public.exam_invigilation_duties where tenant_id=$1 and staff_id=$2 and session_id=$3`, [A.t, A.staff[2], A.ses[0]])).id;
    expect((await R<{ status: string }>("respond_exam_duty", { p_tenant_id: A.t, p_duty_id: dutyB, p_actor_user_id: U.principal, p_response: "confirm", p_as_manager: true })).status).toBe("confirmed");
    const cov = await R<{ venue_id: string; assigned: number; confirmed: number }[]>("exam_invigilation_coverage", { p_tenant_id: A.t, p_session_id: A.ses[0] });
    expect(cov.find((c) => c.venue_id === hall1)).toMatchObject({ assigned: 2, confirmed: 2 });
  });
  it("declining needs a reason; replacement keeps the old duty, links the new one and re-checks eligibility", async () => {
    const dutyB = (await one<{ id: string }>(`select id from public.exam_invigilation_duties where tenant_id=$1 and staff_id=$2 and session_id=$3`, [A.t, A.staff[2], A.ses[0]])).id;
    expect(await fc(R("respond_exam_duty", { p_tenant_id: A.t, p_duty_id: dutyB, p_actor_user_id: U.principal, p_response: "decline", p_as_manager: true }))).toBe("22023");
    expect((await R<{ status: string }>("replace_exam_invigilator", { p_tenant_id: A.t, p_duty_id: dutyB, p_new_staff_id: A.staff[3], p_actor_user_id: U.principal, p_reason: "Sick on the day" })).status).toBe("rejected");   // staff 3 is inactive
    await db.query(`update public.staff_profiles set status='active' where id=$1`, [A.staff[3]]);
    const ok = await R<{ status: string; new_duty_id: string }>("replace_exam_invigilator", { p_tenant_id: A.t, p_duty_id: dutyB, p_new_staff_id: A.staff[3], p_actor_user_id: U.principal, p_reason: "Sick on the day" });
    expect(ok.status).toBe("applied");
    expect(await one(`select status, status_reason from public.exam_invigilation_duties where id=$1`, [dutyB])).toMatchObject({ status: "replaced", status_reason: "Sick on the day" });
    expect((await one<{ replaces_duty_id: string }>(`select replaces_duty_id from public.exam_invigilation_duties where id=$1`, [ok.new_duty_id])).replaces_duty_id).toBe(dutyB);
    expect(await fc(R("replace_exam_invigilator", { p_tenant_id: A.t, p_duty_id: dutyB, p_new_staff_id: A.staff[1], p_actor_user_id: U.principal, p_reason: "Again" }))).toBe("P0409");
  });
  it("a reschedule that would clash on rooms is rejected", async () => {
    const spare = await one<{ id: string; version: number }>(`select id, version from public.exam_sessions where tenant_id=$1 and batch_label='afternoon'`, [A.t]);
    const r = await R<{ status: string; conflicts: { room_conflicts: unknown[] } }>("reschedule_exam_session",
      { p_tenant_id: A.t, p_session_id: spare.id, p_actor_user_id: U.principal, p_starts_at: at(18, 9), p_ends_at: at(18, 12), p_reason: "Try the morning", p_expected_version: spare.version });
    expect(r.status).toBe("rejected");                                                         // hall2 is held by session 2 (18 Sep, 09:00-12:00)
    expect(r.conflicts.room_conflicts.length).toBeGreaterThan(0);
  });
  it("removing a room that still has seats or invigilators is refused", async () => {
    expect(await fc(R("remove_exam_room", { p_tenant_id: A.t, p_session_id: A.ses[0], p_venue_id: hall1, p_actor_user_id: U.principal, p_reason: "Room flooded" }))).toBe("P0409");
  });
});

describe("service authorisation, RLS and tenant isolation", () => {
  const svc = () => createExamSeatingService({ rpc: rpc().rpc, from: () => { throw new Error("unused"); } } as unknown as LedgerDb);
  const st = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof ApiError) return `${e.status}:${e.code}`; if (e instanceof Error && e.name === "ZodError") return "invalid"; throw e; } return "ok"; };
  it("separates exam management, invigilation management and invigilators", async () => {
    const mk = (role: string) => ({ tenantId: A.t, userId: U.t1, role });
    for (const role of ["teacher", "parent", "student", "accountant", "nobody"]) {
      expect(await st(svc().upsertVenue(mk(role), { code: "Z1", name: "Z", capacity: 10 })), role).toBe("403:forbidden");
      expect(await st(svc().generatePlan(mk(role), A.ses[0]!, {})), role).toBe("403:forbidden");
    }
    expect(await st(svc().assignInvigilator(mk("teacher"), A.ses[0]!, { venue_id: A.ses[0], staff_id: A.ses[0] }))).toBe("403:forbidden");
    expect(await st(svc().respondDuty(mk("parent"), A.ses[0]!, { response: "confirm" }))).toBe("403:forbidden");
    expect(await st(svc().respondDuty(mk("teacher"), A.ses[0]!, { response: "confirm", on_behalf: true }))).toBe("403:forbidden");
    expect(await st(svc().upsertVenue(mk("admin_staff"), { code: "Z2", name: "Z", capacity: 10, accessible_seats: 11 }))).not.toBe("ok");
    expect(await st(svc().upsertVenue(mk("admin_staff"), { code: "Z2", name: "Z", capacity: 10 }))).toBe("ok");
  });
  it("new tables enable AND force RLS and deny every client write", async () => {
    for (const t of ["exam_venues", "exam_session_rooms", "exam_seating_needs", "exam_seating_plans", "exam_seat_allocations", "exam_seat_overrides", "exam_invigilation_duties"]) {
      expect(await one(`select relrowsecurity, relforcerowsecurity from pg_class where oid='public.${t}'::regclass`), t).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
      expect(await denied(as(db, { role: "authenticated", userId: U.principal }, () => db.query(`delete from public.${t}`))), t).toBe("42501");
    }
  });
  it("accommodation needs are admin-only; other tenants see nothing; an invigilator sees only their own duties", async () => {
    const n = async (u: string, t: string) => (await as(db, { role: "authenticated", userId: u }, () => db.query<{ n: number }>(`select count(*)::int n from public.${t}`))).rows[0]!.n;
    expect(await n(U.principal, "exam_seating_needs")).toBeGreaterThan(0);
    for (const u of [U.t1, U.stu1, U.principalB]) expect(await n(u, "exam_seating_needs"), u).toBe(0);
    for (const t of ["exam_venues", "exam_session_rooms", "exam_invigilation_duties"]) expect(await n(U.principalB, t), t).toBe(0);
    const mine = await n(U.t1, "exam_invigilation_duties");
    expect(mine).toBeGreaterThan(0);
    expect(mine).toBeLessThan(await n(U.principal, "exam_invigilation_duties"));
  });
  it("cannot reach another tenant's sessions or venues through the functions", async () => {
    const vb = await V(B, "BH", 5);
    expect(await fc(room(B, A.ses[0]!, vb))).toBe("P0404");
    expect(await fc(R("generate_exam_seating_plan", { p_tenant_id: B.t, p_session_id: A.ses[0], p_actor_user_id: U.principalB }))).toBe("P0404");
    expect(await fc(R("assign_exam_room", { p_tenant_id: A.t, p_session_id: A.ses[2], p_venue_id: vb, p_actor_user_id: U.principal }))).toBe("P0404");
  });
});
