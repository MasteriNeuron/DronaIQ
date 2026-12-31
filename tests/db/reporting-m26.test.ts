import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

/**
 * Module 26 on one database with M4 (students), M5 (attendance), M6 (exams), M7 (fees), M8 (HR), M28 (campuses, trusts) and the operational intelligence.
 * School A has 12 students at the main campus, 4 at north and 1 unplaced; the default minimum group size is 10. Synthetic data only.
 */
type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const t = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const run = (actor: string, key: string, params: Record<string, unknown> = {}, tenant = A, cache = false) => t("report_run_v1", actor, { p_key: key, p_params: params, p_use_cache: cache }, tenant);
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String(e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<R>(sql, p)).rows;
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const S1 = id("5", 1), CL5 = id("5", 2), SEC_A = id("5", 3), SEC_B = id("5", 4), TERM = id("5", 5), CL6 = id("5", 9), SEC6 = id("5", 10);
const OFFICE = U.office, PRIN = U.pA, MAINP = U.cpMain, ACCT = U.acct, TEACH = U.teacher;
const grp = (res: Any, g: string) => res.rows.find((r: Any) => r.group === g);

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await seedMulticampus(db);
  const g = (n: number) => (n <= 9 ? "female" : "male");
  const cat = (n: number) => (n % 3 === 0 ? "obc" : "general");
  await db.exec(`
    insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values ('${S1}', '${A}', '2026-27', '2026-04-01', '2027-03-31', true, 'active');
    insert into public.classes (id, tenant_id, name, code, sort_order) values ('${CL5}', '${A}', 'Class 5', '5', 5), ('${CL6}', '${A}', 'Class 6', '6', 6);
    insert into public.sections (id, tenant_id, class_id, name) values ('${SEC_A}', '${A}', '${CL5}', 'A'), ('${SEC_B}', '${A}', '${CL5}', 'B'), ('${SEC6}', '${A}', '${CL6}', 'A');
  `);
  // students 1-7 in section A, 8-17 in B (so section A has 7 and B has 10)
  for (let n = 1; n <= 17; n++) {
    await db.exec(`update public.students set gender='${g(n)}', category='${cat(n)}', rte_beneficiary=${n <= 2}, dob='2016-0${(n % 9) + 1}-10' where id='${stu(n)}';
      insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, enrollment_status) values ('${A}', '${stu(n)}', '${S1}', '${CL5}', '${n <= 7 ? SEC_A : SEC_B}', 'enrolled');`);
  }
  // attendance on two days: main 1-10 present both days, 11-12 absent both; north 13-16 present day 1, absent day 2; 17 present both
  for (const [day, sec] of [["2026-06-10", SEC_A], ["2026-06-10", SEC_B], ["2026-06-11", SEC_A], ["2026-06-11", SEC_B]] as const) {
    const sid = (await q<{ id: string }>(`insert into public.attendance_sessions (tenant_id, academic_session_id, section_id, attendance_date, status) values ($1,$2,$3,$4,'submitted') returning id`, [A, S1, sec, day]))[0]!.id;
    for (let n = 1; n <= 17; n++) {
      if ((n <= 7) !== (sec === SEC_A)) continue;
      const st = n <= 10 ? "present" : n <= 12 ? "absent" : n <= 16 ? (day === "2026-06-10" ? "present" : "absent") : "present";
      await db.exec(`insert into public.student_attendance_records (tenant_id, attendance_session_id, student_id, status) values ('${A}', '${sid}', '${stu(n)}', '${st}')`);
    }
  }
  // results: one published term; main 1-9 pass at 80, 10-12 compartment at 40; north 13-16 pass at 60; 17 pass at 70
  await db.exec(`insert into public.exam_terms (id, tenant_id, academic_session_id, name, term_code, status) values ('${TERM}', '${A}', '${S1}', 'Term 1', 'T1', 'published')`);
  for (let n = 1; n <= 17; n++) {
    const pass = n <= 9 || n >= 13;
    await db.exec(`insert into public.report_cards (tenant_id, academic_session_id, exam_term_id, student_id, section_id, snapshot_json, overall_pct, result_status, payload_sha256, status)
      values ('${A}', '${S1}', '${TERM}', '${stu(n)}', '${n <= 7 ? SEC_A : SEC_B}', '{}'::jsonb, ${n <= 9 ? 80 : n <= 12 ? 40 : n <= 16 ? 60 : 70}, '${pass ? "pass" : "compartment"}', 'x', 'published')`);
  }
  // staff: 12 teaching, 3 non-teaching; leave for 2 teachers
  for (let n = 1; n <= 15; n++) await db.exec(`insert into public.staff_profiles (tenant_id, employee_code, full_name, staff_category, department, designation) values ('${A}', 'E${n}', 'Synthetic Staff ${n}', '${n <= 12 ? "teaching" : "non_teaching"}', '${n <= 12 ? "Primary" : "Office"}', 'Staff')`);
  const staff = await q<{ id: string }>(`select id from public.staff_profiles where tenant_id = $1 order by employee_code`, [A]);
  await db.exec(`insert into public.staff_leave_requests (tenant_id, academic_session_id, staff_id, leave_type, starts_on, ends_on, total_days, reason, status) values
    ('${A}', '${S1}', '${staff[0]!.id}', 'cl', current_date - 3, current_date - 2, 2, 'Synthetic', 'approved'), ('${A}', '${S1}', '${staff[1]!.id}', 'sl', current_date - 3, current_date - 3, 1, 'Synthetic', 'approved'), ('${A}', '${S1}', '${staff[2]!.id}', 'cl', current_date - 3, current_date - 3, 1, 'Synthetic', 'pending')`);
  // inventory
  await db.exec(`insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, reorder_level, unit_cost_paise) values
    ('${A}', 'I1', 'Chalk', 'stationery', 'box', 2, 5, 1000), ('${A}', 'I2', 'Marker', 'stationery', 'pcs', 50, 10, 500), ('${A}', 'I3', 'Soap', 'cleaning', 'pcs', 0, 4, 200)`);
}, 600_000);

describe("catalogue and access", () => {
  it("shows each role only the reports it may run, with the campus scope and the minimum group size", async () => {
    const p = await t("report_catalog_v1", PRIN);
    expect(p.reports.map((r: Any) => r.key)).toContain("staff");
    expect(p.min_group_size).toBe(10);
    const acct = await t("report_catalog_v1", ACCT);
    expect(acct.reports.map((r: Any) => r.key)).toContain("fees");
    expect(acct.reports.map((r: Any) => r.key)).not.toContain("staff");
    expect(acct.reports.map((r: Any) => r.key)).not.toContain("early_warning");
    expect(await code(t("report_catalog_v1", "99999999-0000-4000-8000-000000000001"))).toBe("42501");
  });
  it("refuses a teacher, an accountant on staff reports, and an unknown report or parameter", async () => {
    expect(await code(run(TEACH, "enrollment"))).toBe("42501");
    expect(await code(run(ACCT, "staff"))).toBe("42501");
    expect(await code(run(ACCT, "early_warning"))).toBe("42501");
    expect(await code(run(PRIN, "nope"))).toBe("42501");
    expect(await code(run(PRIN, "enrollment", { student_id: stu(1) }))).toBe("22023");
    expect(await code(run(PRIN, "enrollment", { group_by: "full_name" }))).toBe("22023");
    expect(await code(run(PRIN, "enrollment", { from: "2026-01-01" }))).toBe("22023");
  });
});

describe("metric accuracy against the source records", () => {
  it("enrolment counts match the students table, by class, gender and campus", async () => {
    const byClass = await run(PRIN, "enrollment", { group_by: "class" });
    expect(byClass.rows).toEqual([expect.objectContaining({ group: "Class 5", n: 17, share_pct: 100 })]);
    const main = await run(PRIN, "enrollment", { group_by: "class", campus_id: C.main });
    expect(main.rows[0].n).toBe(12);
    const sections = await run(MAINP, "enrollment", { group_by: "section", campus_id: C.main });
    expect(sections.meta.row_count).toBe(2);
    const byGender = await run(PRIN, "enrollment", { group_by: "gender" });
    expect(byGender.rows.map((r: Any) => r.group).sort()).toEqual(["female", "male"]);
    expect(byGender.meta.min_group_size).toBe(10);
  });
  it("attendance is attended days over marked days, from the daily registers", async () => {
    const all = await run(PRIN, "attendance", { group_by: "overall" });
    expect(all.rows[0]).toMatchObject({ group: "All", n: 17, days_marked: 34 });
    expect(all.rows[0].attended_days).toBe(26);
    expect(all.rows[0].attendance_pct).toBeCloseTo((100 * 26) / 34, 1);
  });
  it("results: pass rate and average over published report cards only", async () => {
    const r = await run(PRIN, "results", { exam_term_id: TERM, group_by: "class" });
    expect(r.rows[0]).toMatchObject({ n: 17, compartments: 3 });
    expect(r.rows[0].pass_rate_pct).toBeCloseTo((100 * 14) / 17, 1);
    await db.exec(`update public.report_cards set status = 'draft' where tenant_id = '${A}' and student_id = '${stu(1)}'`);
    expect((await run(PRIN, "results", { exam_term_id: TERM, group_by: "class" })).rows[0].n).toBe(16);
    await db.exec(`update public.report_cards set status = 'published' where tenant_id = '${A}' and student_id = '${stu(1)}'`);
  });
  it("fees: billed, collected and pending match the invoices, and the collection rate follows", async () => {
    const f = await run(PRIN, "fees", { group_by: "class" });
    const row = f.rows.find((r: Any) => r.section === "by_group");
    const src = (await q<{ billed: string; paid: string }>(`select sum(gross_paise)::text billed, sum(paid_paise)::text paid from public.student_invoices where tenant_id = $1`, [A]))[0]!;
    expect(row.billed_paise).toBe(Number(src.billed)); expect(row.collected_paise).toBe(Number(src.paid));
    expect(row.pending_paise).toBe(Number(src.billed) - Number(src.paid));
    expect(row.collection_pct).toBeCloseTo((100 * Number(src.paid)) / Number(src.billed), 1);
    expect(f.rows.some((r: Any) => r.section === "overdue_ageing")).toBe(true);
  });
  it("staff headcount and leave, from the HR tables; inventory stock value and low stock", async () => {
    const s = await run(PRIN, "staff", { group_by: "status" });
    expect(s.rows[0]).toMatchObject({ group: "active", n: 15 });
    const lv = await run(PRIN, "staff_leave", { group_by: "leave_type" });
    // one person on each leave type: far below the minimum group size, so nothing is shown
    expect(lv.meta.suppressed_rows).toBe(2);
    expect(lv.rows.every((r: Any) => r.n === null && r.days === undefined)).toBe(true);
    const inv = await run(PRIN, "inventory");
    expect(grp(inv, "stationery")).toMatchObject({ items: 2, stock_value_paise: 2 * 1000 + 50 * 500, low_stock_items: 1 });
    expect(grp(inv, "cleaning")).toMatchObject({ out_of_stock_items: 1 });
  });
  it("cross-module: the principal dashboard agrees with the reports it summarises", async () => {
    const d = await t("report_dashboard_v1", PRIN);
    expect(d.tiles.students).toBe(17);
    expect(d.tiles.low_stock_items).toBe(2);
    const f = await run(PRIN, "fees", { group_by: "class" });
    expect(d.tiles.billed_paise).toBe(f.rows.find((r: Any) => r.section === "by_group").billed_paise);
  });
});

describe("small groups are suppressed, and cannot be worked out", () => {
  it("withholds a section of 7 and, because 7 is under the minimum, the next smallest too", async () => {
    const r = await run(PRIN, "enrollment", { group_by: "section" });
    expect(r.rows.every((x: Any) => x.n === null && x.suppressed === true)).toBe(true);
    expect(r.meta.suppressed_rows).toBe(2);
    expect(JSON.stringify(r.rows)).not.toMatch(/"n":(7|10)\b/);
  });
  it("withholds the minority in a split and does not total anything that was held back", async () => {
    const r = await run(PRIN, "enrollment", { group_by: "rte" });
    expect(r.rows.every((x: Any) => x.n === null)).toBe(true);
    expect(r.meta.suppressed_rows).toBe(2);
  });
  it("withholds each early-warning cell that describes fewer than the minimum, without naming anyone", async () => {
    const e = await run(PRIN, "early_warning", { group_by: "class" });
    const row = e.rows[0];
    expect(row.n).toBe(17);
    expect(row.overdue_fees_60d).toBeNull();
    expect(JSON.stringify(e)).not.toContain(stu(1));
    expect(JSON.stringify(e)).not.toMatch(/Synthetic \d/);
  });
  it("a campus of 4 students returns no counts at all", async () => {
    const r = await run(PRIN, "enrollment", { group_by: "gender", campus_id: C.north });
    expect(r.rows.every((x: Any) => x.n === null)).toBe(true);
    expect(r.meta.campus_ids).toEqual([C.north]);
  });
  it("the dashboard withholds the people tiles for a campus under the minimum", async () => {
    const d = await t("report_dashboard_v1", PRIN, { p: { campus_id: C.north } });
    expect(d.tiles.students).toBeNull(); expect(d.meta.people_tiles_withheld).toBe(true);
    expect(d.tiles.seat_utilization_pct).toBeNull();
  });
  it("a trust's own minimum group size is applied", async () => {
    await db.exec(`insert into public.trusts (id, name, slug, min_cell_size) values ('${id("7", 1)}', 'Synthetic Trust', 'syn-trust', 20)`);
    await db.exec(`insert into public.trust_schools (tenant_id, trust_id, status, proposed_by, decided_by, decided_at) values ('${A}', '${id("7", 1)}', 'active', '${U.tAdmin}', '${U.pA}', now())`);
    const r = await run(PRIN, "enrollment", { group_by: "class" });
    expect(r.meta.min_group_size).toBe(20);
    expect(r.rows[0].n).toBeNull();
    await db.exec(`delete from public.trust_schools where tenant_id = '${A}'`);
    await db.exec(`delete from public.trusts where id = '${id("7", 1)}'`);
  });
});

describe("campus, tenant and role scope", () => {
  it("a campus-scoped principal sees only their campus, and cannot ask for another", async () => {
    const r = await run(MAINP, "enrollment", { group_by: "class" });
    expect(r.rows[0].n).toBe(12); expect(r.meta.campus_filter_applied).toBe(true);
    expect(await code(run(MAINP, "enrollment", { campus_id: C.north }))).toBe("P0404");
  });
  it("a campus-scoped person cannot run a school-wide-only report", async () => {
    expect(await code(run(MAINP, "admissions"))).toBe("42501");
    expect(await code(run(MAINP, "operations"))).toBe("42501");
  });
  it("a campus filter on a school-wide-only report is refused for everyone", async () => {
    expect(await code(run(PRIN, "inventory", { campus_id: C.main }))).toBe("22023");
  });
  it("another school's data and ids are invisible", async () => {
    expect(await code(run(PRIN, "enrollment", { campus_id: C.bMain }))).toBe("P0404");
    expect(await code(run(PRIN, "enrollment", { class_id: CL5 }, B))).toBe("42501");
    await db.exec(`insert into public.academic_sessions (tenant_id, name, starts_on, ends_on, is_active, status) values ('${B}', '2026-27', '2026-04-01', '2027-03-31', true, 'active')`);
    expect(await code(run(U.pB, "enrollment", { class_id: CL5 }, B))).toBe("P0404");
    const mine = await run(U.pB, "enrollment", { group_by: "class" }, B);
    expect(mine.rows).toEqual([]);
  });
  it("cached results are never shared across scopes", async () => {
    const wide = await run(PRIN, "enrollment", { group_by: "class" }, A, true);
    const narrow = await run(MAINP, "enrollment", { group_by: "class" }, A, true);
    expect(wide.rows[0].n).toBe(17); expect(narrow.rows[0].n).toBe(12);
    const again = await run(MAINP, "enrollment", { group_by: "class" }, A, true);
    expect(again.meta.cached).toBe(true); expect(again.rows[0].n).toBe(12);
  });
});

describe("exports, saved reports, schedules, subscriptions and the audit trail", () => {
  it("an export is a rate-limited, audited run that returns only what a run returns", async () => {
    const x = await t("report_export_v1", PRIN, { p_key: "fees", p_params: { group_by: "class" }, p_format: "csv" });
    expect(x.rows.length).toBeGreaterThan(0);
    expect(await code(t("report_export_v1", PRIN, { p_key: "fees", p_params: {}, p_format: "pdf" }))).toBe("22023");
    expect(await code(t("report_export_v1", TEACH, { p_key: "fees", p_params: {}, p_format: "csv" }))).toBe("42501");
    expect(Number((await q<{ n: string }>(`select count(*) n from public.dpdp_audit_logs where tenant_id=$1 and action='reports.export'`, [A]))[0]!.n)).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < 29; i++) await t("report_export_v1", PRIN, { p_key: "inventory", p_params: {}, p_format: "csv" });
    expect(await code(t("report_export_v1", PRIN, { p_key: "inventory", p_params: {}, p_format: "csv" }))).toBe("P0414");
    await db.exec(`delete from public.rpt_runs where tenant_id = '${A}' and trigger = 'export'`);
  });
  let saved = "", sched = "";
  it("saves, lists, shares to allowed roles only, and runs a saved report with the runner's own scope", async () => {
    saved = (await t("report_saved_save_v1", PRIN, { p_id: null, p_name: "Class enrolment", p_key: "enrollment", p_params: { group_by: "class" }, p_shared_roles: ["admin_staff"] })).id;
    expect(await code(t("report_saved_save_v1", PRIN, { p_id: null, p_name: "Class enrolment", p_key: "enrollment", p_params: {}, p_shared_roles: [] }))).toBe("P0409");
    expect(await code(t("report_saved_save_v1", PRIN, { p_id: null, p_name: "Bad share", p_key: "staff", p_params: {}, p_shared_roles: ["accountant"] }))).toBe("22023");
    expect(await code(t("report_saved_save_v1", PRIN, { p_id: null, p_name: "Bad param", p_key: "enrollment", p_params: { student_id: "x" }, p_shared_roles: [] }))).toBe("22023");
    expect((await t("report_saved_list_v1", OFFICE)).map((s: Any) => s.id)).toContain(saved);
    expect((await t("report_saved_list_v1", ACCT)).map((s: Any) => s.id)).not.toContain(saved);
    const own = await t("report_saved_run_v1", OFFICE, { p_id: saved });
    expect(own.saved_id).toBe(saved); expect(own.meta.campus_ids).toEqual([C.north]);
    expect(own.rows.every((r: Any) => r.n === null)).toBe(true);
    expect(await code(t("report_saved_run_v1", ACCT, { p_id: saved }))).toBe("P0404");
    const v = await t("report_saved_save_v1", PRIN, { p_id: saved, p_name: "Class enrolment", p_key: "enrollment", p_params: { group_by: "gender" }, p_shared_roles: ["admin_staff"], p_expected_version: 1 });
    expect(v.version).toBe(2);
    expect(await code(t("report_saved_save_v1", PRIN, { p_id: saved, p_name: "Class enrolment", p_key: "enrollment", p_params: {}, p_shared_roles: [], p_expected_version: 1 }))).toBe("P0409");
    expect(await code(t("report_saved_save_v1", OFFICE, { p_id: saved, p_name: "x1", p_key: "enrollment", p_params: {}, p_shared_roles: [] }))).toBe("P0404");
  });
  it("schedules, subscribes and unsubscribes; runs when due, once per due time, and notifies subscribers", async () => {
    const s = await t("report_schedule_save_v1", PRIN, { p_saved_id: saved, p_cadence: "daily", p_weekday: null, p_month_day: null, p_hour_ist: 7, p_format: "xlsx" });
    sched = s.id;
    expect(new Date(s.next_run_at).getTime()).toBeGreaterThan(Date.now());
    expect(await code(t("report_schedule_save_v1", OFFICE, { p_saved_id: saved, p_cadence: "daily", p_weekday: null, p_month_day: null, p_hour_ist: 7, p_format: "csv" }))).toBe("P0404");
    expect(await code(t("report_schedule_save_v1", PRIN, { p_saved_id: saved, p_cadence: "weekly", p_weekday: null, p_month_day: null, p_hour_ist: 7, p_format: "csv" }))).toBe("22023");
    await t("report_subscribe_v1", OFFICE, { p_schedule_id: sched });
    expect(await code(t("report_subscribe_v1", ACCT, { p_schedule_id: sched }))).toBe("P0404");
  });
  it("the due job runs only what is due, stores a snapshot, notifies, and does not run twice", async () => {
    expect((await call<Any>(rpc, "report_run_due_v1", { p_tenant_id: A, p_limit: 25 })).ran).toBe(0);
    await db.exec(`update public.rpt_schedules set next_run_at = now() - interval '1 minute' where id = '${sched}'`);
    const first = await call<Any>(rpc, "report_run_due_v1", { p_tenant_id: A, p_limit: 25 });
    expect(first).toMatchObject({ ran: 1, failed: 0 });
    const again = await call<Any>(rpc, "report_run_due_v1", { p_tenant_id: A, p_limit: 25 });
    expect(again.ran).toBe(0);
    const runs = await q<{ id: string; result: unknown; requested_by: string }>(`select id, result, requested_by from public.rpt_runs where tenant_id=$1 and schedule_id=$2`, [A, sched]);
    expect(runs).toHaveLength(1); expect(runs[0]!.result).not.toBeNull();
    const notes = await q<{ user_id: string }>(`select user_id from public.in_app_notifications where tenant_id=$1 and title like 'Scheduled report ready%'`, [A]);
    expect(notes.map((n) => n.user_id)).toEqual([PRIN]);
    // an owner (principal) reads the snapshot; a subscribed office worker reads it only while their scope covers it (they are campus-scoped, the snapshot is school-wide)
    expect((await t("report_run_get_v1", PRIN, { p_run_id: runs[0]!.id })).snapshot).toBe(true);
    expect((await t("report_runs_list_v1", OFFICE)).map((r: Any) => r.id)).not.toContain(runs[0]!.id);
    expect(await code(t("report_run_get_v1", OFFICE, { p_run_id: runs[0]!.id }))).toBe("P0404");
    expect(await code(t("report_run_get_v1", ACCT, { p_run_id: runs[0]!.id }))).toBe("P0404");
    await t("report_unsubscribe_v1", OFFICE, { p_schedule_id: sched });
  });
  it("three failures in a row pause a schedule; a paused one can be resumed by its owner only", async () => {
    await db.exec(`update public.rpt_saved set archived = false where id = '${saved}'`);
    await db.exec(`update public.rpt_schedules set next_run_at = now() - interval '1 minute' where id = '${sched}'`);
    await db.exec(`update public.tenant_memberships set status = 'suspended' where tenant_id = '${A}' and user_id = '${PRIN}'`);
    for (let i = 0; i < 3; i++) {
      const r = await call<Any>(rpc, "report_run_due_v1", { p_tenant_id: A, p_limit: 25 });
      expect(r.failed).toBe(1);
      await db.exec(`update public.rpt_schedules set next_run_at = now() - interval '1 minute' where id = '${sched}'`);
    }
    await db.exec(`update public.tenant_memberships set status = 'active' where tenant_id = '${A}' and user_id = '${PRIN}'`);
    const z = (await q<{ active: boolean; failure_count: number }>(`select active, failure_count from public.rpt_schedules where id = '${sched}'`))[0]!;
    expect(z.active).toBe(false); expect(z.failure_count).toBe(3);
    expect((await call<Any>(rpc, "report_run_due_v1", { p_tenant_id: A, p_limit: 25 })).failed).toBe(0);
    expect(await code(t("report_schedule_set_active_v1", OFFICE, { p_id: sched, p_active: true }))).toBe("P0404");
    expect((await t("report_schedule_set_active_v1", PRIN, { p_id: sched, p_active: true })).active).toBe(true);
  });
  it("archiving a saved report stops its schedules", async () => {
    await t("report_saved_archive_v1", PRIN, { p_id: saved });
    expect((await q<{ active: boolean }>(`select active from public.rpt_schedules where id = '${sched}'`))[0]!.active).toBe(false);
    expect(await code(t("report_saved_run_v1", PRIN, { p_id: saved }))).toBe("P0404");
  });
  it("the audit list is for the principal and an administrator only, and records who ran what, never the rows", async () => {
    const a = await t("report_audit_list_v1", PRIN, {});
    expect(a.runs.length).toBeGreaterThan(5);
    expect(a.runs[0]).not.toHaveProperty("result");
    expect(await code(t("report_audit_list_v1", OFFICE, {}))).toBe("42501");
    expect(await code(t("report_audit_list_v1", ACCT, {}))).toBe("42501");
  });
});

describe("every report in the catalogue runs, and the dashboard follows the role and the campus", () => {
  it("runs each report for the principal without error and with the standard result shape", async () => {
    const cat = await t("report_catalog_v1", PRIN);
    for (const r of cat.reports.filter((x: Any) => x.available)) {
      const params: Record<string, unknown> = r.key === "results" ? { exam_term_id: TERM } : {};
      const res = await run(PRIN, r.key, params);
      expect(res.columns.length).toBeGreaterThan(0); expect(Array.isArray(res.rows)).toBe(true);
      expect(res.meta).toMatchObject({ min_group_size: 10, cached: false });
    }
    // Module 24 is installed, so the events report is available and was run by the loop above.
    expect(cat.reports.find((x: Any) => x.key === "events").available).toBe(true);
  });
  it("reports the events report as unavailable when Module 24 is not installed", async () => {
    await db.exec("alter function public.activities_event_analytics_v1(uuid,uuid,date,date) rename to activities_event_analytics_hidden");
    try {
      const cat = await t("report_catalog_v1", PRIN);
      expect(cat.reports.find((x: Any) => x.key === "events").available).toBe(false);
      expect(await code(run(PRIN, "events"))).toBe("P0503");
    } finally {
      await db.exec("alter function public.activities_event_analytics_hidden(uuid,uuid,date,date) rename to activities_event_analytics_v1");
    }
  });
  it("the campus comparison and the admissions funnel come from the existing M28 and MIS functions", async () => {
    const c = await run(PRIN, "campus_comparison");
    expect(c.rows.length).toBeGreaterThanOrEqual(2);
    const a = await run(PRIN, "admissions");
    expect(a.rows.map((r: Any) => r.group)).toContain("submitted");
  });
  it("an accountant sees money tiles and no staff; a campus-scoped principal sees only their campus and no school-wide tiles", async () => {
    const acct = await t("report_dashboard_v1", ACCT);
    expect(acct.tiles.billed_paise).toBe(1_600_000); expect(acct.tiles.staff).toBeNull(); expect(acct.tiles.attendance_rate_pct_30d).toBeNull();
    const main = await t("report_dashboard_v1", MAINP);
    expect(main.tiles.students).toBe(12); expect(main.tiles.low_stock_items).toBeNull(); expect(main.tiles.admission_applications).toBeNull();
    expect(main.meta.covers).toMatch(/your campuses only/);
    expect(await code(t("report_dashboard_v1", TEACH))).toBe("42501");
    expect(await code(t("report_dashboard_v1", PRIN, { p: { campus_id: C.bMain } }))).toBe("P0404");
  });
  it("every run is listed for the person who made it, and a person never sees another's runs", async () => {
    const mine = await t("report_runs_list_v1", PRIN);
    expect(mine.length).toBeGreaterThan(5); expect(mine.every((r: Any) => r.mine)).toBe(true);
    const other = await t("report_runs_list_v1", OFFICE);
    expect(other.every((r: Any) => r.mine)).toBe(true);
    const id = mine[0].id;
    expect(await code(t("report_run_get_v1", OFFICE, { p_run_id: id }))).toBe("P0404");
  });
});

describe("the tables and functions are closed to everyone but the service", () => {
  it("anon and authenticated can read nothing, and the cache and runs are not reachable", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      for (const tb of ["rpt_saved", "rpt_schedules", "rpt_subscriptions", "rpt_runs", "rpt_cache"]) {
        const r = await db.query(`select 1 from public.${tb} limit 1`).then(() => "ok", (e: { code?: string }) => e.code);
        expect(r).toBe("42501");
      }
      const f = await db.query(`select public.report_run_v1('${A}', '${PRIN}', 'enrollment', '{}', false)`).then(() => "ok", (e: { code?: string }) => e.code);
      expect(f).toBe("42501");
      await db.exec(`reset role`);
    }
  });
});
