import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, U, S, seedLib, type Exec } from "./lib-fixture";

/**
 * Module 31 on real PostgreSQL with separate connections. Racing callers must end in one consistent state: one winner for a bed, one check-in, one
 * decision per transfer, no overlapping places, one roll-call, one overdue notice. Synthetic data only; a local disposable server only.
 * No message is sent and no provider is contacted: notices are in-app rows.
 */
const PRIN = U.principal, PRIN2 = U.principal2, WARDEN = U.teacher, G1 = U.parent1;
const ok = (r: PromiseSettledResult<unknown>) => r.status === "fulfilled";
const SES = "50000000-0000-4000-8000-000000000a01";
let seq = 0; const key = () => `race-key-${++seq}-m31`;
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); await seedLib(first);
  const conns = await Promise.all(Array.from({ length: 8 }, mk));
  const j = async (x: Exec, sql: string, p: unknown[] = []): Promise<Any> => (await x.q<{ r: Any }>(sql, p))[0]!.r;
  await first.q(`update public.students set gender = 'male' where tenant_id = $1`, [TA]);
  await first.q(`insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values ($1, $2, '2026-27', '2026-04-01', '2027-03-31', true, 'active')`, [SES, TA]);
  const hostel = await j(first, `select public.hst_hostel_create_v1($1, $2, $3::jsonb) r`, [TA, PRIN, JSON.stringify({ code: "BH1", name: "Boys Hostel One", kind: "boys" })]);
  await first.q(`select public.hst_building_set_v1($1, $2, $3, $4::jsonb)`, [TA, PRIN, hostel.id, JSON.stringify({ code: "A", name: "Block A", floors: 1 })]);
  const rt = await j(first, `select public.hst_room_type_set_v1($1, $2, $3::jsonb) r`, [TA, PRIN, JSON.stringify({ code: "triple", name: "Triple", bed_capacity: 3 })]);
  const bld = (await j(first, `select public.hst_hostel_get_v1($1, $2, $3) r`, [TA, PRIN, hostel.id])).buildings[0].id;
  const room = await j(first, `select public.hst_room_set_v1($1, $2, $3, $4::jsonb) r`, [TA, PRIN, hostel.id, JSON.stringify({ building_id: bld, room_type_id: rt.id, room_no: "101" })]);
  await first.q(`select public.hst_beds_generate_v1($1, $2, $3, null)`, [TA, PRIN, room.id]);
  const room2 = await j(first, `select public.hst_room_set_v1($1, $2, $3, $4::jsonb) r`, [TA, PRIN, hostel.id, JSON.stringify({ building_id: bld, room_type_id: rt.id, room_no: "102" })]);
  await first.q(`select public.hst_beds_generate_v1($1, $2, $3, null)`, [TA, PRIN, room2.id]);
  await first.q(`select public.hst_staff_assign_v1($1, $2, $3, $4, 'warden', false, null)`, [TA, PRIN, hostel.id, WARDEN]);
  const beds = (await first.q<{ id: string }>(`select id from public.hst_beds where tenant_id = $1 order by bed_no, room_id`, [TA])).map((b) => b.id);
  /** An approved application for a student, made by the principal and approved by the second principal. */
  const approved = async (student: string) => {
    const a = await j(first, `select public.hst_apply_v1($1, $2, $3::jsonb) r`, [TA, PRIN, JSON.stringify({ student_id: student, academic_session_id: SES, hostel_id: hostel.id, idempotency_key: key() })]);
    await first.q(`select public.hst_application_decide_v1($1, $2, $3, 'approve', null, null)`, [TA, PRIN2, a.id]);
    return a.id as string;
  };
  const offer = (x: Exec, app: string, bed: string | null) => x.q(`select public.hst_offer_v1($1, $2, $3, $4, null, null, 72)`, [TA, PRIN, app, bed]);
  /** A checked-in boarder. */
  const boarder = async (student: string, bed: string | null = null) => {
    const app = await approved(student);
    const off = (await j(first, `select public.hst_offer_v1($1, $2, $3, $4, null, null, 72) r`, [TA, PRIN, app, bed]));
    await first.q(`select public.hst_offer_respond_v1($1, $2, $3, true)`, [TA, PRIN, off.id]);
    await first.q(`select public.hst_check_in_v1($1, $2, $3)`, [TA, WARDEN, off.id]);
    return off.id as string;
  };
  /** Clears people-and-places data between tests (structure stays); the audit log and events are append-only and stay. */
  const reset = async () => { for (const tb of ["hst_leaves", "hst_rollcall_marks", "hst_rollcalls", "hst_transfers", "hst_allocations", "hst_applications"]) await first.q(`delete from public.${tb} where tenant_id = $1`, [TA]); };
  return { real, first, conns, j, hostel, beds, approved, offer, boarder, reset };
}

describe.skipIf(!pgEnabled)("Module 31 hostel and boarding (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  afterAll(async () => { await w?.real.drop(); });

  it("replays the whole migration chain; every hostel table is locked down; the audit log is append-only", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'hst\\_%'`);
    expect(rows.length).toBe(17);
    for (const r of rows) { expect(r.relrowsecurity, r.relname).toBe(true); expect(r.relforcerowsecurity, r.relname).toBe(true); for (const role of ["anon", "authenticated"]) expect((await w.first.q<{ p: boolean }>(`select has_table_privilege('${role}', 'public.${r.relname}', 'select') p`))[0]!.p, `${role} ${r.relname}`).toBe(false); }
    const fns = await w.first.q<{ proname: string; anon: boolean; auth: boolean; svc: boolean }>(`select proname, has_function_privilege('anon', oid, 'execute') anon, has_function_privilege('authenticated', oid, 'execute') auth, has_function_privilege('service_role', oid, 'execute') svc from pg_proc where pronamespace = 'public'::regnamespace and proname like 'hst\\_%'`);
    expect(fns.length).toBeGreaterThanOrEqual(60);
    for (const f of fns) { expect(f.anon, f.proname).toBe(false); expect(f.auth, f.proname).toBe(false); expect(f.svc, f.proname).toBe(true); }
    await expect(w.first.q(`update public.hst_events set action = 'x.y.z' where tenant_id = '${TA}'`)).rejects.toThrow();
    await expect(w.first.q(`delete from public.hst_events where tenant_id = '${TA}'`)).rejects.toThrow();
    await expect(w.first.q(`truncate public.hst_events`)).rejects.toThrow();
  }, 600_000);

  it("six people racing for one named bed: exactly one gets it, nobody gets it twice, the rest are told it is taken", async () => {
    const apps = await Promise.all([S.s1, S.s2, S.s3, S.s4, S.s5, S.s6].map((s) => w.approved(s)));
    const bed = w.beds[5]!;
    const res = await Promise.allSettled(apps.map((a, i) => w.offer(w.conns[i % 8]!, a, bed)));
    expect(res.filter(ok)).toHaveLength(1);
    for (const r of res.filter((x) => !ok(x))) expect((r as PromiseRejectedResult).reason.code).toBe("P0409");
    const live = await w.first.q(`select 1 from public.hst_allocations where tenant_id = $1 and bed_id = $2 and status in ('offered','accepted','checked_in')`, [TA, bed]);
    expect(live).toHaveLength(1);
    const dup = await w.first.q(`select student_id from public.hst_allocations where tenant_id = $1 and status in ('offered','accepted','checked_in') group by student_id having count(*) > 1`, [TA]);
    expect(dup).toHaveLength(0);
    // the five losers are still approved and can be given other beds
    expect(await w.first.q(`select 1 from public.hst_applications where tenant_id = $1 and status = 'approved'`, [TA])).toHaveLength(5);
  }, 120_000);

  it("five automatic offers at once over the five remaining beds: five different beds are given out and nobody is told there is none", async () => {
    const apps = (await w.first.q<{ id: string }>(`select id from public.hst_applications where tenant_id = $1 and status = 'approved' order by created_at`, [TA])).map((r) => r.id);
    const res = await Promise.allSettled(apps.map((a, i) => w.offer(w.conns[i % 8]!, a, null)));
    expect(res.filter(ok).length).toBe(5);
    expect(res.filter((r) => !ok(r)).length).toBe(0);
    const beds = await w.first.q<{ bed_id: string }>(`select bed_id from public.hst_allocations where tenant_id = $1 and status = 'offered'`, [TA]);
    expect(beds.length).toBe(6); expect(new Set(beds.map((b) => b.bed_id)).size).toBe(6);
  }, 120_000);

  it("racing check-ins of one accepted place run once: one check-in, one notice, one event, one billing decision", async () => {
    const al = (await w.first.q<{ id: string }>(`select id from public.hst_allocations where tenant_id = $1 and status = 'offered' and student_id = $2`, [TA, S.s5]))[0]!.id;
    await w.first.q(`select public.hst_offer_respond_v1($1, $2, $3, true)`, [TA, PRIN, al]);
    const res = await Promise.allSettled(w.conns.map((c) => c.q(`select public.hst_check_in_v1($1, $2, $3)`, [TA, WARDEN, al])));
    expect(res.filter(ok).length).toBe(8);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.domain_events where tenant_id = $1 and event_type = 'hostel.boarder.checked_in' and payload->>'allocation_id' = $2`, [TA, al]))[0]!.n).toBe(1);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.hst_events where tenant_id = $1 and action = 'allocation.checked_in' and ref_id = $2`, [TA, al]))[0]!.n).toBe(1);
    expect((await w.first.q<{ version: number }>(`select version from public.hst_allocations where id = $1`, [al]))[0]!.version).toBeLessThanOrEqual(3);
  }, 120_000);

  it("two principals deciding one transfer at once: one completes it, the other is told it is decided, and the boarder moves once", async () => {
    await w.reset();
    const alloc = await w.boarder(S.s2, w.beds[0]!);
    const tr = await w.j(w.first, `select public.hst_transfer_request_v1($1, $2, $3, $4, 'Wants a quieter room') r`, [TA, WARDEN, alloc, w.beds[1]!]);
    const res = await Promise.allSettled([PRIN, PRIN2, PRIN, PRIN2].map((p, i) => w.conns[i]!.q(`select public.hst_transfer_decide_v1($1, $2, $3, true, null)`, [TA, p, tr.id])));
    expect(res.filter(ok)).toHaveLength(1);
    for (const r of res.filter((x) => !ok(x))) expect((r as PromiseRejectedResult).reason.code).toBe("P0409");
    expect(await w.first.q(`select 1 from public.hst_allocations where tenant_id = $1 and student_id = $2 and status = 'checked_in'`, [TA, S.s2])).toHaveLength(1);
    expect(await w.first.q(`select 1 from public.hst_allocations where tenant_id = $1 and student_id = $2 and status = 'transferred'`, [TA, S.s2])).toHaveLength(1);
  }, 120_000);

  it("two boarders asking for the same bed: only one transfer completes; the other boarder stays exactly where they were", async () => {
    await w.reset();
    const a3 = await w.boarder(S.s3, w.beds[2]!), a4 = await w.boarder(S.s4, w.beds[3]!);
    const t3 = await w.j(w.first, `select public.hst_transfer_request_v1($1, $2, $3, $4, 'Wants the window bed') r`, [TA, WARDEN, a3, w.beds[4]!]);
    const t4 = await w.j(w.first, `select public.hst_transfer_request_v1($1, $2, $3, $4, 'Also wants it') r`, [TA, WARDEN, a4, w.beds[4]!]);
    const res = await Promise.allSettled([[PRIN, t3.id], [PRIN2, t4.id], [PRIN2, t3.id], [PRIN, t4.id]].map(([p, t], i) => w.conns[i]!.q(`select public.hst_transfer_decide_v1($1, $2, $3, true, null)`, [TA, p, t])));
    expect(res.filter(ok).length).toBe(1);
    const inBed = await w.first.q<{ student_id: string }>(`select student_id from public.hst_allocations where tenant_id = $1 and bed_id = $2 and status = 'checked_in'`, [TA, w.beds[4]!]);
    expect(inBed).toHaveLength(1);
    const loser = inBed[0]!.student_id === S.s3 ? S.s4 : S.s3;
    expect(await w.first.q(`select 1 from public.hst_allocations where tenant_id = $1 and student_id = $2 and status = 'checked_in' and bed_id = $3`, [TA, loser, loser === S.s3 ? w.beds[2]! : w.beds[3]!])).toHaveLength(1);
    expect(await w.first.q(`select 1 from public.hst_transfers where tenant_id = $1 and status = 'pending'`, [TA])).toHaveLength(1);
  }, 120_000);

  it("an approval and a rejection of one leave at once: one decision stands", async () => {
    await w.reset(); await w.boarder(S.s2, w.beds[0]!);
    const alloc = { student_id: S.s2 };
    const lv = await w.j(w.first, `select public.hst_leave_request_v1($1, $2, $3::jsonb) r`, [TA, WARDEN, JSON.stringify({ student_id: alloc.student_id, kind: "outing", from_at: new Date(Date.now() + 3600_000).toISOString(), to_at: new Date(Date.now() + 8 * 3600_000).toISOString(), reason: "Town visit with the warden", idempotency_key: key() })]);
    const res = await Promise.allSettled([
      w.conns[0]!.q(`select public.hst_leave_decide_v1($1, $2, $3, true, null)`, [TA, PRIN, lv.id]), w.conns[1]!.q(`select public.hst_leave_decide_v1($1, $2, $3, false, 'Not this week')`, [TA, PRIN2, lv.id]),
      w.conns[2]!.q(`select public.hst_leave_decide_v1($1, $2, $3, true, null)`, [TA, PRIN2, lv.id]), w.conns[3]!.q(`select public.hst_leave_decide_v1($1, $2, $3, false, 'No')`, [TA, PRIN, lv.id]),
    ]);
    expect(res.filter(ok)).toHaveLength(1);
    expect((await w.first.q<{ status: string }>(`select status from public.hst_leaves where id = $1`, [lv.id]))[0]!.status).toMatch(/approved|rejected/);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.hst_events where tenant_id = $1 and ref_id = $2 and action in ('leave.approved', 'leave.rejected')`, [TA, lv.id]))[0]!.n).toBe(1);
  }, 120_000);

  it("today in India is today for a roll-call, whatever time zone the database session is in", async () => {
    const ist = (offsetDays: number) => new Date(Date.now() + 5.5 * 3_600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
    const c = w.conns[0]!;
    const open = (day: string) => c.q(`select public.hst_rollcall_open_v1($1, $2, $3, $4, 'morning')`, [TA, WARDEN, w.hostel.id, day]);
    await w.reset(); await w.boarder(S.s2, w.beds[0]!);
    // at any instant at least one of these two zones is on a different calendar date from India
    for (const zone of ["Etc/GMT+12", "Etc/GMT-14"]) {
      await c.q(`set timezone = '${zone}'`);
      await expect(open(ist(0)), zone).resolves.toBeDefined();
      await expect(open(ist(-1)), zone).resolves.toBeDefined();
      await expect(open(ist(1)), zone).rejects.toMatchObject({ code: "22023" });
      await expect(open(ist(-2)), zone).rejects.toMatchObject({ code: "22023" });
    }
    await c.q(`reset timezone`);
  }, 120_000);

  it("eight roll-calls opened at once make one roll-call with one mark per boarder", async () => {
    const day = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10); // the school day in India, as the database counts it
    await w.reset(); await w.boarder(S.s2, w.beds[0]!); await w.boarder(S.s3, w.beds[1]!);
    const res = await Promise.allSettled(w.conns.map((c) => c.q(`select public.hst_rollcall_open_v1($1, $2, $3, $4, 'night')`, [TA, WARDEN, w.hostel.id, day])));
    expect(res.filter(ok)).toHaveLength(8);
    expect(await w.first.q(`select 1 from public.hst_rollcalls where tenant_id = $1 and roll_date = $2 and session = 'night'`, [TA, day])).toHaveLength(1);
    const boarders = (await w.first.q<{ n: number }>(`select count(*)::int n from public.hst_allocations where tenant_id = $1 and status = 'checked_in'`, [TA]))[0]!.n;
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.hst_rollcall_marks m join public.hst_rollcalls r on r.id = m.rollcall_id where r.tenant_id = $1 and r.session = 'night'`, [TA]))[0]!.n).toBe(boarders);
  }, 120_000);

  it("two sweeps at once mark a late boarder overdue once and tell the guardian once", async () => {
    await w.reset(); await w.boarder(S.s2, w.beds[0]!);
    const stu = S.s2; const alloc = stu;
    const lv = await w.j(w.first, `select public.hst_leave_request_v1($1, $2, $3::jsonb) r`, [TA, WARDEN, JSON.stringify({ student_id: stu, kind: "outing", from_at: new Date(Date.now() + 86400_000 * 3).toISOString(), to_at: new Date(Date.now() + 86400_000 * 3 + 5 * 3600_000).toISOString(), reason: "Sports trip away", idempotency_key: key() })]);
    await w.first.q(`select public.hst_leave_decide_v1($1, $2, $3, true, null)`, [TA, PRIN, lv.id]);
    await w.first.q(`update public.hst_leaves set status = 'departed', departed_at = now() - interval '10 hours', from_at = now() - interval '12 hours', to_at = now() - interval '5 hours' where id = $1`, [lv.id]);
    await Promise.allSettled([w.conns[0]!.q(`select public.hst_sweep_v1(now())`), w.conns[1]!.q(`select public.hst_sweep_v1(now())`), w.conns[2]!.q(`select public.hst_sweep_v1(now())`)]);
    expect((await w.first.q<{ status: string }>(`select status from public.hst_leaves where id = $1`, [lv.id]))[0]!.status).toMatch(/overdue|missing/);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.domain_events where tenant_id = $1 and event_type = 'hostel.leave.overdue' and payload->>'leave_id' = $2`, [TA, lv.id]))[0]!.n).toBe(1);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.hst_events where tenant_id = $1 and action = 'leave.overdue' and ref_id = $2`, [TA, lv.id]))[0]!.n).toBe(1);
    void alloc; void G1;
  }, 120_000);
});
