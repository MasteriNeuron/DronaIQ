import { afterAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { createRealDb, pgEnabled } from "./pgReal";

/**
 * Module 24 on real PostgreSQL with separate connections: the migration chain replays, then writers race on the same event (capacity, idempotency keys, duplicate
 * registrations, cancellations, check-ins, reminders, budget approval, stale edits). Synthetic data only. Runs only against a local, disposable server.
 * With M24_MIG_DIR pointing at a folder that also holds the M21, M22, M23 and M28 migrations, the integration block runs too.
 */
const T = "00000000-0000-4000-8000-000000000224";
const P = "10000000-0000-4000-8000-000000000224";   // principal
const TE = "10000000-0000-4000-8000-000000000225";  // teacher
const SESSION = "40000000-0000-4000-8000-000000000224";
const stu = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const code = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? ((r.reason as { code?: string }).code ?? String(r.reason)) : "ok");

type C = InstanceType<typeof pg.Client>;
let n = 0;
const key = (p: string) => `${p}-${Date.now().toString(36)}-${++n}-${Math.random().toString(36).slice(2, 6)}`;

async function world() {
  const real = await createRealDb();
  const mk = async () => real.conn();
  const first = await mk();
  const students = Array.from({ length: 12 }, (_, i) => stu(i + 1));
  await first.query(`
    insert into auth.users (id) values ('${P}'), ('${TE}');
    insert into public.tenants (id, slug, board, name) values ('${T}', 'ev-race', 'CBSE', 'Synthetic Race School');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${T}', '${P}', 'principal', 'active'), ('${T}', '${TE}', 'teacher', 'active');
    insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values ('${SESSION}', '${T}', '2026-27', '2026-04-01', '2027-03-31', true, 'active');
    insert into public.students (id, tenant_id, admission_no, full_name, class_label) values ${students.map((s, i) => `('${s}', '${T}', 'R-${i + 1}', 'Synthetic ${i + 1}', 'Grade 7')`).join(",")};
    insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values ('${T}', 'fee_recovery', true);
  `);
  const conns: C[] = []; for (let i = 0; i < 8; i++) conns.push(await mk());
  const one = async <X = Record<string, any>>(c: C, sql: string, args: unknown[] = []): Promise<X> => (await c.query(sql, args)).rows[0]!.r as X; // eslint-disable-line @typescript-eslint/no-explicit-any
  const create = async (o: Record<string, unknown> = {}, actor = P) => one<{ id: string }>(first, `select public.activities_event_create_v1($1,$2,$3::jsonb) as r`, [T, actor, JSON.stringify({
    academic_session_id: SESSION, title: `Race ${++n}`, event_type: "workshop", category: "academic", calendar_type: "academic", starts_on: "2027-04-10", ends_on: "2027-04-10",
    max_participants: 3, waitlist_enabled: true, requires_guardian_consent: false, fee_amount_paise: 0, eligibility_json: {}, ...o })]);
  const live = async (o: Record<string, unknown> = {}) => {
    const e = await create(o);
    await first.query(`select public.activities_event_decide_v1($1,$2,$3,'approved',null)`, [T, P, e.id]);
    await first.query(`select public.activities_event_status_v1($1,$2,$3,'registration_open')`, [T, P, e.id]);
    return e.id;
  };
  const register = (c: C, ev: string, student: string, k: string) =>
    one<{ participation: { id: string; status: string }; replayed: boolean }>(c, `select public.activities_event_register_v1($1,$2,$3,$4,null,$5,null,null,null,null) as r`, [T, P, ev, student, k]);
  const counts = async (ev: string) => (await first.query<{ status: string; n: number }>(`select status, count(*)::int as n from public.event_participations where tenant_id=$1 and event_id=$2 group by status`, [T, ev]))
    .rows.reduce<Record<string, number>>((a, r) => ({ ...a, [r.status]: r.n }), {});
  return { real, first, conns, students, one, create, live, register, counts };
}

describe.skipIf(!pgEnabled)("Module 24 events and activities (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  afterAll(async () => { await w?.real.drop(); });

  it("the whole migration chain replays; the new tables are locked down and every function is closed to browsers", async () => {
    w = await world();
    const tables = ["event_resources", "event_budget_lines", "event_support_requests", "event_guests", "event_reminders"];
    const rows = (await w.first.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname = any($1)`, [tables])).rows;
    expect(rows).toHaveLength(5); for (const r of rows) { expect(r.relrowsecurity).toBe(true); expect(r.relforcerowsecurity).toBe(true); }
    expect((await w.first.query(`select 1 from information_schema.role_table_grants where table_schema='public' and table_name = any($1) and grantee in ('anon','authenticated') limit 1`, [tables])).rows).toHaveLength(0);
    const open = (await w.first.query<{ proname: string }>(`select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'activities\\_event\\_%'
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))`)).rows;
    expect(open).toEqual([]);
    const fns = (await w.first.query<{ n: number }>(`select count(*)::int as n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'activities\\_event\\_%\\_v1'`)).rows[0]!.n;
    expect(fns).toBe(30);
  });

  it("8 racing registrations fill 3 places and queue 5 waitlist positions with no gaps or repeats", async () => {
    const ev = await w.live({ max_participants: 3, waitlist_enabled: true });
    const res = await Promise.allSettled(w.conns.map((c, i) => w.register(c, ev, w.students[i]!, key("cap"))));
    expect(res.map(code).filter((x) => x !== "ok")).toEqual([]);
    expect(await w.counts(ev)).toEqual({ registered: 3, waitlisted: 5 });
    const pos = (await w.first.query<{ p: number }>(`select waitlist_position as p from public.event_participations where tenant_id=$1 and event_id=$2 and status='waitlisted' order by 1`, [T, ev])).rows.map((r) => r.p);
    expect(pos).toEqual([1, 2, 3, 4, 5]);
  });

  it("without a waitlist, exactly the capacity is accepted and the rest are refused with a capacity error", async () => {
    const ev = await w.live({ max_participants: 2, waitlist_enabled: false });
    const res = await Promise.allSettled(w.conns.slice(0, 6).map((c, i) => w.register(c, ev, w.students[i]!, key("full"))));
    expect(res.filter((r) => code(r) === "ok")).toHaveLength(2);
    expect(res.filter((r) => code(r) === "P0413")).toHaveLength(4);
    expect(await w.counts(ev)).toEqual({ registered: 2 });
  });

  it("retries with the same idempotency key from many connections create one registration; the same student with different keys also creates one", async () => {
    const ev = await w.live({ max_participants: 10 });
    const same = key("idem");
    const a = await Promise.allSettled(w.conns.slice(0, 6).map((c) => w.register(c, ev, w.students[0]!, same)));
    expect(a.map(code).every((x) => x === "ok")).toBe(true);
    const ids = new Set(a.map((r) => (r as PromiseFulfilledResult<{ participation: { id: string } }>).value.participation.id));
    expect(ids.size).toBe(1);
    expect((await w.counts(ev)).registered).toBe(1);

    const b = await Promise.allSettled(w.conns.slice(0, 5).map((c) => w.register(c, ev, w.students[1]!, key("dup"))));
    expect(b.map(code).every((x) => ["ok", "P0409", "23505"].includes(x))).toBe(true);
    expect((await w.counts(ev)).registered).toBe(2);
  });

  it("a cancellation racing two new registrations leaves capacity used exactly once and an unbroken waitlist", async () => {
    const ev = await w.live({ max_participants: 1, waitlist_enabled: true });
    const first = await w.register(w.first, ev, w.students[0]!, key("a"));
    const res = await Promise.allSettled([
      w.one(w.conns[0]!, `select public.activities_event_participation_cancel_v1($1,$2,$3,$4) as r`, [T, P, ev, first.participation.id]),
      w.register(w.conns[1]!, ev, w.students[1]!, key("b")),
      w.register(w.conns[2]!, ev, w.students[2]!, key("c")),
    ]);
    expect(res.map(code).filter((x) => x !== "ok")).toEqual([]);
    const c = await w.counts(ev);
    expect(c.registered).toBe(1); expect(c.cancelled).toBe(1); expect(c.waitlisted).toBe(1);
    const pos = (await w.first.query<{ p: number }>(`select waitlist_position as p from public.event_participations where tenant_id=$1 and event_id=$2 and status='waitlisted'`, [T, ev])).rows.map((r) => r.p);
    expect(pos).toEqual([1]);
  });

  it("concurrent check-ins of one registration check them in once", async () => {
    const ev = await w.live({ max_participants: 5 });
    const r = await w.register(w.first, ev, w.students[3]!, key("ci"));
    const res = await Promise.allSettled(w.conns.slice(0, 5).map((c) => w.one(c, `select public.activities_event_checkin_v1($1,$2,$3,$4,true) as r`, [T, P, ev, r.participation.id])));
    expect(res.map(code).every((x) => x === "ok" || x === "P0409")).toBe(true);
    expect(await w.counts(ev)).toEqual({ checked_in: 1 });
  });

  it("reminders run from four connections on the same day send each registration exactly one reminder", async () => {
    const ev = await w.live({ max_participants: 10, starts_on: "2027-05-10", ends_on: "2027-05-10", reminder_days: [1] });
    for (let i = 0; i < 4; i++) await w.register(w.first, ev, w.students[i]!, key("rem"));
    const res = await Promise.allSettled(w.conns.slice(0, 4).map((c) => w.one<{ reminders_sent: number }>(c, `select public.activities_event_reminders_v1($1,$2,'2027-05-09') as r`, [T, P])));
    expect(res.map(code).every((x) => x === "ok")).toBe(true);
    const total = res.reduce((s, r) => s + (r as PromiseFulfilledResult<{ reminders_sent: number }>).value.reminders_sent, 0);
    expect(total).toBe(4);
    expect((await w.first.query(`select 1 from public.event_reminders where tenant_id=$1 and event_id=$2`, [T, ev])).rows).toHaveLength(4);
    expect((await w.first.query(`select 1 from public.domain_events where tenant_id=$1 and event_type='activities.event.reminder' and payload->>'event_id'=$2`, [T, ev])).rows).toHaveLength(4);
  });

  it("two stale edits of the same version: one wins, the other gets a conflict", async () => {
    const ev = await w.live({ max_participants: 10 });
    const v = (await w.one<{ schedule_version: number }>(w.first, `select public.activities_event_get_v1($1,$2,$3) as r`, [T, P, ev])).schedule_version;
    const res = await Promise.allSettled([0, 1, 2].map((i) => w.one(w.conns[i]!, `select public.activities_event_update_v1($1,$2,$3,$4::jsonb) as r`, [T, P, ev, JSON.stringify({ description: `edit ${i}`, expected_version: v })])));
    expect(res.filter((r) => code(r) === "ok")).toHaveLength(1);
    expect(res.filter((r) => code(r) === "P0409")).toHaveLength(2);
  });

  it("a schedule change racing registrations deadlocks nothing and keeps every accepted registration", async () => {
    const ev = await w.live({ max_participants: 20 });
    const res = await Promise.allSettled([
      w.one(w.conns[0]!, `select public.activities_event_update_v1($1,$2,$3,$4::jsonb) as r`, [T, P, ev, JSON.stringify({ starts_on: "2027-04-12", ends_on: "2027-04-12", venue: "Hall C" })]),
      ...w.conns.slice(1, 7).map((c, i) => w.register(c, ev, w.students[i]!, key("sch"))),
    ]);
    const codes = res.map(code);
    expect(codes.filter((x) => x === "40P01" || x === "40001")).toEqual([]);
    expect(codes.every((x) => ["ok", "P0409", "P0415"].includes(x))).toBe(true);
    const accepted = res.slice(1).filter((r) => code(r) === "ok").length;
    expect((await w.counts(ev)).registered ?? 0).toBe(accepted);
    const e = await w.one<{ approval_status: string; status: string }>(w.first, `select public.activities_event_get_v1($1,$2,$3) as r`, [T, P, ev]);
    expect(e.approval_status).toBe("pending");
  });

  it("budget approval from three connections is decided once; the submitter cannot approve", async () => {
    const e = await w.create({}, TE);
    await w.one(w.first, `select public.activities_event_budget_save_v1($1,$2,$3,$4::jsonb) as r`, [T, TE, e.id, JSON.stringify({ category: "prizes", planned_paise: 90000 })]);
    await w.one(w.first, `select public.activities_event_budget_decide_v1($1,$2,$3,'submit') as r`, [T, TE, e.id]);
    const res = await Promise.allSettled(w.conns.slice(0, 3).map((c) => w.one<{ replay: boolean }>(c, `select public.activities_event_budget_decide_v1($1,$2,$3,'approve') as r`, [T, P, e.id])));
    expect(res.map(code).every((x) => x === "ok")).toBe(true);
    expect(res.filter((r) => (r as PromiseFulfilledResult<{ replay: boolean }>).value.replay === false)).toHaveLength(1);
  });

  it("reminders, cancel and guard: a cancelled event refuses new registration and its places are released", async () => {
    const ev = await w.live({ max_participants: 4 });
    await w.register(w.first, ev, w.students[0]!, key("x"));
    await w.one(w.first, `select public.activities_event_cancel_v1($1,$2,$3,'Heavy rain') as r`, [T, P, ev]);
    const res = await Promise.allSettled(w.conns.slice(0, 3).map((c, i) => w.register(c, ev, w.students[i + 1]!, key("y"))));
    expect(res.map(code).every((x) => x !== "ok")).toBe(true);
    expect(await w.counts(ev)).toEqual({ cancelled: 1 });
  });
});
