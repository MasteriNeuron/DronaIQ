import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { ZodError } from "zod";
import { as, createDb, denied } from "../db/harness";
import { pgliteRpc } from "../db/rpcAdapter";
import { RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { can, ROLES } from "@/lib/auth/rbac";
import { createAcademicsService } from "@/lib/modules/academics/service";
import { createSisService } from "@/lib/modules/sis/service";
import { createOpsIntelligenceService } from "@/lib/modules/ops-intelligence/service";
import { buildRuleUpdate, resolveRules, rulesetVersion, SCORED_DOMAINS, type ScoredDomain } from "@/lib/modules/ops-intelligence/rules";
import { assessFreshness, madSigma, scanAssets, scanDataQuality, scanGate, scanInventory, scanLibrary, scanStaffing, scanWelfare, type DomainFreshness } from "@/lib/modules/ops-intelligence/scanners";
import { compareSnapshots, computeHealth, domainScore } from "@/lib/modules/ops-intelligence/scoring";
import { assertPrivacySafe, PrivacyViolation } from "@/lib/modules/ops-intelligence/privacy";
import { createAiOrchestratorService } from "@/lib/modules/ai-orchestrator/service";
import { AGENTS } from "@/lib/modules/ai-orchestrator/agents";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = {
  principal: "10000000-0000-4000-8000-0000000000a1", admin: "10000000-0000-4000-8000-0000000000a2", teacher: "10000000-0000-4000-8000-0000000000d1",
  parent: "10000000-0000-4000-8000-0000000000c1", trustee: "10000000-0000-4000-8000-0000000000a3", principalB: "10000000-0000-4000-8000-0000000000b1",
};
const NOW = new Date("2026-12-07T06:00:00Z"); // Monday, 11:30 IST
let clock = NOW;
let db: PGlite, rpc: Rpc;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const failCode = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; if (e instanceof ApiError) return String(e.status); throw e; } throw new Error("expected failure"); };
const actor = (tenantId: string, userId: string, role: string) => ({ tenantId, userId, role });
const principal = actor(TA, U.principal, "principal"), admin = actor(TA, U.admin, "admin_staff"), teacher = actor(TA, U.teacher, "teacher"), parent = actor(TA, U.parent, "parent"), trustee = actor(TA, U.trustee, "trustee"), principalB = actor(TB, U.principalB, "principal");
const svc = (r: Rpc = rpc) => createOpsIntelligenceService(r, { now: () => clock });
const flaky = (failDomains: string[]): Rpc => ({ rpc: (fn, args) => (fn === "ops_feed" && failDomains.includes(String(args?.p_domain)) ? Promise.resolve({ data: null, error: { code: "XX000", message: "source unavailable" } }) : rpc.rpc(fn, args)) });
const FRESH = "2026-12-06T06:00:00Z";
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ids = {} as Record<string, string>;
const staff: string[] = [];

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${U.principal}', 'principal', 'active'), ('${TA}', '${U.admin}', 'admin_staff', 'active'), ('${TA}', '${U.teacher}', 'teacher', 'active'),
      ('${TA}', '${U.parent}', 'parent', 'active'), ('${TA}', '${U.trustee}', 'trustee', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active');
  `);
  const a = { tenantId: TA, userId: U.principal };
  const academics = createAcademicsService(rpc), sis = createSisService(rpc);
  ids.session = (await academics.create(a, "session", { name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })).id as string;
  await academics.activateSession(a, ids.session);
  const c1 = (await academics.create(a, "class", { name: "Class 1", code: "C1" })).id as string, c2 = (await academics.create(a, "class", { name: "Class 2", code: "C2" })).id as string;
  ids.sec1 = (await academics.create(a, "section", { class_id: c1, name: "A" })).id as string; ids.sec2 = (await academics.create(a, "section", { class_id: c2, name: "A" })).id as string;
  ids.subject = (await one<{ id: string }>(`insert into public.subjects (tenant_id, name, code) values ($1,'Maths','MATH') returning id`, [TA])).id;
  const stud: string[] = [];
  const mk = async (n: number, name: string, section: string) => { stud.push((await sis.createStudent(a, { student: { admission_no: `ADM${n}`, full_name: name }, guardian: { full_name: `Guardian ${name}`, phone: `98100${String(n).padStart(5, "0")}` }, enrollment: { academic_session_id: ids.session, section_id: section, roll_no: n } })).student.id as string); };
  const names = ["Aarav Mehta", "Diya Nair", "Kabir Rao", "Isha Verma", "Rohan Das", "Anaya Shah", "Vihaan Roy", "Myra Iyer"];
  for (let i = 0; i < 8; i++) await mk(i + 1, names[i]!, ids.sec1);
  for (let i = 0; i < 3; i++) await mk(20 + i, ["Neel Jain", "Sara Khan", "Om Pillai"][i]!, ids.sec2);

  // ---- staffing: 8 teachers; 3 on approved leave Tue 8 Dec (one has a recorded substitute); 5 pending; a closed day; rejected and cancelled leave
  for (let i = 0; i < 8; i++) staff.push((await one<{ id: string }>(`insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, updated_at) values ($1,$2,$3,$4,$5) returning id`, [TA, i === 0 ? U.teacher : null, `T${i + 1}`, `Teacher ${i + 1}`, FRESH])).id);
  const slot = async (s: string, dow: number, period: number) => (await one<{ id: string }>(`insert into public.timetable_slots (tenant_id, academic_session_id, section_id, subject_id, staff_id, day_of_week, period_no, updated_at) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`, [TA, ids.session, ids.sec1, ids.subject, s, dow, period, FRESH])).id;
  const s1 = await slot(staff[0]!, 2, 1); await slot(staff[1]!, 2, 2); await slot(staff[2]!, 2, 3);
  const leave = (s: string, from: string, to: string, status: string) => q(`insert into public.staff_leave_requests (tenant_id, academic_session_id, staff_id, leave_type, starts_on, ends_on, total_days, reason, status, reviewed_by, reviewed_at, updated_at) values ($1,$2,$3,'cl',$4,$5,1,'personal',$6,$7,$8,$9)`,
    [TA, ids.session, s, from, to, status, status === "pending" ? null : U.principal, status === "pending" ? null : FRESH, FRESH]);
  for (const i of [0, 1, 2]) { await leave(staff[i]!, "2026-12-08", "2026-12-08", "approved"); await leave(staff[i]!, "2026-12-10", "2026-12-10", "approved"); }
  await leave(staff[0]!, "2026-12-09", "2026-12-09", "rejected"); await leave(staff[1]!, "2026-12-09", "2026-12-09", "cancelled");
  for (const i of [3, 4, 5, 6, 7]) await leave(staff[i]!, "2026-12-11", "2026-12-11", "pending");
  await q(`insert into public.teacher_substitutions (tenant_id, timetable_slot_id, substitution_date, absent_staff_id, substitute_staff_id, status, assigned_by) values ($1,$2,'2026-12-08',$3,$4,'assigned',$5)`, [TA, s1, staff[0], staff[3], U.principal]);
  await q(`insert into public.school_calendar_events (tenant_id, academic_year_label, title, event_type, starts_on, ends_on, is_school_closed) values ($1,'2026-27','Founders Day','holiday','2026-12-10','2026-12-10',true)`, [TA]);

  // ---- inventory: low and zero stock; a real spike; a steady item; an adjustment that is not consumption; too little history
  const item = async (code: string, qty: number, reorder: number) => (await one<{ id: string }>(`insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, reorder_level, updated_at) values ($1,$2,$3,'stationery','pcs',$4,$5,$6) returning id`, [TA, code, `Item ${code}`, qty, reorder, FRESH])).id;
  const txn = (it: string, type: string, qty: number, day: string, approved = false) => q(`insert into public.inventory_transactions (tenant_id, item_id, txn_type, quantity, qty_before, qty_after, recorded_by, approved_by, created_at) values ($1,$2,$3,$4,500,500,$5,$6,$7)`, [TA, it, type, qty, U.principal, approved ? U.admin : null, `${day}T06:00:00Z`]);
  await item("LOW", 3, 10); await item("ZERO", 0, 5);
  const spike = await item("SPIKE", 100, 10), steady = await item("STEADY", 100, 10), thin = await item("THIN", 100, 10);
  for (const day of ["2026-11-27", "2026-11-20", "2026-11-13", "2026-11-06", "2026-10-30"]) { await txn(spike, "issue", 10, day); await txn(steady, "issue", 10, day); }
  await txn(spike, "issue", 40, "2026-12-04"); await txn(spike, "return_to_store", 5, "2026-12-05");
  await txn(steady, "issue", 10, "2026-12-04"); await txn(steady, "adjustment_out", 200, "2026-12-04", true);
  await txn(thin, "issue", 50, "2026-12-04"); await txn(thin, "issue", 5, "2026-11-27");

  // ---- library: two overdue past grace, one inside grace, one returned
  const book = (await one<{ id: string }>(`insert into public.library_books (tenant_id, title, author, category, total_copies, available_copies) values ($1,'Atlas','Author','reference',4,0) returning id`, [TA])).id;
  const loan = (acc: string, due: string, status: string, returned: string | null) => q(`insert into public.library_loans (tenant_id, book_id, borrower_type, staff_id, accession_no, issued_on, due_on, returned_on, status, issued_by, updated_at) values ($1,$2,'staff',$3,$4,'2026-10-01',$5,$6,$7,$8,$9)`, [TA, book, staff[0], acc, due, returned, status, U.principal, FRESH]);
  await loan("ACC1", "2026-11-20", "issued", null); await loan("ACC2", "2026-12-05", "issued", null); await loan("ACC3", "2026-11-01", "returned", "2026-11-02"); await loan("ACC4", "2026-11-01", "issued", null);

  // ---- assets
  const asset = async (tag: string, status: string, amc: string | null) => (await one<{ id: string }>(`insert into public.fixed_assets (tenant_id, asset_tag, name, category, location_label, status, amc_expires_on, ${status === "disposed" ? "disposal_approved_by, disposal_reason, disposed_at, " : ""}updated_at) values ($1,$2,$3,'it_hardware','Lab',$4,$5,${status === "disposed" ? "$8, 'sold', $7, " : ""}$6) returning id`,
    status === "disposed" ? [TA, tag, `Asset ${tag}`, status, amc, FRESH, FRESH, U.principal] : [TA, tag, `Asset ${tag}`, status, amc, FRESH])).id;
  const a1 = await asset("A1", "active", "2026-12-20"), a2 = await asset("A2", "active", null), a3 = await asset("A3", "active", null), a4 = await asset("A4", "disposed", null);
  await asset("A5", "missing", null);
  const maint = (aid: string, reported: string, status: string) => q(`insert into public.asset_maintenance_logs (tenant_id, asset_id, maintenance_type, reported_on, status, logged_by, created_at) values ($1,$2,'repair',$3,$4,$5,$6)`, [TA, aid, reported, status, U.principal, FRESH]);
  await maint(a2, "2026-10-20", "open"); await maint(a3, "2026-09-01", "completed"); await maint(a3, "2026-09-02", "cancelled"); await maint(a4, "2026-09-01", "open");
  await q(`insert into public.asset_custody_logs (tenant_id, asset_id, to_location, to_staff_id, transferred_by, created_at) values ($1,$2,'Room 4',$3,$4,'2026-11-20T06:00:00Z')`, [TA, a1, staff[0], U.principal]);

  // ---- gate: a visitor left signed in since Saturday, one signed in this morning, an approved pickup waiting 4h, five late exits on school days, one on a Sunday
  const visitor = (n: string, at: string) => q(`insert into public.gate_visitors (tenant_id, pass_no, visitor_name, phone, visitor_type, id_proof_type, purpose, status, checked_in_at, logged_by, updated_at) values ($1,$2,$3,'987654321'||right($2, 1),'guest','other','meeting','checked_in',$4,$5,$6)`, [TA, `V-${n}`, `Visitor Secretname${n}`, at, U.principal, FRESH]);
  await visitor("1", "2026-12-05T04:30:00Z"); await visitor("2", "2026-12-07T05:30:00Z");
  // Module 21 refuses a pass without a verified person; these are historic rows for the analytics, so the guard is off only while they are loaded.
  await q(`alter table public.student_gate_passes disable trigger student_gate_passes_reception_guard`);
  const pass = (n: string, student: string, status: string, approvedAt: string | null, exitedAt: string | null) => q(`insert into public.student_gate_passes (tenant_id, pass_no, student_id, pickup_person_name, pickup_person_phone, relationship, reason, verification_method, status, approved_by, approved_at, exited_at, created_by, updated_at) values ($1,$2,$3,'Pickup Secretperson','9123456780','uncle','family','parent_phone_confirmed',$4,$5,$6,$7,$8,$9)`,
    [TA, `P-${n}`, student, status, approvedAt ? U.principal : null, approvedAt, exitedAt, U.principal, FRESH]);
  await pass("w", stud[0]!, "approved", "2026-12-07T02:00:00Z", null);
  for (const [i, d] of ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"].entries()) await pass(`l${i}`, stud[i]!, "exited", `${d}T10:00:00Z`, `${d}T11:40:00Z`);
  await pass("sun", stud[5]!, "exited", "2026-12-06T10:00:00Z", "2026-12-06T11:40:00Z");
  await q(`alter table public.student_gate_passes enable trigger student_gate_passes_reception_guard`);

  // ---- welfare: six different Class 1 students this week against one last week; three Class 2 students (too few to report)
  const visit = (s: string, at: string, comp = "SECRETFEVER") => q(`insert into public.infirmary_visits (tenant_id, academic_session_id, student_id, visited_at, chief_complaint, outcome, recorded_by, created_at) values ($1,$2,$3,$4,$5,'returned_to_class',$6,$7)`, [TA, ids.session, s, at, comp, U.principal, FRESH]);
  for (let i = 0; i < 6; i++) await visit(stud[i]!, `2026-12-0${2 + (i % 4)}T07:00:00Z`);
  await visit(stud[6]!, "2026-11-26T07:00:00Z");
  for (let i = 8; i < 11; i++) await visit(stud[i]!, "2026-12-03T07:00:00Z");
  ids.studentA = stud[0]!;
}, 300_000);

// ----------------------------------------------------------------------------------------------------------------------------------
describe("scanners (pure)", () => {
  const rules = resolveRules([]);
  const day = (date: string, extra: Record<string, unknown> = {}) => ({ date, closed: false, approved_staff: 0, half_day_staff: 0, periods_affected: 0, periods_uncovered: 0, ...extra });

  it("staffing: only approved leave counts, closed days are skipped, partial timetable is said out loud", () => {
    const feed = { active_teaching_staff: 20, timetable_slots_active: 40, pending_total: 2, days: [day("2026-12-08", { approved_staff: 3, periods_affected: 5, periods_uncovered: 4 }), day("2026-12-09", { approved_staff: 9, closed: true }), day("2026-12-10", { approved_staff: 2 })] };
    const out = scanStaffing(feed, rules);
    expect(out.map((d) => d.dedupe_key).sort()).toEqual(["staffing.leave_cluster:2026-12-08", "staffing.uncovered_periods:2026-12-08"]);
    const cluster = out.find((d) => d.rule_id === "staffing.leave_cluster")!;
    expect(cluster.severity).toBe("high");
    expect(cluster.related_keys).toEqual(["staffing.uncovered_periods:2026-12-08"]);
    expect(out.find((d) => d.rule_id === "staffing.uncovered_periods")!.related_keys).toEqual(["staffing.leave_cluster:2026-12-08"]);
    const partial = scanStaffing({ ...feed, timetable_slots_active: 0, pending_total: 0 }, rules);
    expect(partial.map((d) => d.rule_id)).toEqual(["staffing.leave_cluster"]);
    expect(partial[0]!.summary).toMatch(/not assessed/);
    expect(partial[0]!.severity).toBe("attention");
    expect(scanStaffing({ ...feed, pending_total: 5, days: [] }, rules)[0]).toMatchObject({ dedupe_key: "staffing.pending_leave_backlog", severity: "info" });
    expect(scanStaffing({ ...feed, pending_total: 5, days: [] }, rules)[0]!.summary).toMatch(/not counted as an absence/);
  });

  it("inventory: robust spike detection uses equivalent weekly units, history and a ratio floor", () => {
    expect(madSigma([10, 10, 10, 10])).toBe(0);
    const item = (code: string, weeks: number[]) => ({ id: code, code, name: `Item ${code}`, unit: "pcs", weeks });
    const feed = { low_count: 0, spikes: [item("A", [40, 10, 10, 10, 10, 10, 0, 0, 0]), item("B", [12, 10, 10, 10, 10, 10, 0, 0, 0]), item("C", [60, 10, 10, 0, 0, 0, 0, 0, 0]), item("D", [30, 10, 11, 9, 10, 40, 10, 9, 11]), item("E", [0, 10, 10, 10, 10, 10, 10, 10, 10]), item("F", [-5, 10, 10, 10, 10, 10, 10, 10, 10])] };
    const keys = scanInventory(feed, rules).map((d) => d.dedupe_key);
    expect(keys).toContain("inventory.consumption_spike:A");       // clear rise, enough history
    expect(keys).not.toContain("inventory.consumption_spike:B");   // below the ratio floor
    expect(keys).not.toContain("inventory.consumption_spike:C");   // too few observed weeks
    expect(keys).toContain("inventory.consumption_spike:D");       // history has its own outlier; the median still gives 10
    expect(keys).not.toContain("inventory.consumption_spike:E");   // nothing issued now
    expect(keys).not.toContain("inventory.consumption_spike:F");   // returns exceeded issues: not consumption
    const d = scanInventory(feed, rules).find((x) => x.dedupe_key.endsWith(":A"))!;
    expect(`${d.title} ${d.summary}`).not.toMatch(/theft|stolen|wastage|misuse|pilfer/i);
    expect(d.summary).toMatch(/Returns and adjustments are not counted/);
    expect(scanInventory({ low_count: 2, zero_count: 1, low_items: [{ code: "X", name: "Chalk", qty: 0, reorder_level: 5, unit: "box" }], spikes: [] }, rules)[0]).toMatchObject({ severity: "high", dedupe_key: "inventory.low_stock" });
  });

  it("library: the grace period is exclusive and only issued loans are counted", () => {
    expect(scanLibrary({ overdue_days: [1, 3] }, rules)).toEqual([]);
    const one = scanLibrary({ overdue_days: [3, 4] }, rules);
    expect(one).toHaveLength(1);
    expect(one[0]!.evidence).toMatchObject({ count: 1, oldest_days_overdue: 4 });
    const custom = resolveRules([{ rule_id: "library.overdue_loans", rule_version: 1, domain: "library", enabled: true, threshold_json: { grace_days: 10, min_loans: 2, severe_days: 20 }, evaluation_window_days: 1, severity_policy: {} }]);
    expect(scanLibrary({ overdue_days: [11, 12, 25] }, custom)[0]!.evidence).toMatchObject({ count: 3, severe_count: 1, grace_days: 10 });
    expect(scanLibrary({ overdue_days: [11] }, custom)).toEqual([]);
  });

  it("assets: maintenance, contracts, handovers and missing assets are separate prompts with their own thresholds", () => {
    const out = scanAssets({ open_maintenance_ages: [29, 30, 48], amc_days: [10, 31], unacknowledged_transfer_ages: [6, 7], missing_count: 1 }, rules);
    const by = Object.fromEntries(out.map((d) => [d.rule_id, d]));
    expect(by["assets.maintenance_open"]!.evidence).toMatchObject({ count: 2, oldest_days_open: 48 });
    expect(by["assets.amc_expiring"]!.evidence).toMatchObject({ count: 1, soonest_in_days: 10 });
    expect(by["assets.unacknowledged_transfer"]!.evidence).toMatchObject({ count: 1 });
    expect(by["assets.missing"]!.summary).toMatch(/marked as missing/);
    expect(scanAssets({ open_maintenance_ages: [], amc_days: [], unacknowledged_transfer_ages: [], missing_count: 0 }, rules)).toEqual([]);
  });

  it("gate: uses the school's closing time and holidays, to the minute", () => {
    const inside = ["2026-12-07T04:00:00Z"]; // today 09:30 IST
    const at = (iso: string, over: Record<string, unknown> = {}) => scanGate({ inside_since: inside, pending_exit_since: [], exit_times: [], closed_dates: [], ...over }, rules, { now: new Date(iso) });
    expect(at("2026-12-07T12:29:00Z").map((d) => d.rule_id)).toEqual([]);                          // 17:59 IST, before closing 17:30 + 30 min grace
    expect(at("2026-12-07T12:30:00Z").map((d) => d.rule_id)).toEqual(["gate.visitors_after_closing"]); // 18:00 IST
    expect(at("2026-12-07T12:30:00Z", { closed_dates: ["2026-12-07"] }).map((d) => d.rule_id)).toEqual([]);   // a holiday has no closing bell
    const later = resolveRules([{ rule_id: "gate.visitors_after_closing", rule_version: 1, domain: "gate", enabled: true, threshold_json: { closing_time: "20:00", grace_minutes: 0 }, evaluation_window_days: 3, severity_policy: {} }]);
    expect(scanGate({ inside_since: inside, pending_exit_since: [], exit_times: [], closed_dates: [] }, later, { now: new Date("2026-12-07T12:30:00Z") })).toEqual([]);
    expect(at("2026-12-08T03:00:00Z", { inside_since: ["2026-12-07T04:00:00Z"] }).map((d) => d.rule_id)).toEqual(["gate.visitors_after_closing"]); // still in from an earlier day
    const exits = (list: string[], closed: string[] = []) => scanGate({ inside_since: [], pending_exit_since: [], exit_times: list, closed_dates: closed }, rules, { now: NOW }).map((d) => d.rule_id);
    const five = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"].map((d) => `${d}T11:40:00Z`);
    expect(exits(five)).toEqual(["gate.late_pickup_pattern"]);
    expect(exits(five, ["2026-12-04"])).toEqual([]);                                  // a holiday exit is not late pickup
    expect(exits([...five.slice(0, 4), "2026-12-06T11:40:00Z"])).toEqual([]);          // a Sunday exit is not either
    expect(exits(five.map((t) => t.replace("11:40", "11:29")))).toEqual([]);          // 16:59 IST, before 17:00
  });

  it("welfare: groups below the cohort minimum are never reported, and counts below it never appear", () => {
    const g = (over: Record<string, unknown>) => ({ label: "Class 4", enrolled: 30, cur_visits: 6, cur_students: 5, prev_visits: 2, prev_students: 2, ...over });
    expect(scanWelfare({ groups: [g({ cur_students: 4 })], all: {} }, rules)).toEqual([]);                    // 4 children: suppressed
    expect(scanWelfare({ groups: [g({ enrolled: 4 })], all: {} }, rules)).toEqual([]);                        // class smaller than the cohort minimum
    expect(scanWelfare({ groups: [g({ cur_visits: 4 })], all: {} }, rules)).toEqual([]);                      // under the minimum visits
    expect(scanWelfare({ groups: [g({ cur_visits: 5, prev_visits: 3 })], all: {} }, rules)).toEqual([]);     // not twice the previous period
    const hit = scanWelfare({ groups: [g({})], all: {} }, rules);
    expect(hit).toHaveLength(1);
    expect(hit[0]!.evidence).toMatchObject({ group: "Class 4", visit_count: 6, previous_period_visit_count: null, reporting: "aggregate_only" }); // previous count hidden: 2 students < 5
    expect(scanWelfare({ groups: [g({ prev_students: 5 })], all: {} }, rules)[0]!.evidence).toMatchObject({ previous_period_visit_count: 2 });
    expect(`${hit[0]!.title} ${hit[0]!.summary}`).toMatch(/not a finding about any individual/);
  });

  it("data quality: no, stale and failed feeds are alerts and never a clean bill of health", () => {
    const feeds: Partial<Record<ScoredDomain, { feed?: Record<string, unknown>; error?: string }>> = {
      staffing: { feed: { record_count: 10, last_activity_at: "2026-12-06T00:00:00Z" } }, inventory: { feed: { record_count: 0, last_activity_at: null } },
      assets: { feed: { record_count: 5, last_activity_at: "2026-01-01T00:00:00Z" } }, library: { error: "boom" }, gate: { feed: { record_count: 3, last_activity_at: "2026-11-23T05:59:00Z" } }, welfare: { feed: { record_count: 3, last_activity_at: "2026-11-23T06:01:00Z" } },
    };
    const f = assessFreshness(feeds, rules, { now: NOW });
    expect(Object.fromEntries(SCORED_DOMAINS.map((d) => [d, f[d].status]))).toEqual({ staffing: "fresh", gate: "stale", welfare: "fresh", inventory: "no_data", library: "failed", assets: "stale" });
    const alerts = scanDataQuality(f, rules);
    expect(alerts.map((a) => a.dedupe_key).sort()).toEqual(["data_quality.failed:library", "data_quality.no_data:inventory", "data_quality.stale:assets", "data_quality.stale:gate"]);
    expect(alerts.find((a) => a.dedupe_key.includes("no_data"))!.summary).toMatch(/not treated as healthy/);
    expect(alerts.every((a) => a.domain === "data_quality")).toBe(true);
  });

  it("no alert carries a person's name, phone, id or medical detail", () => {
    for (const bad of [{ student_name: "A" }, { guardian_phone: "x" }, { chief_complaint: "fever" }, { student_id: "x" }, { note: "call 9876543210" }, { reason: "x" }]) {
      expect(() => assertPrivacySafe({ domain: "gate", title: "t", summary: "s", evidence: bad }), JSON.stringify(bad)).toThrow(PrivacyViolation);
    }
    expect(() => assertPrivacySafe({ domain: "welfare", title: "t", summary: "s", evidence: { x: "0f8fad5b-d9cb-469f-a165-70867728950e" } })).toThrow(PrivacyViolation);
    expect(() => assertPrivacySafe({ domain: "gate", title: "t", summary: "s", evidence: { count: 3, closing_time: "17:30", items: [{ code: "C", name: "Chalk" }] } })).not.toThrow();
  });
});

// ----------------------------------------------------------------------------------------------------------------------------------
describe("scoring", () => {
  const fresh = (over: Partial<Record<ScoredDomain, DomainFreshness["status"]>> = {}) => Object.fromEntries(SCORED_DOMAINS.map((d) => [d, { status: over[d] ?? "fresh", record_count: 1, last_activity_at: null, age_days: 0, stale_after_days: 30 }])) as Record<ScoredDomain, DomainFreshness>;
  const alert = (domain: ScoredDomain, severity: "info" | "attention" | "high", n = 1) => Array.from({ length: n }, () => ({ domain, severity }));

  it("fresh data with nothing to review scores 100; data that was not assessed never does", () => {
    expect(computeHealth(fresh(), [], 60)).toMatchObject({ overall_score: 100, health_state: "healthy", coverage_pct: 100 });
    const none = computeHealth(fresh({ staffing: "no_data", gate: "stale", welfare: "failed", inventory: "no_data", library: "stale", assets: "failed" }), [], 60);
    expect(none).toMatchObject({ overall_score: null, health_state: "insufficient_data", coverage_pct: 0 });
    expect(Object.values(none.domain_scores).every((s) => s === null)).toBe(true);
    expect(none.explanation[0]).toMatch(/no overall score/);
  });

  it("the coverage minimum is exact and configurable", () => {
    const f = fresh({ staffing: "stale", gate: "stale" });                       // 100 - 25 - 20 = 55% assessed
    expect(computeHealth(f, [], 60)).toMatchObject({ overall_score: null, health_state: "insufficient_data", coverage_pct: 55 });
    expect(computeHealth(f, [], 55)).toMatchObject({ overall_score: 100, coverage_pct: 55 });
    expect(computeHealth(fresh({ staffing: "stale", welfare: "stale" }), [], 60)).toMatchObject({ overall_score: 100, coverage_pct: 60 });
  });

  it("caps each severity so one noisy area cannot drown the rest, and weights stay explainable", () => {
    expect(domainScore(alert("gate", "high", 2))).toBe(50);
    expect(domainScore(alert("gate", "high", 40))).toBe(50);
    expect(domainScore([...alert("gate", "high", 40), ...alert("gate", "attention", 40), ...alert("gate", "info", 40)])).toBe(10);
    expect(domainScore(alert("gate", "attention", 3))).toBe(70);
    expect(domainScore(alert("gate", "info", 2))).toBe(94);
    const h = computeHealth(fresh(), alert("staffing", "high", 100), 60);
    expect(h.domain_scores.staffing).toBe(50);
    expect(h.domain_scores.gate).toBe(100);
    expect(h.overall_score).toBe(88);                                           // 0.25*50 + 0.75*100 = 87.5, rounded
    expect(h.domain_coverage.staffing).toEqual({ status: "assessed_with_alerts", assessed: true, weight: 0.25 });
    expect(computeHealth(fresh({ library: "stale" }), [], 60).domain_coverage.library).toEqual({ status: "stale", assessed: false, weight: 0.1 });
  });

  it("is reproducible and maps scores to states at the edges", () => {
    const a = alert("welfare", "attention", 2), b = computeHealth(fresh(), a, 60);
    expect(computeHealth(fresh(), a, 60)).toEqual(b);
    const state = (n: number) => computeHealth(fresh(), alert("staffing", "high", n).concat(alert("gate", "high", n)), 60);
    expect(computeHealth(fresh(), [], 60).health_state).toBe("healthy");
    expect(state(2).overall_score).toBe(Math.round(0.25 * 50 + 0.2 * 50 + 0.55 * 100));
    expect(state(2).health_state).toBe("attention");
    expect(computeHealth(fresh(), SCORED_DOMAINS.flatMap((d) => alert(d, "high", 1)), 60)).toMatchObject({ overall_score: 75, health_state: "attention" });
    expect(computeHealth(fresh(), SCORED_DOMAINS.flatMap((d) => alert(d, "high", 2)), 60)).toMatchObject({ overall_score: 50, health_state: "at_risk" });
  });

  it("never reads a coverage change as an improvement", () => {
    const snap = (score: number | null, assessed: string[], date = "2026-12-01") => ({ snapshot_date: date, health_state: score === null ? "insufficient_data" : "attention", overall_score: score, computed_at: `${date}T00:00:00Z`,
      domain_coverage_json: Object.fromEntries(SCORED_DOMAINS.map((d) => [d, { assessed: assessed.includes(d) }])) });
    const all = [...SCORED_DOMAINS];
    expect(compareSnapshots(snap(80, all), snap(70, all))).toMatchObject({ comparable: true, delta: 10, coverage_changed: false });
    const dropped = compareSnapshots(snap(90, all.filter((d) => d !== "staffing")), snap(70, all));
    expect(dropped).toMatchObject({ comparable: false, delta: null, coverage_changed: true });
    expect(dropped.note).toMatch(/not an improvement/);
    expect(compareSnapshots(snap(null, []), snap(70, all))).toMatchObject({ comparable: false, delta: null, coverage_changed: true });
    expect(compareSnapshots(snap(80, all), null)).toMatchObject({ available: false, delta: null });
  });
});

// ----------------------------------------------------------------------------------------------------------------------------------
describe("a full scan on a school with data", () => {
  let first: Any;
  it("finds exactly the review prompts the records support, and nothing the rules exclude", async () => {
    first = await svc().runScan(principal);
    const alerts = (await q<Any>(`select * from public.ops_alerts where tenant_id=$1 order by dedupe_key`, [TA]));
    expect(alerts.map((a) => a.dedupe_key)).toEqual([
      "assets.amc_expiring", "assets.maintenance_open", "assets.missing", "assets.unacknowledged_transfer",
      "gate.late_pickup_pattern", "gate.pickup_pending", "gate.visitors_after_closing",
      "inventory.consumption_spike:" + (await one<{ id: string }>(`select id from public.inventory_items where tenant_id=$1 and item_code='SPIKE'`, [TA])).id, "inventory.low_stock",
      "library.overdue_loans", "staffing.leave_cluster:2026-12-08", "staffing.pending_leave_backlog", "staffing.uncovered_periods:2026-12-08",
      "welfare.visit_volume:class:class-1", "welfare.visit_volume:school",
    ].sort());
    const by: Record<string, Any> = Object.fromEntries(alerts.map((a) => [a.dedupe_key.split(":")[0] + (a.dedupe_key.includes("class") ? ":class" : ""), a]));
    expect(by["staffing.leave_cluster"]!.severity).toBe("high");
    expect(by["staffing.leave_cluster"]!.evidence_json).toMatchObject({ approved_leave_staff_count: 3, periods_uncovered: 2, periods_affected: 3 });
    expect(by["staffing.leave_cluster"]!.rule_version).toBe(0);
    expect(by["inventory.low_stock"]).toMatchObject({ severity: "high" });
    expect(by["library.overdue_loans"]!.evidence_json).toMatchObject({ count: 2, oldest_days_overdue: 36 });
    expect(by["assets.maintenance_open"]!.evidence_json).toMatchObject({ count: 1, oldest_days_open: 48 });
    expect(by["gate.visitors_after_closing"]!.evidence_json).toMatchObject({ count: 1 });
    expect(by["gate.pickup_pending"]!.evidence_json).toMatchObject({ count: 1 });
    expect(by["welfare.visit_volume:class"]!.evidence_json).toMatchObject({ group: "Class 1", visit_count: 6 });
    expect(alerts.some((a) => a.dedupe_key.includes("class-2"))).toBe(false);
    expect(alerts.every((a) => a.domain !== "data_quality")).toBe(true);
  });

  it("links related findings and keeps each independently actionable", async () => {
    const c = await one<Any>(`select * from public.ops_alerts where tenant_id=$1 and dedupe_key='staffing.leave_cluster:2026-12-08'`, [TA]);
    const u = await one<Any>(`select * from public.ops_alerts where tenant_id=$1 and dedupe_key='staffing.uncovered_periods:2026-12-08'`, [TA]);
    expect(c.related_alert_ids).toEqual([u.id]);
    expect(u.related_alert_ids).toEqual([c.id]);
    expect(c.status).toBe("open"); expect(u.status).toBe("open");
  });

  it("scores only what was assessed, with the working shown, and stores an immutable snapshot", async () => {
    const s = first.snapshot as Any;
    expect(s.health_state).toBe("attention");
    expect(s.overall_score).toBe(70);
    expect(s.domain_scores_json).toEqual({ staffing: 62, gate: 70, welfare: 80, inventory: 65, library: 90, assets: 67 });
    expect(Object.values(s.domain_coverage_json as Any).every((c: Any) => c.assessed)).toBe(true);
    expect(s.metrics_json.explanation).toHaveLength(6);
    expect(s.ruleset_version).toMatch(/^rs-[0-9a-f]{10}$/);
    expect(s.weights_version).toBe("w1");
    expect(first.run).toMatchObject({ status: "completed", alerts_created: 15, alerts_updated: 0 });
    expect(await denied(as(db, { role: "service_role" }, () => db.query(`update public.ops_health_snapshots set overall_score = 100`)))).toBe("42501");
    expect(await denied(as(db, { role: "service_role" }, () => db.query(`delete from public.ops_health_snapshots`)))).toBe("42501");
  });

  it("puts no name, phone, identifier or medical detail in any alert", async () => {
    const all = JSON.stringify(await q(`select title, summary, evidence_json from public.ops_alerts where tenant_id=$1`, [TA]));
    for (const leak of ["Secretname", "Secretperson", "SECRETFEVER", "9876543210", "9123456780", "Aarav", "Mehta", "Guardian", "98100"]) expect(all, leak).not.toContain(leak);
    expect(all).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
    expect(all).not.toMatch(/\b(theft|stolen|negligen|misconduct|diagnos|suspect|fault|blame)/i);
    const w = JSON.stringify(await q(`select title, summary, evidence_json from public.ops_alerts where tenant_id=$1 and domain='welfare'`, [TA]));
    expect(w).toMatch(/not a finding about any individual/);
    expect(w).not.toContain("Class 2");
  });

  it("keeps the summary honest: latest snapshot, no earlier one to compare with, open counts and a source reference", async () => {
    const s = (await svc().summary(trustee)) as Any;
    expect(s).toMatchObject({ has_snapshot: true, health_state: "attention", overall_score: 70 });
    expect(s.snapshot.coverage_pct).toBe(100);
    expect(s.open_alerts.total).toBe(15);
    expect(s.open_alerts.by_severity).toEqual({ high: 2, attention: 11, info: 2 });
    expect(s.trend.vs_previous.available).toBe(false);
    expect(s.last_successful_scan.run_id).toBe(first.run.id);
  });
});

describe("re-scans, rule edits and alert lifecycle", () => {
  it("a re-scan refreshes active alerts without duplicating them", async () => {
    clock = new Date(NOW.getTime() + 3600_000);
    const second = await svc().runScan(admin);
    expect(second.alerts).toMatchObject({ created: 0, updated: 15, auto_cleared: 0 });
    expect((await one<{ n: number }>(`select count(*)::int n from public.ops_alerts where tenant_id=$1`, [TA])).n).toBe(15);
    const a = await one<Any>(`select occurrence_count, first_seen_at, last_seen_at, version from public.ops_alerts where tenant_id=$1 and dedupe_key='inventory.low_stock'`, [TA]);
    expect(a.occurrence_count).toBe(2);
    expect(new Date(a.last_seen_at).getTime() - new Date(a.first_seen_at).getTime()).toBe(3600_000);
    expect(a.version).toBe(1);
    const s = (await svc().summary(principal)) as Any;
    expect(s.trend.vs_previous).toMatchObject({ available: true, comparable: true, delta: 0, coverage_changed: false });
  });

  it("allows only the legal moves and answers a stale version with a conflict", async () => {
    const alert = await one<Any>(`select id, version from public.ops_alerts where tenant_id=$1 and dedupe_key='library.overdue_loans'`, [TA]);
    const act = (action: string, v: number, extra: Record<string, unknown> = {}, who = principal) => svc().transition(who, alert.id, { action, expected_version: v, ...extra });
    expect(await failCode(act("acknowledge", 99))).toBe("P0409");
    expect(await failCode(act("resolve", alert.version))).toBe("22023");               // a resolution needs a type
    expect(await failCode(act("dismiss", alert.version))).toBe("22023");               // and a dismissal needs a reason
    expect(await failCode(act("acknowledge", alert.version, {}, teacher))).toBe("42501");
    clock = new Date(NOW.getTime() + 3600_000 + 30 * 60_000);
    const acked = (await act("acknowledge", alert.version)) as Any;
    expect(acked).toMatchObject({ status: "acknowledged", version: 2, acknowledged_by: U.principal });
    expect(await failCode(act("acknowledge", 2))).toBe("22023");                       // acknowledged -> acknowledged is not a move
    expect(await failCode(act("acknowledge", 1))).toBe("P0409");                       // a second reviewer holding the old version loses
    const results = await Promise.allSettled([act("resolve", 2, { resolution_type: "completed", note: "Reminders sent" }), act("dismiss", 2, { note: "Handled by the librarian" }, admin)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason as RpcError).code).toBe("P0409");
    const done = await one<Any>(`select status, version, resolution_type from public.ops_alerts where id=$1`, [alert.id]);
    expect(done.version).toBe(3);
    expect(["resolved", "dismissed"]).toContain(done.status);
    expect(await failCode(act("acknowledge", 3))).toBe("22023");                       // closed alerts stay closed
    expect(await failCode(svc().transition(principalB, alert.id, { action: "acknowledge", expected_version: 3 }))).toBe("P0404");
  });

  it("measures time to acknowledge and resolve from the alert's own timestamps", async () => {
    const alert = await one<Any>(`select id, version from public.ops_alerts where tenant_id=$1 and dedupe_key='assets.missing'`, [TA]);
    clock = new Date(NOW.getTime() + 3600_000 + 30 * 60_000);
    await svc().transition(principal, alert.id, { action: "acknowledge", expected_version: alert.version });
    clock = new Date(NOW.getTime() + 3600_000 + 90 * 60_000);
    await svc().transition(principal, alert.id, { action: "resolve", expected_version: alert.version + 1, resolution_type: "completed", note: "Physical check done" });
    const o = ((await svc().summary(principal)) as Any).outcomes;
    expect(o.acknowledged).toBe(2);
    expect(o.avg_minutes_to_acknowledge).toBe(90);                                      // the library alert waited 90 min from first sight, this one 90 min
    expect(o.resolved_by_people).toBeGreaterThanOrEqual(1);
    expect(o.avg_minutes_to_resolve).toBeGreaterThan(0);
  });

  it("never reopens a dismissed alert while it is still seen, and starts fresh only after the quiet window", async () => {
    const a = await one<Any>(`select id, version from public.ops_alerts where tenant_id=$1 and dedupe_key='assets.amc_expiring' and status='open'`, [TA]);
    await svc().transition(principal, a.id, { action: "dismiss", expected_version: a.version, note: "Renewal already planned" });
    clock = new Date(NOW.getTime() + 2 * 3600_000);
    const r = await svc().runScan(principal);
    const rows = await q<Any>(`select status, occurrence_count from public.ops_alerts where tenant_id=$1 and dedupe_key='assets.amc_expiring'`, [TA]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "dismissed" });
    expect(rows[0]!.occurrence_count).toBeGreaterThan(2);
    const snap = r.snapshot as Any;
    expect(snap.domain_scores_json.assets).toBe(70);                                    // the dismissed prompt no longer counts against the score (maintenance, handover and missing remain)
    await q(`update public.ops_alerts set last_seen_at = $2 where id=$1`, [a.id, new Date(clock.getTime() - 40 * 86_400_000).toISOString()]);
    clock = new Date(NOW.getTime() + 3 * 3600_000);
    expect((await svc().runScan(principal)).alerts.created).toBeGreaterThanOrEqual(1);
    expect((await q(`select status from public.ops_alerts where tenant_id=$1 and dedupe_key='assets.amc_expiring' order by created_at`, [TA])).map((x: Any) => x.status)).toEqual(["dismissed", "open"]);
  });

  it("clears an alert on its own, and says so, once the condition is gone and the area was assessed", async () => {
    await q(`update public.inventory_items set current_qty = 50 where tenant_id=$1 and item_code in ('LOW','ZERO')`, [TA]);
    clock = new Date(NOW.getTime() + 4 * 3600_000);
    const r = await svc().runScan(principal);
    expect(r.alerts.auto_cleared).toBeGreaterThanOrEqual(1);
    expect(await one<Any>(`select status, resolution_type, resolution_note from public.ops_alerts where tenant_id=$1 and dedupe_key='inventory.low_stock'`, [TA])).toMatchObject({ status: "resolved", resolution_type: "auto_cleared" });
  });

  it("versions rules without rewriting history, and a disabled rule stops producing alerts", async () => {
    const before = await svc().listRules(principal);
    expect(before.rules.find((x) => x.rule_id === "gate.visitors_after_closing")).toMatchObject({ version: 0, customised: false, enabled: true });
    const oldAlert = await one<Any>(`select id, rule_version from public.ops_alerts where tenant_id=$1 and dedupe_key='gate.visitors_after_closing'`, [TA]);
    expect(oldAlert.rule_version).toBe(0);
    const v1 = (await svc().updateRule(admin, "gate.visitors_after_closing", { threshold_json: { closing_time: "19:00" } })) as Any;
    expect(v1).toMatchObject({ rule_version: 1, threshold_json: { closing_time: "19:00", grace_minutes: 30 } });
    const v2 = (await svc().updateRule(principal, "gate.visitors_after_closing", { enabled: false })) as Any;
    expect(v2).toMatchObject({ rule_version: 2, enabled: false });
    expect((await q(`select rule_version, effective_until is null as current from public.ops_rule_configurations where tenant_id=$1 and rule_id='gate.visitors_after_closing' order by rule_version`, [TA])).map((x: Any) => [x.rule_version, x.current])).toEqual([[1, false], [2, true]]);
    expect(await one<Any>(`select rule_version from public.ops_alerts where id=$1`, [oldAlert.id])).toEqual({ rule_version: 0 });
    const rv = (await svc().listRules(principal)).ruleset_version;
    expect(rv).not.toBe(before.ruleset_version);
    clock = new Date(NOW.getTime() + 5 * 3600_000);
    const r = await svc().runScan(principal);
    expect(r.run.ruleset_version).toBe(rv);
    expect((r.snapshot as Any).ruleset_version).toBe(rv);
    expect(await one<Any>(`select status from public.ops_alerts where id=$1`, [oldAlert.id])).toEqual({ status: "resolved" });
    expect((await q(`select 1 from public.ops_health_snapshots where tenant_id=$1 and ruleset_version=$2`, [TA, before.ruleset_version])).length).toBeGreaterThan(0);
  });

  it("refuses unknown rules, unknown settings and out-of-range values; only the office edits rules", async () => {
    expect(await failCode(svc().updateRule(principal, "nope.rule", { enabled: false }))).toBe("404");
    await expect(svc().updateRule(principal, "gate.pickup_pending", { threshold_json: { max_pending_hours: 0 } })).rejects.toBeInstanceOf(ZodError);
    await expect(svc().updateRule(principal, "gate.pickup_pending", { threshold_json: { surprise: 1 } })).rejects.toBeInstanceOf(ZodError);
    await expect(svc().updateRule(principal, "gate.pickup_pending", {})).rejects.toBeInstanceOf(ZodError);
    await expect(svc().updateRule(principal, "gate.visitors_after_closing", { threshold_json: { closing_time: "25:00" } })).rejects.toBeInstanceOf(ZodError);
    expect(await failCode(svc().updateRule(teacher, "gate.pickup_pending", { enabled: false }))).toBe("42501");
    expect(() => buildRuleUpdate(resolveRules([])["welfare.visit_volume"], { threshold_json: { min_cohort: 1 } })).toThrow(ZodError);
    expect(rulesetVersion(resolveRules([]))).toBe(rulesetVersion(resolveRules([])));
  });
});

// ----------------------------------------------------------------------------------------------------------------------------------
describe("missing, stale and failed data", () => {
  it("a school with no records is not scored and is not called healthy", async () => {
    const r = await svc().runScan(principalB);
    expect(r.snapshot).toMatchObject({ health_state: "insufficient_data", overall_score: null });
    expect(r.run.status).toBe("completed_with_warnings");
    const s = (await svc().summary(principalB)) as Any;
    expect(s).toMatchObject({ has_snapshot: true, health_state: "insufficient_data", overall_score: null });
    expect(s.snapshot.coverage_pct).toBe(0);
    expect(s.message).toMatch(/not assessed/);
    const alerts = await q<Any>(`select dedupe_key, domain, severity from public.ops_alerts where tenant_id=$1`, [TB]);
    expect(alerts).toHaveLength(6);
    expect(alerts.every((a) => a.domain === "data_quality" && a.severity === "info" && a.dedupe_key.startsWith("data_quality.no_data:"))).toBe(true);
    expect(await one<Any>(`select count(*)::int n from public.ops_alerts where tenant_id=$1 and domain <> 'data_quality'`, [TB])).toEqual({ n: 0 });
  });

  it("before any scan the summary says so instead of showing a score", async () => {
    await q(`insert into public.tenants (id, slug, board, name) values ('00000000-0000-4000-8000-0000000000c1', 'school-c', 'CBSE', 'School C')`);
    await q(`insert into auth.users (id) values ('10000000-0000-4000-8000-0000000000c9')`);
    await q(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('00000000-0000-4000-8000-0000000000c1', '10000000-0000-4000-8000-0000000000c9', 'principal', 'active')`);
    const s = (await svc().summary(actor("00000000-0000-4000-8000-0000000000c1", "10000000-0000-4000-8000-0000000000c9", "principal"))) as Any;
    expect(s).toMatchObject({ has_snapshot: false, health_state: "insufficient_data", overall_score: null, last_successful_scan: null });
    expect(s.message).toMatch(/not assessed/);
  });

  it("an unreadable area is reported and left out of the score; the rest is still assessed", async () => {
    clock = new Date(NOW.getTime() + 6 * 3600_000);
    const r = await svc(flaky(["library"])).runScan(principal);
    expect(r.run.status).toBe("completed_with_warnings");
    expect((r.run.errors_json as Any[])[0]).toMatchObject({ domain: "library", code: "feed_unavailable" });
    const s = r.snapshot as Any;
    expect(s.domain_scores_json.library).toBeNull();
    expect(s.domain_coverage_json.library).toMatchObject({ status: "failed", assessed: false });
    expect(s.domain_freshness_json.library.status).toBe("failed");
    expect(await one<Any>(`select severity, status from public.ops_alerts where tenant_id=$1 and dedupe_key='data_quality.failed:library'`, [TA])).toEqual({ severity: "attention", status: "open" });
    // the library prompt is left as it was, not auto-cleared by a feed that could not be read
    expect(await one<Any>(`select status from public.ops_alerts where tenant_id=$1 and dedupe_key='library.overdue_loans'`, [TA])).not.toEqual({ status: "resolved" });
    const noOverdue = (await q<Any>(`select resolution_type from public.ops_alerts where tenant_id=$1 and dedupe_key='library.overdue_loans' and resolution_type='auto_cleared'`, [TA]));
    expect(noOverdue).toHaveLength(0);
    clock = new Date(NOW.getTime() + 7 * 3600_000);
    await svc().runScan(principal);                                                    // the feed recovers: the data-quality prompt clears itself
    expect(await one<Any>(`select status, resolution_type from public.ops_alerts where tenant_id=$1 and dedupe_key='data_quality.failed:library'`, [TA])).toEqual({ status: "resolved", resolution_type: "auto_cleared" });
  });

  it("stale records make an area not assessed instead of quiet", async () => {
    await q(`update public.gate_visitors set updated_at='2026-10-01T00:00:00Z' where tenant_id=$1`, [TA]);
    await q(`update public.student_gate_passes set updated_at='2026-10-01T00:00:00Z' where tenant_id=$1`, [TA]);
    clock = new Date(NOW.getTime() + 8 * 3600_000);
    const r = await svc().runScan(principal);
    const s = r.snapshot as Any;
    expect(s.domain_coverage_json.gate).toMatchObject({ status: "stale", assessed: false });
    expect(s.domain_scores_json.gate).toBeNull();
    expect(s.overall_score).not.toBeNull();                                            // 80% of the weight is still assessed
    expect(await one<Any>(`select count(*)::int n from public.ops_alerts where tenant_id=$1 and status='open' and domain='gate'`, [TA])).toEqual({ n: 2 }); // not cleared by a silent feed
    expect(await one<Any>(`select status from public.ops_alerts where tenant_id=$1 and dedupe_key='data_quality.stale:gate'`, [TA])).toEqual({ status: "open" });
    const sum = (await svc().summary(principal)) as Any;
    expect(sum.trend.vs_previous.coverage_changed).toBe(true);
    expect(sum.trend.vs_previous.delta).toBeNull();                                    // a score that rose because gate dropped out is not reported as better
  });

  it("when no area can be read the scan fails, leaves no snapshot and never reports a score", async () => {
    clock = new Date(NOW.getTime() + 9 * 3600_000);
    const before = (await one<{ n: number }>(`select count(*)::int n from public.ops_health_snapshots where tenant_id=$1`, [TA])).n;
    expect(await failCode(svc(flaky([...SCORED_DOMAINS])).runScan(principal))).toBe("502");
    expect((await one<{ n: number }>(`select count(*)::int n from public.ops_health_snapshots where tenant_id=$1`, [TA])).n).toBe(before);
    expect(await one<Any>(`select status from public.ops_scan_runs where tenant_id=$1 order by started_at desc limit 1`, [TA])).toEqual({ status: "failed" });
    expect((await svc().runs(principal) as Any).items[0].status).toBe("failed");
  });
});

describe("one scan at a time", () => {
  it("refuses a second scan while one is running, and recovers from a dead lock", async () => {
    clock = new Date(NOW.getTime() + 10 * 3600_000);
    const [a, b] = await Promise.allSettled([svc().runScan(principalB), svc().runScan(principalB)]);
    expect([a.status, b.status].filter((s) => s === "fulfilled").length).toBeGreaterThanOrEqual(1);
    const lost = [a, b].find((x) => x.status === "rejected") as PromiseRejectedResult | undefined;
    if (lost) expect((lost.reason as RpcError).code).toBe("P0409");
    const held = (await rpc.rpc("ops_scan_begin", { p_tenant_id: TB, p_actor: U.principalB, p_now: clock.toISOString(), p_data: { scan_type: "full", ruleset_version: "rs-test" } })).data as Any;
    expect(await failCode(svc().runScan(principalB))).toBe("P0409");
    expect((await q(`select 1 from public.ops_scan_runs where tenant_id=$1 and status='running'`, [TB]))).toHaveLength(1);
    await q(`update public.ops_scan_runs set started_at = $2 where id=$1`, [held.id, new Date(clock.getTime() - 3600_000).toISOString()]);
    expect((await svc().runScan(principalB)).run.status).toBe("completed_with_warnings");
    expect(await one<Any>(`select status, errors_json from public.ops_scan_runs where id=$1`, [held.id])).toMatchObject({ status: "failed", errors_json: [{ code: "stale_lock" }] });
    expect(await denied(db.query(`insert into public.ops_scan_runs (tenant_id, ruleset_version, status) values ($1,'x','running'), ($1,'x','running')`, [TA]))).toBe("23505");
  });
});

// ----------------------------------------------------------------------------------------------------------------------------------
describe("isolation and privileges", () => {
  const TABLES = ["ops_rule_configurations", "ops_scan_runs", "ops_health_snapshots", "ops_alerts"];
  const userDb = <T>(userId: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId }, fn);

  it("enables AND forces RLS, tenant_id NOT NULL, tenant-leading indexes, and no client write path", async () => {
    for (const t of TABLES) {
      expect(await one(`select relrowsecurity, relforcerowsecurity from pg_class where oid='public.${t}'::regclass`), t).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
      expect((await one<Any>(`select is_nullable from information_schema.columns where table_schema='public' and table_name=$1 and column_name='tenant_id'`, [t])).is_nullable).toBe("NO");
      for (const stmt of [`delete from public.${t}`, `update public.${t} set tenant_id = tenant_id`, `insert into public.${t} (tenant_id) values ('${TA}')`]) expect(await denied(userDb(U.principal, () => db.query(stmt))), stmt).toBe("42501");
    }
    expect(await q(`select policyname from pg_policies where schemaname='public' and tablename = any($1) and cmd <> 'SELECT'`, [TABLES])).toEqual([]);
    const idx = await q<Any>(`select tablename, indexdef from pg_indexes where schemaname='public' and tablename = any($1) and indexname not like '%pkey'`, [TABLES]);
    for (const t of TABLES) expect(idx.filter((i) => i.tablename === t).every((i) => /\(tenant_id[,)]/.test(i.indexdef)), t).toBe(true);
  });

  it("shows each school only its own rows, and only to the office and trustees, plus an alert assigned to you", async () => {
    expect((await userDb(U.principal, () => db.query(`select 1 from public.ops_alerts`))).rows.length).toBeGreaterThan(0);
    expect((await userDb(U.principal, () => db.query(`select 1 from public.ops_alerts where tenant_id <> $1`, [TA]))).rows).toHaveLength(0);
    expect((await userDb(U.principalB, () => db.query(`select 1 from public.ops_alerts where tenant_id = $1`, [TA]))).rows).toHaveLength(0);
    expect((await userDb(U.trustee, () => db.query(`select 1 from public.ops_health_snapshots`))).rows.length).toBeGreaterThan(0);
    for (const t of TABLES) { expect((await userDb(U.teacher, () => db.query(`select 1 from public.${t}`))).rows, t).toHaveLength(0); expect((await userDb(U.parent, () => db.query(`select 1 from public.${t}`))).rows, t).toHaveLength(0); }
    const open = await one<{ id: string }>(`select id from public.ops_alerts where tenant_id=$1 and status='open' limit 1`, [TA]);
    await q(`update public.ops_alerts set assigned_to=$2 where id=$1`, [open.id, U.teacher]);
    expect((await userDb(U.teacher, () => db.query<{ id: string }>(`select id from public.ops_alerts`))).rows.map((r) => r.id)).toEqual([open.id]);
  });

  it("cross-school reads and changes through the service are refused", async () => {
    const aId = (await one<{ id: string }>(`select id from public.ops_alerts where tenant_id=$1 limit 1`, [TA])).id;
    expect(await failCode(svc().transition(principalB, aId, { action: "acknowledge", expected_version: 1 }))).toBe("P0404");
    expect(((await svc().alerts(principalB)) as Any).items.every((x: Any) => x.tenant_id === TB)).toBe(true);
    expect(await failCode(svc().alerts(teacher))).toBe("42501");
    expect(await failCode(svc().summary(parent))).toBe("42501");
    expect(await failCode(svc().runScan(teacher))).toBe("42501");
    expect(await failCode(svc().runs(parent))).toBe("42501");
  });

  it("keeps every ops function service_role-only with a pinned search_path", async () => {
    const fns = await q<Any>(`select p.proname, p.proconfig, p.prosecdef, has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('service_role', p.oid, 'execute') svc
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'ops\\_%'`);
    expect(fns.length).toBe(11);
    for (const f of fns) { expect(f, f.proname).toMatchObject({ anon: false, auth: false, svc: true, prosecdef: true }); expect((f.proconfig ?? []).some((c: string) => /search_path=/.test(c)), f.proname).toBe(true); }
    expect(await denied(as(db, { role: "authenticated", userId: U.principal }, () => db.query(`select public.ops_summary_data($1,$2,'2026-12-07')`, [TA, U.principal])))).toBe("42501");
  });

  it("refuses alert text that looks like a phone number, and bad enumerations", async () => {
    const ins = (title: string, extra = "") => db.query(`insert into public.ops_alerts (tenant_id, domain, severity, signal_type, rule_id, dedupe_key, title, summary ${extra ? ", status" : ""}) values ($1,'gate','info','observed_exception','r','k-${Math.random()}',$2,'s' ${extra ? `, '${extra}'` : ""})`, [TA, title]);
    expect(await denied(ins("Call 9876543210 now"))).toBe("23514");
    expect(await denied(ins("fine", "reopened"))).toBe("23514");
    expect(await denied(db.query(`insert into public.ops_health_snapshots (tenant_id, scan_run_id, snapshot_date, health_state, overall_score, ruleset_version, weights_version) select tenant_id, id, '2026-12-01', 'healthy', null, 'x', 'w1' from public.ops_scan_runs limit 1`))).toBe("23514");
    expect(await denied(db.query(`insert into public.ops_health_snapshots (tenant_id, scan_run_id, snapshot_date, health_state, overall_score, ruleset_version, weights_version) select tenant_id, id, '2026-12-01', 'insufficient_data', 100, 'x', 'w1' from public.ops_scan_runs limit 1`))).toBe("23514");
  });

  it("holds the permissions to the right roles", () => {
    const who = (p: "ops:read" | "ops:scan" | "ops:alerts_manage" | "ops:rules_manage") => ROLES.filter((r) => can(r, p)).sort();
    expect(who("ops:read")).toEqual(["admin_staff", "principal", "super_admin", "trustee"]);
    for (const p of ["ops:scan", "ops:alerts_manage", "ops:rules_manage"] as const) expect(who(p), p).toEqual(["admin_staff", "principal", "super_admin"]);
  });
});

// ----------------------------------------------------------------------------------------------------------------------------------
describe("ops.health_summary for the AI assistant", () => {
  const ai = () => createAiOrchestratorService(rpc as never, { now: () => clock, deps: { leave: { listRequests: async () => [] }, inventory: { listLowStock: async () => [] }, gate: { listActiveVisitors: async () => [] }, library: { listLoans: async () => [] }, messaging: { list: async () => [] }, timetable: { suggestSubstitutions: async () => [] } } as never });

  it("is read-only, aggregate-only and registered for the two operations agents", async () => {
    const s = ai();
    const tool = s.registry.get("ops.health_summary")!;
    expect(tool.mode).toBe("read");
    expect(tool.requiredPermissions).toEqual(["ops:read"]);
    expect(AGENTS.principal_intelligence.toolIds).toContain("ops.health_summary");
    expect(AGENTS.operations_coordinator.toolIds).toContain("ops.health_summary");
    for (const k of ["teacher_assistant", "student_tutor", "parent_concierge", "admissions_public", "finance_intelligence", "compliance_reviewer"] as const) expect(AGENTS[k].toolIds).not.toContain("ops.health_summary");
    expect(s.registry.list().filter((t) => t.id.startsWith("ops.")).every((t) => t.id === "ops.health_summary" || t.mode === "read")).toBe(true);
  });

  it("reports state, a nullable score, coverage and counts, and nothing that identifies anyone", async () => {
    const s = ai();
    const ctx = await s.context({ tenantId: TA, userId: U.principal });
    const r = await s.registry.invoke("ops.health_summary", {}, ctx);
    const out = r.output as Any;
    expect(out).toMatchObject({ has_snapshot: true, health_state: expect.any(String) });
    expect(Object.keys(out).sort()).toEqual(["coverage", "coverage_pct", "domain_scores", "has_snapshot", "health_state", "last_successful_scan", "message", "open_alert_total", "open_alerts_by_domain", "open_alerts_by_severity", "overall_score", "snapshot_date", "snapshot_id"]);
    expect(r.summary).toMatch(/^Campus health: /);
    expect(r.citations[0]!.source_id).toBe("ops_health_snapshot");
    const text = JSON.stringify(r);
    for (const leak of ["Secretname", "SECRETFEVER", "Aarav", "9876543210"]) expect(text).not.toContain(leak);
    const unscored = ai(); const bctx = await unscored.context({ tenantId: TB, userId: U.principalB });
    const b = await unscored.registry.invoke("ops.health_summary", {}, bctx);
    expect((b.output as Any).overall_score).toBeNull();
    expect(b.summary).toMatch(/not scored/);
    expect(b.summary).not.toMatch(/healthy/i);
  });

  it("is refused for roles without ops:read and is picked from a health question only", async () => {
    const s = ai();
    for (const [u, role] of [[U.teacher, "teacher"], [U.parent, "parent"]] as const) { const c = await s.context({ tenantId: TA, userId: u }); expect(c.role).toBe(role); expect(await failCode(s.registry.invoke("ops.health_summary", {}, c))).toBe("403"); }
    const ctx = await s.context({ tenantId: TA, userId: U.principal });
    const r = await s.orchestrator.orchestrate(ctx, { prompt: "How is campus health and early warning looking?", idempotency_key: "ops-health-eval-0001" });
    expect(r.answer).toMatch(/^Campus health: /);
    expect((r.task.result_json as Any).steps.map((x: Any) => x.tool_id)).toEqual(["ops.health_summary"]);
    const none = await s.orchestrator.orchestrate(ctx, { prompt: "What is the attendance today?", idempotency_key: "ops-health-eval-0002" });
    expect((none.task.result_json as Any).steps.map((x: Any) => x.tool_id)).not.toContain("ops.health_summary");
  });
});
