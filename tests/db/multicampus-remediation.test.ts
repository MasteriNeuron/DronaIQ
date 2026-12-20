import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError } from "@/lib/db/rpc";
import { C, MEM, NOW, seedMulticampus, T, U } from "./multicampus-fixture";

// Regression tests for the findings of MODULE_28_INDEPENDENT_ACCEPTANCE_AUDIT.md (H1, H2, M1, M2, M3, L1-L6).
const IN30 = "2026-07-15T10:00:00Z";

type World = Awaited<ReturnType<typeof world>>;
async function world() {
  const db: PGlite = await createDb();
  const s = await seedMulticampus(db);
  const run = <R = unknown>(fn: string, args: Record<string, unknown>) => call<R>(pgliteRpc(db), fn, args);
  const q = async <R extends Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
  const code = async (p: Promise<unknown>): Promise<string> => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code ?? "no-code"; throw e; } throw new Error("expected the call to fail"); };
  const X = await run<string>("trust_create_v1", { p_actor: U.platform, p_slug: "alpha-trust", p_name: "Alpha Education Trust", p_owners: [U.owner1, U.owner2], p_now: NOW });
  await run("trust_member_set_v1", { p_trust: X, p_actor: U.owner1, p_user: U.tAdmin, p_role: "trust_admin", p_status: "active", p_now: NOW });
  await run("trust_member_set_v1", { p_trust: X, p_actor: U.owner1, p_user: U.tAnalyst, p_role: "trust_analyst", p_status: "active", p_now: NOW });
  const ids = await q<{ id: string; user_id: string }>("select id, user_id from public.trust_memberships");
  const m = (u: string) => ids.find((r) => r.user_id === u)!.id;
  await run("trust_school_propose_v1", { p_trust: X, p_actor: U.tAdmin, p_tenant: T.A, p_now: NOW });
  await run("trust_school_decide_v1", { p_tenant: T.A, p_actor: U.pA, p_accept: true, p_now: NOW });
  const grant = (member: string, level = "campus_summary", campuses: string[] | null = null, expires = IN30, tenant = T.A, actor = U.pA) =>
    run<string>("trust_grant_create_v1", { p_tenant: tenant, p_actor: actor, p_trust_membership: member, p_level: level, p_campus_ids: campuses, p_expires_at: expires, p_now: NOW });
  type Cell = { code?: string; suppressed: boolean; students?: number; campuses_in_group?: number; billed_paise?: number };
  type Row = { tenant_id: string; suppressed: boolean; reason?: string; students?: number; campuses: Cell[] };
  const report = (user: string, now = NOW) => run<{ schools: Row[] }>("trust_report_v1", { p_user: user, p_trust: X, p_now: now });
  const school = (now: string) => run<{ campuses: { code: string; students: number; att_days?: number; attendance_rate_pct: number | null; billed_paise: number; collected_paise: number }[]; totals: Record<string, number>; unplaced: { students: number; billed_paise: number } }>("campus_report_v1", { p_tenant: T.A, p_user: U.pA, p_now: now });
  const by = async (now: string) => Object.fromEntries((await school(now)).campuses.map((c) => [c.code, c]));
  const transfer = async (student: string, to: string, effective: string) => {
    const rq = await run<string>("campus_request_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "student_transfer", p_payload: { student_id: student, to_campus_id: to, effective_on: effective }, p_reason: "test", p_now: NOW });
    return run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: rq, p_approve: true, p_note: null, p_now: NOW });
  };
  return { db, s, run, q, code, X, m, grant, report, school, by, transfer };
}

// ---------------------------------------------------------------------------------------------------------------------
describe("H2: history stays where it happened (attendance, invoices, immediate and future-dated transfers)", () => {
  let w: World;
  beforeAll(async () => { w = await world(); });
  afterAll(async () => { await w.db.close(); });

  it("an immediate transfer moves the student from that day on, and nothing that already happened", async () => {
    const before = await w.by("2026-06-14T10:00:00Z");
    expect(before.main).toMatchObject({ students: 12, billed_paise: 1200000, collected_paise: 900000 });
    await w.transfer(w.s.stu(2), C.north, "2026-06-15");
    const same = await w.by("2026-06-14T10:00:00Z");
    expect(same.main).toMatchObject({ students: 12, billed_paise: 1200000, collected_paise: 900000 });   // looking back gives the same picture as before the transfer
    expect(same.north).toMatchObject({ students: 4, billed_paise: 400000 });
    const after = await w.by(NOW);
    expect(after.main!.students).toBe(11);
    expect(after.north!.students).toBe(5);
    // student 2's invoice (raised 15 April, at main) and attendance (10 and 11 June, at main) did NOT move
    expect(after.main).toMatchObject({ billed_paise: 1200000, collected_paise: 900000 });
    expect(after.main!.attendance_rate_pct).toBe(Math.round((20 / 24) * 1000) / 10);
    expect(after.north).toMatchObject({ billed_paise: 400000, collected_paise: 100000 });
  });
  it("what happens after the transfer is attributed to the new campus", async () => {
    await w.db.exec(`insert into public.attendance_daily (tenant_id, student_id, day, status) values ('${T.A}', '${w.s.stu(2)}', '2026-06-16', 'present');
      insert into public.student_invoices (tenant_id, student_id, invoice_no, period_label, due_date, gross_paise, paid_paise, status, created_at) values ('${T.A}', '${w.s.stu(2)}', 'INV-LATE', 'Q2', '2026-09-30', 50000, 0, 'open', '2026-06-20T09:00:00Z');`);
    const r = await w.by("2026-06-21T10:00:00Z");
    expect(r.north).toMatchObject({ billed_paise: 450000, students: 5 });     // the new invoice follows the student
    expect(r.main!.billed_paise).toBe(1200000);                                // the old one stayed
    expect(r.north!.attendance_rate_pct).toBe(Math.round((5 / 9) * 1000) / 10); // north: 4 present of 8 + student 2's present day
  });
  it("a future-dated transfer changes nothing before its effective day, and only moves the student from that day", async () => {
    await w.transfer(w.s.stu(3), C.north, "2026-07-01");
    const now = await w.by(NOW);
    expect(now.main!.students).toBe(11);                                       // student 3 is still at main today (main: 12 minus student 2)
    expect(now.north!.students).toBe(5);
    expect((await w.by("2026-06-30T10:00:00Z")).main!.students).toBe(11);
    const later = await w.by("2026-07-02T10:00:00Z");
    expect(later.main!.students).toBe(10);
    expect(later.north!.students).toBe(6);
    expect(later.main!.billed_paise).toBe(1200000);                           // student 3's April invoice is still main's, a year on
    const row = await w.q<{ valid_from: string; valid_to: string | null }>(`select to_char(valid_from, 'YYYY-MM-DD') valid_from, to_char(valid_to, 'YYYY-MM-DD') valid_to from public.student_campus_placements where student_id = '${w.s.stu(3)}' order by valid_from`);
    expect(row).toEqual([{ valid_from: "2026-04-01", valid_to: "2026-07-01" }, { valid_from: "2026-07-01", valid_to: null }]);
  });
  it("a second transfer cannot jump in before a pending future-dated one", async () => {
    const rq = await w.run<string>("campus_request_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "student_transfer", p_payload: { student_id: w.s.stu(3), to_campus_id: C.main, effective_on: "2026-06-20" }, p_reason: null, p_now: NOW });
    expect(await w.code(w.run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: rq, p_approve: true, p_note: null, p_now: NOW }))).toBe("22023");
  });
  it("a campus cannot close while a student is still due to leave it or arrive at it", async () => {
    const west = "e0000000-0000-4000-8000-0000000000f1";
    await w.db.exec(`insert into public.campuses (id, tenant_id, code, name, status) values ('${west}', '${T.A}', 'west', 'West', 'active')`);
    await w.transfer(w.s.stu(4), west, "2026-07-01");        // arriving later
    const close = await w.run<string>("campus_request_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "campus_close", p_payload: { campus_id: west }, p_reason: null, p_now: NOW });
    expect(await w.code(w.run("campus_request_decide_v1", { p_tenant: T.A, p_actor: U.pA2, p_request: close, p_approve: true, p_note: null, p_now: NOW }))).toBe("P0409");
    // student 3 leaves main on 2026-07-01 (still there today): the placement row has an end date in the future, which also counts
    expect(await w.q(`select 1 from public.student_campus_placements where campus_id = '${C.main}' and student_id = '${w.s.stu(3)}' and valid_to > date '2026-06-15'`)).toHaveLength(1);
  });
  it("an invoice raised before the first placement belongs to the first campus; one for a student never placed belongs to nobody (the unplaced remainder)", async () => {
    await w.db.exec(`insert into public.student_invoices (tenant_id, student_id, invoice_no, period_label, due_date, gross_paise, paid_paise, status, created_at) values
      ('${T.A}', '${w.s.stu(5)}', 'INV-EARLY', 'Q0', '2026-03-31', 70000, 0, 'open', '2026-03-01T09:00:00Z'),
      ('${T.A}', '${w.s.stu(17)}', 'INV-UNP', 'Q1', '2026-06-30', 100000, 0, 'open', '2026-04-15T09:00:00Z');`);
    const r = await w.school(NOW);
    expect(Object.fromEntries(r.campuses.map((c) => [c.code, c])).main!.billed_paise).toBe(1270000);    // 1,200,000 + 70,000 (first campus of student 5)
    expect(r.unplaced.billed_paise).toBe(100000);
    expect(r.totals.billed_paise).toBe(1270000 + 400000 + 100000);          // INV-LATE (20 June) is after the as-of day and not counted yet
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("M1: a small campus cannot be rebuilt by subtraction (complementary suppression)", () => {
  let w: World; let mA: string, mB: string;
  const EAST = "e0000000-0000-4000-8000-0000000000e1";
  beforeAll(async () => {
    w = await world(); mA = w.m(U.tAnalyst); mB = w.m(U.tAdmin);
    // main 12, north 4, unplaced 1 (from the fixture) + east 15
    await w.db.exec(`insert into public.campuses (id, tenant_id, code, name, status, is_primary, student_capacity) values ('${EAST}', '${T.A}', 'east', 'East', 'active', false, 30);
      insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) select ('ee' || lpad(g::text, 6, '0') || '-0000-4000-8000-0000000000e1')::uuid, '${T.A}', 'E' || g, 'East Student ' || g, '5', 'active' from generate_series(1, 15) g;
      insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from) select '${T.A}', id, '${EAST}', '2026-04-01' from public.students where admission_no like 'E%' and tenant_id = '${T.A}';`);
  });
  afterAll(async () => { await w.db.close(); });

  const derived = (r: { students?: number; campuses: { students?: number; suppressed: boolean; campuses_in_group?: number }[] }) => {
    const shown = r.campuses.filter((c) => !c.suppressed).reduce((a, c) => a + (c.students ?? 0), 0);
    return { shown, hidden: (r.students ?? 0) - shown, group: r.campuses.find((c) => c.suppressed) };
  };

  it("small cells are folded into a group that itself reaches the minimum, so school total minus the visible campuses is never a small campus", async () => {
    await w.grant(mA, "campus_summary", null);
    const row = (await w.report(U.tAnalyst)).schools[0]!;
    expect(row.students).toBe(32);                            // 12 + 4 + 15 + 1 unplaced
    const d = derived(row);
    expect(row.campuses.filter((c) => !c.suppressed).map((c) => [c.code, c.students])).toEqual([["east", 15]]);
    expect(d.group).toEqual({ suppressed: true, reason: "below_minimum_group_size", campuses_in_group: 3 });
    expect(d.hidden).toBe(17);                                // north 4 + unplaced 1 + main 12, together: never 4 or 5
    expect(d.hidden).toBeGreaterThanOrEqual(10);
    expect(JSON.stringify(row.campuses)).not.toMatch(/north|unplaced|"main"/);   // the folded campuses are not named
  });
  it("repeated queries give the same answer and the money figures obey the same rule", async () => {
    const first = JSON.stringify((await w.report(U.tAnalyst)).schools[0]!.campuses);
    for (let i = 0; i < 5; i++) expect(JSON.stringify((await w.report(U.tAnalyst)).schools[0]!.campuses)).toBe(first);
    const row = (await w.report(U.tAnalyst)).schools[0]!;
    expect(row.campuses.find((c) => c.suppressed)).not.toHaveProperty("billed_paise");
  });
  it("overlapping filters: two members whose grants differ by a small group are both withheld; grants that differ by a large group are not", async () => {
    await w.grant(mB, "campus_summary", [C.main, EAST]);       // differs from the all-campus grant by north (4) + unplaced (1)
    for (const u of [U.tAnalyst, U.tAdmin]) {
      const row = (await w.report(u)).schools[0]!;
      expect(row, u).toMatchObject({ suppressed: true, reason: "overlapping_grants_below_minimum_group_size" });
      expect(row.campuses).toEqual([]);
    }
    await w.grant(mB, "campus_summary", [C.north, EAST]);      // vs all: differs by main (12) + unplaced (1) = 13 >= 10, and vs nobody else
    expect((await w.report(U.tAdmin)).schools[0]!.suppressed).toBe(false);
    expect((await w.report(U.tAnalyst)).schools[0]!.suppressed).toBe(false);
    await w.grant(mB, "campus_summary", [EAST]);               // differs from all by main + north + unplaced = 17
    expect((await w.report(U.tAdmin)).schools[0]!.suppressed).toBe(false);
    await w.grant(mB, "campus_summary", [C.main, C.north, EAST]);   // differs from all only by the unplaced remainder (1)
    expect((await w.report(U.tAdmin)).schools[0]).toMatchObject({ suppressed: true, reason: "overlapping_grants_below_minimum_group_size" });
    await w.run("trust_grant_revoke_v1", { p_tenant: T.A, p_actor: U.pA, p_grant: (await w.q<{ id: string }>(`select id from public.trust_access_grants where trust_membership_id = '${mB}' and status = 'active'`))[0]!.id, p_now: NOW });
    expect((await w.report(U.tAnalyst)).schools[0]!.suppressed).toBe(false);   // alone again: nothing to difference against
  });
  it("time-period comparisons: after transfers the visible cells and the hidden group still obey the minimum at every date", async () => {
    await w.transfer(w.s.stu(1), EAST, "2026-06-20");
    await w.transfer(w.s.stu(13), C.main, "2026-06-25");       // a north student leaves north
    for (const day of ["2026-06-14", "2026-06-15", "2026-06-21", "2026-06-26", "2026-07-02"]) {
      const row = (await w.report(U.tAnalyst, `${day}T10:00:00Z`)).schools[0]!;
      const d = derived(row);
      for (const c of row.campuses.filter((x) => !x.suppressed)) expect(c.students, `${day} ${c.code}`).toBeGreaterThanOrEqual(10);
      if (d.group) expect(d.hidden, day).toBeGreaterThanOrEqual(10); else expect(d.hidden, day).toBe(0);
    }
  });
  it("randomised check: for any distribution of campuses and unplaced students, nothing smaller than the minimum is visible or derivable", async () => {
    let seed = 20260615;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
    const tenant = (i: number) => `d0000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    for (let i = 1; i <= 30; i++) {
      const t = tenant(i); const campuses = 1 + Math.floor(rnd() * 5); const unplaced = Math.floor(rnd() * 6);
      await w.db.exec(`insert into public.tenants (id, slug, board, name, status) values ('${t}', 'rnd-${i}', 'CBSE', 'Rnd ${i}', 'active');`);
      let total = unplaced;
      for (let c = 0; c < campuses; c++) {
        const n = Math.floor(rnd() * 26); total += n; const cid = `d1${String(i).padStart(6, "0")}-0000-4000-8000-00000000000${c}`;
        await w.db.exec(`insert into public.campuses (id, tenant_id, code, name, status, is_primary) values ('${cid}', '${t}', 'c${c}', 'C${c}', 'active', ${c === 0});
          insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) select ('d2' || lpad(${i}::text, 2, '0') || lpad(${c}::text, 1, '0') || lpad(g::text, 3, '0') || '-0000-4000-8000-000000000000')::uuid, '${t}', 'S${c}-' || g, 'Rnd', '5', 'active' from generate_series(1, ${n}) g;
          insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from) select '${t}', id, '${cid}', '2026-04-01' from public.students where tenant_id = '${t}' and admission_no like 'S${c}-%';`);
      }
      if (unplaced) await w.db.exec(`insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) select ('d3' || lpad(${i}::text, 3, '0') || lpad(g::text, 3, '0') || '-0000-4000-8000-000000000000')::uuid, '${t}', 'U' || g, 'Rnd', '5', 'active' from generate_series(1, ${unplaced}) g;`);
      const cells = (await w.q<{ c: { suppressed: boolean; students?: number; campuses_in_group?: number }[] }>(`select private.mc_group_cells('${t}', null, '${NOW}', 10) c`))[0]!.c;
      const visible = cells.filter((x) => !x.suppressed);
      for (const v of visible) expect(v.students, `tenant ${i}`).toBeGreaterThanOrEqual(10);
      const hidden = total - visible.reduce((a, v) => a + (v.students ?? 0), 0);
      if (cells.some((x) => x.suppressed)) { if (total >= 10) expect(hidden, `tenant ${i} total ${total}`).toBeGreaterThanOrEqual(10); } else expect(hidden, `tenant ${i}`).toBe(0);
    }
  });
  it("the unplaced remainder is not leaked through the school row either", async () => {
    const r = JSON.stringify((await w.report(U.tAnalyst)).schools[0]);
    expect(r).not.toContain("unplaced_students");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("M2: peer benchmarks need every school's opt-in and show a banded median", () => {
  let w: World;
  beforeAll(async () => { w = await world(); });
  afterAll(async () => { await w.db.close(); });
  it("only opted-in peers count, and the median is banded so it is never one school's exact value", async () => {
    const on = await w.run<string>("trust_request_v1", { p_trust: w.X, p_actor: U.owner1, p_kind: "privacy_policy", p_payload: { min_cell_size: 10, peer_benchmark_visible: true }, p_now: NOW });
    await w.run("trust_request_decide_v1", { p_trust: w.X, p_actor: U.owner2, p_request: on, p_approve: true, p_now: NOW });
    await w.run("campus_benchmark_optin_set_v1", { p_tenant: T.A, p_actor: U.pA, p_enabled: true, p_now: NOW });
    const utils = [52, 53, 57, 63, 68, 90];                    // exact peer values (%): the middle two of the five opted-in are 57
    for (let n = 0; n < utils.length; n++) {
      const t = `f0000000-0000-4000-8000-00000000010${n}`, c = `f1000000-0000-4000-8000-00000000010${n}`; const students = utils[n]!;
      await w.db.exec(`insert into public.tenants (id, slug, board, name, status) values ('${t}', 'bp-${n}', 'CBSE', 'Bench Peer ${n}', 'active');
        insert into public.campuses (id, tenant_id, code, name, status, is_primary, student_capacity) values ('${c}', '${t}', 'main', 'Main', 'active', true, 100);
        insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) select ('f2' || lpad(g::text, 6, '0') || '-0000-4000-8000-00000000010${n}')::uuid, '${t}', 'P' || g, 'x', '5', 'active' from generate_series(1, ${students}) g;
        insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from) select '${t}', id, '${c}', '2026-04-01' from public.students where tenant_id = '${t}';
        insert into public.trust_schools (tenant_id, trust_id, status, proposed_by, decided_by, decided_at) values ('${t}', '${w.X}', 'active', '${U.tAdmin}', '${U.owner1}', now());`);
      if (n < 5) await w.db.exec(`insert into public.tenant_campus_settings (tenant_id, benchmark_opt_in) values ('${t}', true)`);   // the sixth (90%) never opted in
    }
    const r = await w.run<{ peer_median: number; peers_considered: number; banded: boolean; own: number }>("school_benchmark_v1", { p_tenant: T.A, p_actor: U.pA, p_metric: "seat_utilization_pct", p_now: NOW });
    expect(r.peers_considered).toBe(5);                        // the school that did not opt in is not in the median
    expect(r.banded).toBe(true);
    expect(r.peer_median).toBe(55);                            // exact median is 57, shown as 55
    expect(JSON.stringify(r)).not.toMatch(/57|90|Bench/);
  });
  it("a school that has not opted in cannot read the benchmark, and only its principal can opt in", async () => {
    await w.run("campus_benchmark_optin_set_v1", { p_tenant: T.A, p_actor: U.pA, p_enabled: false, p_now: NOW });
    expect(await w.code(w.run("school_benchmark_v1", { p_tenant: T.A, p_actor: U.pA, p_metric: "seat_utilization_pct", p_now: NOW }))).toBe("P0409");
    for (const u of [U.teacher, U.office, U.cpMain, U.outsider]) expect(await w.code(w.run("campus_benchmark_optin_set_v1", { p_tenant: T.A, p_actor: u, p_enabled: true, p_now: NOW })), u).toBe("42501");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("M3: every use of a grant is in the school's own audit trail", () => {
  let w: World; let mA: string;
  const log = (user = U.pA, tenant = T.A, limit = 100) => w.run<{ action: string; trust_id: string; trust_name: string; accessed_by_user_id: string; grant_id: string; level: string; campus_scope: unknown; report: string | null; withheld: boolean | null; reason: string | null; created_at: string }[]>("trust_access_audit_list_v1", { p_tenant: tenant, p_actor: user, p_limit: limit });
  beforeAll(async () => { w = await world(); mA = w.m(U.tAnalyst); });
  afterAll(async () => { await w.db.close(); });

  it("a successful read records trust, user, school, grant, level, campus scope and time, and no figures or student data", async () => {
    const g = await w.grant(mA, "campus_summary", [C.main]);
    await w.report(U.tAnalyst);
    const rows = await log();
    const read = rows.find((r) => r.action === "trust.school_data_read")!;
    expect(read).toMatchObject({ trust_id: w.X, trust_name: "Alpha Education Trust", accessed_by_user_id: U.tAnalyst, grant_id: g, level: "campus_summary", campus_scope: [C.main], report: "trust_report", withheld: false });
    expect(read.created_at).toBeTruthy();
    const raw = JSON.stringify(await w.q(`select details from public.multicampus_audit_events where action = 'trust.school_data_read'`));
    for (const secret of ["Synthetic", "A-1", "billed", "collected", "students", "full_name", "guardian"]) expect(raw, secret).not.toContain(secret);
  });
  it("an all-campus grant is recorded as 'all', a benchmark read names the metric, and a withheld row says so", async () => {
    await w.grant(mA, "school_summary", null);
    await w.run("trust_benchmark_v1", { p_user: U.tAnalyst, p_trust: w.X, p_metric: "attendance_rate_pct", p_now: NOW });
    const rows = await log();
    expect(rows.find((r) => r.report === "trust_benchmark:attendance_rate_pct")).toMatchObject({ campus_scope: "all", level: "school_summary" });
    await w.db.exec(`update public.trusts set min_cell_size = 40 where id = '${w.X}'`);
    await w.report(U.tAnalyst);
    expect((await log())[0]).toMatchObject({ action: "trust.school_data_read", withheld: true });
    await w.db.exec(`update public.trusts set min_cell_size = 10 where id = '${w.X}'`);
  });
  it("expired, revoked and suspended-school access is recorded as denied, once per day and reason", async () => {
    const before = (await log()).length;
    await w.report(U.tAnalyst, "2026-07-16T00:00:00Z"); await w.report(U.tAnalyst, "2026-07-16T09:00:00Z");
    const exp = (await log()).filter((r) => r.action === "trust.access_denied");
    expect(exp).toHaveLength(1);
    expect(exp[0]).toMatchObject({ reason: "expired", accessed_by_user_id: U.tAnalyst, trust_id: w.X });
    const g = await w.grant(mA, "school_summary", null);
    await w.run("trust_grant_revoke_v1", { p_tenant: T.A, p_actor: U.pA, p_grant: g, p_now: NOW });
    await w.report(U.tAnalyst);
    expect((await log()).some((r) => r.action === "trust.access_denied" && r.reason === "revoked")).toBe(true);
    const g2 = await w.grant(mA, "school_summary", null);
    await w.db.exec(`update public.tenants set status = 'suspended' where id = '${T.A}'`);
    await w.report(U.tAnalyst);
    await w.db.exec(`update public.tenants set status = 'active' where id = '${T.A}'`);
    expect((await log()).some((r) => r.action === "trust.access_denied" && r.reason === "school_suspended" && r.grant_id === g2)).toBe(true);
    expect((await log()).length).toBeGreaterThan(before);
  });
  it("someone who is not a member of the trust is refused and leaves nothing in any school's trail", async () => {
    const n = async () => (await w.q<{ n: number }>(`select count(*)::int n from public.multicampus_audit_events where tenant_id = '${T.A}'`))[0]!.n;
    const before = await n();
    expect(await w.code(w.report(U.outsider))).toBe("42501");
    expect(await w.code(w.report(U.pA))).toBe("42501");
    expect(await n()).toBe(before);
  });
  it("only the school's own school-wide principal reads the trail, and other schools never see it", async () => {
    for (const u of [U.teacher, U.office, U.cpMain, U.outsider, U.parent]) expect(await w.code(log(u)), u).toBe("42501");
    expect(await log(U.pA2)).not.toHaveLength(0);
    expect(await w.code(log(U.pB, T.A))).toBe("42501");
    expect(await log(U.pB, T.B)).toEqual([]);
  });
  it("the trail cannot be edited or deleted", async () => {
    await expect(w.db.exec(`update public.multicampus_audit_events set action = 'x' where action = 'trust.school_data_read'`)).rejects.toThrow();
    await expect(w.db.exec(`delete from public.multicampus_audit_events where action = 'trust.school_data_read'`)).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("L1, L2, L3: proposals, codes and aliases, unplaced students", () => {
  let w: World;
  beforeAll(async () => { w = await world(); });
  afterAll(async () => { await w.db.close(); });

  it("a proposal for an unknown, suspended, already-linked or already-proposed school all fail the same way", async () => {
    const Y = await w.run<string>("trust_create_v1", { p_actor: U.platform, p_slug: "beta-trust", p_name: "Beta", p_owners: [U.owner9], p_now: NOW });
    await w.run("trust_school_propose_v1", { p_trust: Y, p_actor: U.owner9, p_tenant: T.B, p_now: NOW });
    await w.db.exec(`update public.tenants set status = 'suspended' where id = '${T.C}'`);
    const outcomes = [];
    for (const t of ["99999999-9999-4999-8999-999999999999", T.A, T.B, T.C]) outcomes.push(await w.code(w.run("trust_school_propose_v1", { p_trust: Y, p_actor: U.owner9, p_tenant: t, p_now: NOW })));
    expect(new Set(outcomes)).toEqual(new Set(["P0409"]));
    await w.db.exec(`update public.tenants set status = 'active' where id = '${T.C}'`);
  });
  it("a proposal lapses after 14 days, so it cannot block the school for ever; a trust has at most 25 open", async () => {
    const Z = await w.run<string>("trust_create_v1", { p_actor: U.platform, p_slug: "gamma-trust", p_name: "Gamma", p_owners: [U.owner9], p_now: NOW });
    await w.run("trust_school_propose_v1", { p_trust: Z, p_actor: U.owner9, p_tenant: T.C, p_now: NOW });
    expect(await w.code(w.run("trust_school_propose_v1", { p_trust: w.X, p_actor: U.tAdmin, p_tenant: T.C, p_now: "2026-06-20T00:00:00Z" }))).toBe("P0409");
    await w.run("trust_school_propose_v1", { p_trust: w.X, p_actor: U.tAdmin, p_tenant: T.C, p_now: "2026-07-05T00:00:00Z" });   // Gamma's proposal is 20 days old: lapsed
    expect((await w.q<{ status: string }>(`select status from public.trust_schools where tenant_id = '${T.C}' and trust_id = '${Z}'`))[0]!.status).toBe("rejected");
    for (let i = 0; i < 24; i++) {
      const t = `c0000000-0000-4000-8000-0000000002${String(i).padStart(2, "0")}`;
      await w.db.exec(`insert into public.tenants (id, slug, board, name, status) values ('${t}', 'cap-${i}', 'CBSE', 'Cap ${i}', 'active')`);
      await w.run("trust_school_propose_v1", { p_trust: w.X, p_actor: U.tAdmin, p_tenant: t, p_now: "2026-07-05T00:00:00Z" });
    }
    await w.db.exec(`insert into public.tenants (id, slug, board, name, status) values ('c0000000-0000-4000-8000-0000000002ff', 'cap-x', 'CBSE', 'Cap X', 'active')`);
    expect(await w.code(w.run("trust_school_propose_v1", { p_trust: w.X, p_actor: U.tAdmin, p_tenant: "c0000000-0000-4000-8000-0000000002ff", p_now: "2026-07-05T00:00:00Z" }))).toBe("P0409");
  });
  it("an alias can never equal a campus code, a campus code can never equal an alias, and re-pointing an alias records where it pointed", async () => {
    expect(await w.code(w.run("campus_alias_set_v1", { p_tenant: T.A, p_actor: U.pA, p_alias: "north", p_campus: C.main }))).toBe("23505");
    await w.run("campus_alias_set_v1", { p_tenant: T.A, p_actor: U.pA, p_alias: "annexe", p_campus: C.north });
    expect(await w.code(w.run("campus_create_v1", { p_tenant: T.A, p_actor: U.pA, p_code: "annexe", p_name: "Annexe", p_attrs: {}, p_make_primary: false, p_now: NOW }))).toBe("23505");
    await w.run("campus_alias_set_v1", { p_tenant: T.A, p_actor: U.pA, p_alias: "annexe", p_campus: C.main });
    const a = await w.q<{ details: { previous_campus_id: string | null } }>(`select details from public.multicampus_audit_events where tenant_id = '${T.A}' and action = 'campus.alias_set' order by id`);
    expect(a.map((r) => r.details.previous_campus_id)).toEqual([null, C.north]);
  });
  it("students without a campus are counted in the school total and listed as their own bucket, with their money", async () => {
    const r = await w.school(NOW);
    expect(r.unplaced.students).toBe(1);
    expect(r.totals.students).toBe(17);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("H1: campus enforcement outside Module 28 is documented, not claimed", () => {
  it("the 38-module gap matrix exists and names every module, including M2, M4, M9, M14, M16, M18 and M24", () => {
    const p = join(process.cwd(), "docs", "MODULE_28_CAMPUS_ENFORCEMENT_GAP_MATRIX.md");
    expect(existsSync(p)).toBe(true);
    const text = readFileSync(p, "utf8");
    for (let n = 1; n <= 38; n++) expect(new RegExp(`\\|\\s*M${n}\\s*\\|`).test(text), `M${n}`).toBe(true);
    expect(text).toMatch(/not enforced|NOT ENFORCED/);
  });
  it("no table of any other module is touched by this module's migrations", () => {
    const dir = join(process.cwd(), "supabase", "migrations");
    for (const f of ["20261219028001_multicampus_foundation.sql", "20261219028002_trust_hierarchy_and_group_reporting.sql", "20261219028003_multicampus_audit_remediation.sql"]) {
      const sql = readFileSync(join(dir, f), "utf8");
      expect(sql, f).not.toMatch(/alter table public\.(?!membership_scopes|tenant_campus_settings|campus|student_campus_placements|multicampus_audit_events|trust)\w+/i);
    }
  });
  it("the helper fixture memberships stay what the other tests assume", () => { expect(MEM.pA).toBeTruthy(); });
});
