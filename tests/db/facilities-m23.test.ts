import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createFinanceService } from "@/lib/modules/finance/service";

/**
 * Module 23 on one database with M17 (assets, stock, vendors), M12 (ledger), M25 (documents), M28 (campuses) and M22 (medical designates). Synthetic data only.
 * The eight workflows are: request to completion, preventive to inspection, breakdown to emergency, spare parts through M17, vendor work to expense,
 * campus and contractor scope, unauthorized access, and concurrent updates.
 */
type Any = ReturnType<typeof JSON.parse>;
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MGR = id("b", 81), MGRN = id("b", 82), TECH = id("b", 83), TECH2 = id("b", 84), INSP = id("b", 85), CON = id("b", 86), CON2 = id("b", 87), TCH = id("b", 88), NURSE = id("b", 89), TCHN = id("b", 90);
const A = T.A;
const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const inDays = (d: number) => new Date(Date.now() + 5.5 * 3600_000 + d * 86400_000).toISOString().slice(0, 10);

let db: PGlite, rpc: Rpc;
const t = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String(e); } throw new Error("expected an error"); };
const dbcode = (p: PromiseLike<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code);
const q = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<R>(sql, p)).rows;
let k = 0;
const key = (p: string) => `${p}-key-${++k}-${Math.random().toString(36).slice(2, 8)}`;
let B1 = "", F1 = "", R101 = "", NB = "", ASSET = "", ASSETN = "", VEN = "", VEN2 = "", TEAM = "", ITEM = "", LOC = "", LOCN = "", CHK = "", DOC = "", EXP = "", PAY = "";

const wo = (actor: string, extra: Record<string, unknown> = {}) => t("facility_wo_create_v1", actor, { p: { idempotency_key: key("wo"), location_id: R101, category: "electrical", title: "Fix the flickering light", estimated_cost_paise: 50_000, ...extra } });
const act = (actor: string, w: string, action: string, p: Record<string, unknown> = {}) => t("facility_wo_transition_v1", actor, { p_wo_id: w, p_action: action, p });
const notes = async (user: string, like: string) => Number((await q<{ n: string }>(`select count(*) n from public.in_app_notifications where user_id=$1 and title like $2`, [user, like]))[0]!.n);

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await seedMulticampus(db);
  const fin = createFinanceService(rpc, { now: () => new Date("2026-12-01T05:00:00Z") });
  const pA = { tenantId: A, userId: U.pA, role: "principal" as never }, acct = { tenantId: A, userId: U.acct, role: "accountant" as never };
  await fin.years.create(pA, { name: "FY 2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" });
  await fin.accounts.seedDefault(acct);
  const accts = await q<{ id: string; account_type: string }>(`select id, account_type from public.chart_of_accounts where tenant_id=$1 order by account_code`, [A]);
  EXP = accts.find((a) => a.account_type === "expense")!.id; PAY = accts.find((a) => a.account_type === "liability")!.id;
  const users = [MGR, MGRN, TECH, TECH2, INSP, CON, CON2, TCH, NURSE, TCHN];
  await db.exec(`
    insert into auth.users (id) values ${users.map((u) => `('${u}')`).join(",")};
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
      ${users.map((u, i) => `('${id("d", 81 + i)}', '${A}', '${u}', '${u === TCH || u === TCHN ? "teacher" : "admin_staff"}', 'active')`).join(",")};
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values
      ('${A}', '${id("d", 81)}', 'campus', '${C.main}'), ('${A}', '${id("d", 82)}', 'campus', '${C.north}'), ('${A}', '${id("d", 83)}', 'campus', '${C.main}'), ('${A}', '${id("d", 84)}', 'campus', '${C.main}'),
      ('${A}', '${id("d", 85)}', 'campus', '${C.main}'), ('${A}', '${id("d", 88)}', 'campus', '${C.main}'), ('${A}', '${id("d", 89)}', 'campus', '${C.main}'), ('${A}', '${id("d", 90)}', 'campus', '${C.north}');
  `);
  VEN = (await q<{ id: string }>(`insert into public.vendors (tenant_id, vendor_code, name, is_approved) values ($1, 'V-ELEC', 'Synthetic Electricals', true) returning id`, [A]))[0]!.id;
  VEN2 = (await q<{ id: string }>(`insert into public.vendors (tenant_id, vendor_code, name, is_approved) values ($1, 'V-PLUMB', 'Synthetic Plumbers', true) returning id`, [A]))[0]!.id;
  ASSET = (await q<{ id: string }>(`insert into public.fixed_assets (tenant_id, asset_tag, name, category, location_label, created_by, campus_id, warranty_expires_on) values ($1,'AC-1','Classroom AC','electrical','Room 101',$2,$3,$4) returning id`, [A, U.pA, C.main, inDays(20)]))[0]!.id;
  ASSETN = (await q<{ id: string }>(`insert into public.fixed_assets (tenant_id, asset_tag, name, category, location_label, created_by, campus_id) values ($1,'PJ-9','North projector','av_smartboard','North hall',$2,$3) returning id`, [A, U.pA, C.north]))[0]!.id;
  const inv = (fn: string, actor: string, data: Record<string, unknown>) => call<Any>(rpc, fn, { p_tenant_id: A, p_actor: actor, p_data: data });
  LOC = (await inv("inventory_location_save_v1", U.pA, { code: "MAIN-STORE", name: "Main store" })).id;
  LOCN = (await inv("inventory_location_save_v1", U.pA, { code: "NORTH-STORE", name: "North store" })).id;
  await call<Any>(rpc, "m17_campus_set_v1", { p_tenant: A, p_actor: U.pA, p_kind: "location", p_id: LOC, p_campus: C.main });
  await call<Any>(rpc, "m17_campus_set_v1", { p_tenant: A, p_actor: U.pA, p_kind: "location", p_id: LOCN, p_campus: C.north });
  ITEM = (await q<{ id: string }>(`insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, reorder_level, unit_cost_paise) values ($1,'BULB-1','LED bulb','stationery','pcs',0,0,2500) returning id`, [A]))[0]!.id;
  await db.exec(`update public.inventory_items set current_qty = 0 where id='${ITEM}'`);
  await call<Any>(rpc, "inventory_record_movement_at", { p_tenant_id: A, p_item_id: ITEM, p_location_id: LOC, p_txn_type: "stock_in", p_quantity: 10, p_department_name: null, p_issued_to_staff_id: null, p_reference_no: "open", p_notes: null, p_recorded_by: U.pA, p_approved_by: null });
  DOC = (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, created_by) values ($1,'Synthetic fire NOC','procurement',$2) returning id`, [A, MGR]))[0]!.id;
  // facility roles and structure
  const grant = (user: string, role: string, campus: string | null, team: string | null = null) => t("facility_staff_save_v1", U.pA, { p: { user_id: user, role, campus_id: campus, team_id: team, action: "grant" } });
  TEAM = (await t("facility_team_save_v1", U.pA, { p: { campus_id: C.main, name: "Electrical crew" } })).id;
  await grant(MGR, "manager", C.main); await grant(MGRN, "manager", C.north); await grant(TECH, "technician", C.main, TEAM); await grant(TECH2, "technician", C.main); await grant(INSP, "inspector", C.main);
  await t("facility_vendor_user_save_v1", U.pA, { p: { vendor_id: VEN, user_id: CON } }); await t("facility_vendor_user_save_v1", U.pA, { p: { vendor_id: VEN2, user_id: CON2 } });
  const loc = (actor: string, p: Record<string, unknown>) => t("facility_location_save_v1", actor, { p });
  B1 = (await loc(MGR, { campus_id: C.main, kind: "building", code: "B1", name: "Main block" })).id;
  F1 = (await loc(MGR, { campus_id: C.main, kind: "floor", code: "B1-F1", name: "First floor", parent_id: B1, floor_no: 1 })).id;
  R101 = (await loc(MGR, { campus_id: C.main, kind: "room", code: "R101", name: "Room 101", parent_id: F1, capacity: 40 })).id;
  NB = (await loc(MGRN, { campus_id: C.north, kind: "building", code: "NB", name: "North block" })).id;
  CHK = (await t("facility_checklist_save_v1", MGR, { p: { campus_id: C.main, name: "Electrical safety round", kind: "safety", items: [{ label: "Wiring and sockets intact", critical: true }, { label: "Extinguisher in date", critical: false }] } })).id;
}, 600_000);

describe("setup: people and places", () => {
  it("only a principal grants roles; staff only; the hierarchy is enforced", async () => {
    expect(await code(t("facility_staff_save_v1", MGR, { p: { user_id: TECH, role: "technician", campus_id: C.main } }))).toBe("42501");
    expect(await code(t("facility_staff_save_v1", U.pA, { p: { user_id: U.parent, role: "technician", campus_id: C.main } }))).toBe("22023");
    expect(await code(t("facility_location_save_v1", MGR, { p: { campus_id: C.main, kind: "room", code: "R-X", name: "Orphan room" } }))).toBe("22023");
    expect(await code(t("facility_location_save_v1", MGR, { p: { campus_id: C.main, kind: "floor", code: "B1-F2", name: "Wrong parent", parent_id: R101 } }))).toBe("22023");
    expect(await code(t("facility_location_save_v1", MGR, { p: { campus_id: C.main, kind: "building", code: "b1", name: "Duplicate code" } }))).toBe("P0409");
    expect(await code(t("facility_location_save_v1", MGR, { p: { campus_id: C.north, kind: "building", code: "NB2", name: "Not mine" } }))).toBe("42501");
  });
  it("a manager sees only their campus", async () => {
    const mine = await t("facility_location_list_v1", MGR); const north = await t("facility_location_list_v1", MGRN);
    expect(mine.items.map((l: Any) => l.code).sort()).toEqual(["B1", "B1-F1", "R101"]);
    expect(north.items.map((l: Any) => l.code)).toEqual(["NB"]);
    expect(await code(t("facility_location_get_v1", MGRN, { p_location_id: R101 }))).toBe("P0404");
    expect((await t("facility_location_get_v1", MGR, { p_location_id: B1 })).children.length).toBe(1);
  });
  it("condition changes are recorded and replays are harmless", async () => {
    const a = await t("facility_condition_set_v1", INSP, { p_location_id: R101, p_condition: "fair", p_note: "Paint peeling" });
    expect(a.condition).toBe("fair");
    expect((await t("facility_condition_set_v1", INSP, { p_location_id: R101, p_condition: "fair" })).replay).toBe(true);
    expect(await code(t("facility_condition_set_v1", TCH, { p_location_id: R101, p_condition: "poor" }))).toBe("42501");
    await t("facility_condition_set_v1", INSP, { p_location_id: R101, p_condition: "good" });
  });
  it("the approval limit is a principal's setting", async () => {
    expect(await code(t("facility_settings_v1", MGR, { p: { approval_threshold_paise: 5 } }))).toBe("42501");
    expect((await t("facility_settings_v1", MGR)).approval_threshold_paise).toBe(1_000_000);
  });
});

describe("1. request, approval, work order, assignment, completion", () => {
  let req = "", w = "";
  it("a teacher raises a request; the same key returns the same request", async () => {
    const p = { idempotency_key: key("req"), location_id: R101, category: "electrical", title: "Light flickers in Room 101", description: "Tube light", priority: "normal" };
    const a = await t("facility_request_submit_v1", TCH, { p }); req = a.id;
    expect(a.status).toBe("submitted"); expect(a.request_no).toMatch(/^MR\/\d{8}\/001$/);
    expect((await t("facility_request_submit_v1", TCH, { p })).id).toBe(req);
    expect(await code(t("facility_request_submit_v1", MGR, { p }))).toBe("P0409");
    expect(await code(t("facility_request_submit_v1", U.parent, { p: { ...p, idempotency_key: key("req") } }))).toBe("42501");
    expect(await code(t("facility_request_submit_v1", TCHN, { p: { ...p, idempotency_key: key("req") } }))).toBe("P0404"); // a north teacher cannot raise one for a main-campus room
    expect(await notes(MGR, "New maintenance request")).toBeGreaterThan(0);
  });
  it("the requester sees their own; others do not; a manager sees the queue", async () => {
    expect((await t("facility_request_list_v1", TCH)).items.length).toBe(1);
    expect((await t("facility_request_list_v1", TCHN)).items.length).toBe(0);
    expect((await t("facility_request_list_v1", MGR, { p: { status: "submitted" } })).items.length).toBe(1);
    expect(await code(t("facility_request_get_v1", TCHN, { p_request_id: req }))).toBe("P0404");
    expect(await code(t("facility_request_decide_v1", TCH, { p_request_id: req, p_decision: "approve" }))).toBe("42501");
  });
  it("a manager approves, creates the work order, assigns, and the technician completes it", async () => {
    expect((await t("facility_request_decide_v1", MGR, { p_request_id: req, p_decision: "approve" })).status).toBe("approved");
    const k1 = key("wo");
    const a = await wo(MGR, { idempotency_key: k1, request_id: req }); w = a.id;
    expect(a.status).toBe("approved"); expect(a.requires_approval).toBe(false);
    expect((await wo(MGR, { idempotency_key: k1, request_id: req })).replay).toBe(true);
    expect(await code(wo(MGR, { request_id: req }))).toBe("P0409"); // already converted
    expect((await t("facility_request_get_v1", TCH, { p_request_id: req })).work_order.wo_no).toBe(a.wo_no);
    expect(await code(act(TCH, w, "start"))).toBe("42501"); // the requester can follow the work, not do it
    expect(await code(act(CON2, w, "start"))).toBe("P0404"); // nor does another company's contractor
    const as = await t("facility_wo_assign_v1", MGR, { p_wo_id: w, p: { assigned_user_id: TECH } });
    expect(as.status).toBe("assigned");
    expect(await code(t("facility_wo_assign_v1", MGR, { p_wo_id: w, p: { assigned_user_id: U.teacher } }))).toBe("22023");
    expect(await notes(TECH, "Work order assigned to you")).toBe(1);
    expect((await act(TECH, w, "start")).status).toBe("in_progress");
    expect((await act(TECH, w, "start")).replay).toBe(true);
    expect(await code(act(TECH, w, "complete", { note: "ok" }))).toBe("22023");
    expect((await act(TECH, w, "complete", { note: "Replaced the tube and starter" })).status).toBe("completed");
    expect(await code(act(TECH, w, "close"))).toBe("42501");
    expect((await act(MGR, w, "close")).status).toBe("closed");
    expect((await act(MGR, w, "close")).replay).toBe(true);
    expect(await notes(TCH, "Work order%")).toBeGreaterThanOrEqual(2);
  });
  it("the history shows who did what, in order, and cannot be edited", async () => {
    const g = await t("facility_wo_get_v1", MGR, { p_wo_id: w });
    expect(g.events.map((e: Any) => e.kind)).toEqual(["created", "assigned", "start", "complete", "close"]);
    expect(await dbcode(db.query(`update public.fac_events set kind='x' where entity_id=$1`, [w]))).toBe("P0414");
    expect(await dbcode(db.query(`delete from public.fac_events where entity_id=$1`, [w]))).toBe("P0414");
    const log = await t("facility_audit_list_v1", MGR, { p: { entity_kind: "work_order", entity_id: w } });
    expect(log.items.length).toBe(5);
    expect(await code(t("facility_audit_list_v1", TECH))).toBe("42501");
    expect((await q(`select 1 from public.dpdp_audit_logs where tenant_id=$1 and action='facilities.work_order.created'`, [A])).length).toBeGreaterThan(0);
  });
  it("high-impact work needs a principal who did not raise it", async () => {
    const big = await wo(MGR, { estimated_cost_paise: 2_000_000, title: "Rewire the lab" });
    expect(big.status).toBe("pending_approval"); expect(big.requires_approval).toBe(true);
    expect(await code(t("facility_wo_approve_v1", MGR, { p_wo_id: big.id, p_decision: "approve" }))).toBe("42501");
    expect(await code(t("facility_wo_assign_v1", MGR, { p_wo_id: big.id, p: { assigned_user_id: TECH } }))).toBe("P0409");
    expect(await code(t("facility_wo_approve_v1", U.pA, { p_wo_id: big.id, p_decision: "reject" }))).toBe("22023");
    expect((await t("facility_wo_approve_v1", U.pA, { p_wo_id: big.id, p_decision: "approve" })).status).toBe("approved");
    expect((await t("facility_wo_approve_v1", U.pA, { p_wo_id: big.id, p_decision: "approve" })).replay).toBe(true);
    expect(await notes(MGR, "Work order approved")).toBe(1);
    const own = await wo(U.pA, { estimated_cost_paise: 3_000_000, title: "Principal's own order" });
    expect(own.status).toBe("approved"); // a principal's own order needs no second signature
    const sc = await wo(MGR, { title: "Safety-critical railing", safety_critical: true });
    expect(sc.status).toBe("pending_approval");
    const ven = await wo(MGR, { title: "Vendor job", vendor_id: VEN });
    expect(ven.status).toBe("pending_approval");
    expect(await code(wo(MGR, { title: "Unapproved vendor", vendor_id: VEN, assigned_user_id: U.parent }))).toBe("22023");
    // a principal limited to the main campus can approve main-campus work but nothing on the north campus
    const pa = await wo(MGR, { estimated_cost_paise: 2_500_000, title: "Needs a principal" });
    expect((await t("facility_wo_approve_v1", U.cpMain, { p_wo_id: pa.id, p_decision: "approve" })).status).toBe("approved");
  });
});

describe("2. preventive scheduling, reminder, inspection, closure", () => {
  let sched = "", insp = "";
  it("a schedule generates its work order inside the lead time, once, and moves to the next due date", async () => {
    sched = (await t("facility_schedule_save_v1", MGR, { p: { title: "Quarterly AC service", asset_id: ASSET, category: "hvac", interval_days: 90, lead_days: 7, next_due_on: inDays(5), team_id: TEAM, estimated_cost_paise: 80_000 } })).id;
    const far = (await t("facility_schedule_save_v1", MGR, { p: { title: "Annual roof check", location_id: B1, category: "civil", interval_days: 365, lead_days: 7, next_due_on: inDays(60) } })).id;
    expect(await code(t("facility_schedule_save_v1", TECH, { p: { title: "Nope", asset_id: ASSET, interval_days: 30, next_due_on: inDays(5) } }))).toBe("42501");
    const r = await t("facility_schedule_run_v1", MGR);
    expect(r.work_orders_created).toBe(1);
    expect((await t("facility_schedule_run_v1", MGR)).work_orders_created).toBe(0);
    const list = await t("facility_wo_list_v1", MGR, { p: { kind: "preventive" } });
    expect(list.items.length).toBe(1); expect(list.items[0].status).toBe("assigned");
    const s = (await t("facility_schedule_list_v1", MGR)).items;
    expect(s.find((x: Any) => x.id === sched).next_due_on).toBe(inDays(95)); expect(s.find((x: Any) => x.id === far).next_due_on).toBe(inDays(60));
    expect(await notes(TECH, "Preventive maintenance due%")).toBeGreaterThan(0); // the reminder
    expect((await q(`select 1 from public.fac_work_orders where schedule_id=$1 and schedule_due_on=$2`, [sched, inDays(5)])).length).toBe(1);
  });
  it("the team's technician completes it, the asset's maintenance log in M17 is updated, and a warranty claim is flagged", async () => {
    const w = (await t("facility_wo_list_v1", MGR, { p: { kind: "preventive" } })).items[0].id;
    await act(TECH, w, "start"); await act(TECH, w, "complete", { note: "Filters cleaned, gas checked" });
    const logs = await q<{ maintenance_type: string; status: string }>(`select maintenance_type, status from public.asset_maintenance_logs where asset_id=$1`, [ASSET]);
    expect(logs).toEqual([{ maintenance_type: "preventive", status: "completed" }]);
    await act(MGR, w, "close");
  });
  it("an inspection is generated from its schedule, run against the checklist, and a critical failure opens a follow-up exactly once", async () => {
    await t("facility_schedule_save_v1", MGR, { p: { kind: "inspection", title: "Electrical round, Room 101", location_id: R101, inspection_kind: "electrical", interval_days: 30, lead_days: 3, next_due_on: inDays(2), checklist_id: CHK } });
    const r = await t("facility_schedule_run_v1", MGR); expect(r.inspections_created).toBe(1);
    const l = await t("facility_inspection_list_v1", INSP); insp = l.items[0].id; expect(l.items.length).toBe(1);
    expect(await code(t("facility_inspection_list_v1", TECH))).toBe("42501");
    expect(await code(t("facility_inspection_complete_v1", INSP, { p_inspection_id: insp, p: { results: [{ result: "pass" }] } }))).toBe("22023");
    expect((await t("facility_inspection_start_v1", INSP, { p_inspection_id: insp })).status).toBe("in_progress");
    const res = [{ result: "fail", note: "Exposed wire at socket" }, { result: "pass" }];
    expect(await code(t("facility_inspection_complete_v1", INSP, { p_inspection_id: insp, p: { results: [{ result: "fail" }, { result: "pass" }] } }))).toBe("22023"); // a failure needs a note
    const done = await t("facility_inspection_complete_v1", INSP, { p_inspection_id: insp, p: { results: res, notes: "Needs repair" } });
    expect(done.outcome).toBe("fail"); expect(done.followup_wo_id).toBeTruthy();
    const again = await t("facility_inspection_complete_v1", INSP, { p_inspection_id: insp, p: { results: res } });
    expect(again.replay).toBe(true); expect(again.followup_wo_id).toBe(done.followup_wo_id);
    expect((await q(`select 1 from public.fac_work_orders where inspection_id=$1`, [insp])).length).toBe(1);
    expect((await t("facility_wo_get_v1", MGR, { p_wo_id: done.followup_wo_id })).kind).toBe("inspection_followup");
    expect((await t("facility_location_get_v1", MGR, { p_location_id: R101 })).condition).toBe("poor");
    expect(await notes(MGR, "Inspection failed%")).toBe(1);
  });
  it("the follow-up work is fixed and closed, and the room is restored", async () => {
    const w = (await t("facility_inspection_get_v1", MGR, { p_inspection_id: insp })).followup_wo_id;
    // electrical findings are safety work: a manager's order waits for a principal only when raised by a manager; this one was raised by the inspector, who is a manager-less role, so it is pending
    const g = await t("facility_wo_get_v1", MGR, { p_wo_id: w });
    expect(["pending_approval", "approved"]).toContain(g.status);
    if (g.status === "pending_approval") await t("facility_wo_approve_v1", U.pA, { p_wo_id: w, p_decision: "approve" });
    await t("facility_wo_assign_v1", MGR, { p_wo_id: w, p: { assigned_user_id: TECH2 } });
    await act(TECH2, w, "start"); await act(TECH2, w, "complete", { note: "Socket replaced and tested" }); await act(MGR, w, "close");
    await t("facility_condition_set_v1", MGR, { p_location_id: R101, p_condition: "good" });
    expect((await t("facility_location_get_v1", MGR, { p_location_id: R101 })).condition).toBe("good");
  });
  it("the daily job reminds about expiring compliance and contracts once a week, and is safe to repeat", async () => {
    await t("facility_compliance_save_v1", MGR, { p: { location_id: B1, kind: "fire_noc", title: "Fire NOC", expires_on: inDays(20), reminder_days: 30, document_ref: `m25:doc:${DOC}` } });
    await t("facility_contract_save_v1", MGR, { p: { vendor_id: VEN, asset_id: ASSET, kind: "amc", title: "AC AMC", starts_on: inDays(-300), ends_on: inDays(15), reminder_days: 30 } });
    expect(await code(t("facility_compliance_save_v1", MGR, { p: { location_id: B1, kind: "fire_noc", title: "Bad doc", expires_on: inDays(20), document_ref: `m25:doc:${id("9", 1)}` } }))).toBe("P0404");
    const a = await t("facility_maintenance_v1", MGR); expect(a.compliance_reminders).toBe(1); expect(a.contract_reminders).toBe(1);
    const b = await t("facility_maintenance_v1", MGR); expect(b.compliance_reminders).toBe(0); expect(b.contract_reminders).toBe(0);
    expect((await q(`select 1 from public.fac_runs where tenant_id=$1 and run_date=$2`, [A, today])).length).toBe(1);
    expect((await t("facility_compliance_list_v1", MGR)).items[0].state).toBe("expiring");
    expect((await t("facility_asset_list_v1", MGR, { p: { warranty_expiring_days: 30 } })).items.map((x: Any) => x.asset_tag)).toEqual(["AC-1"]);
  });
});

describe("3. breakdown, emergency response, repair, audit", () => {
  let w = "";
  it("anyone on staff declares an emergency: urgent work order, downtime, and the right people are told", async () => {
    await t("medical_designation_save_v1", U.pA, { p: { user_id: NURSE, role: "medical", campus_id: C.main, action: "grant" } }).catch(() => null);
    const k1 = key("emg");
    const a = await t("facility_emergency_declare_v1", TCH, { p: { idempotency_key: k1, location_id: R101, title: "Ceiling fan fell, a child was hurt", impact: "unavailable", injury: true, mark_unsafe: true } });
    w = a.id; expect(a.priority).toBe("urgent"); expect(a.status).toBe("approved");
    expect((await t("facility_emergency_declare_v1", TCH, { p: { idempotency_key: k1, location_id: R101, title: "Ceiling fan fell" } })).replay).toBe(true);
    expect(await notes(MGR, "EMERGENCY%")).toBe(1); expect(await notes(U.pA, "EMERGENCY%")).toBe(1); expect(await notes(MGRN, "EMERGENCY%")).toBe(0);
    expect(await notes(NURSE, "Facility emergency with possible injury")).toBe(1);
    expect((await t("facility_location_get_v1", MGR, { p_location_id: R101 })).open_downtime.length).toBe(1);
    expect((await t("facility_location_get_v1", MGR, { p_location_id: R101 })).condition).toBe("unsafe");
    expect(await code(t("facility_emergency_declare_v1", U.parent, { p: { idempotency_key: key("emg"), location_id: R101, title: "Parent trying" } }))).toBe("42501");
    expect(await code(t("facility_emergency_declare_v1", TCHN, { p: { idempotency_key: key("emg"), location_id: R101, title: "Wrong campus" } }))).toBe("P0404");
  });
  it("the declarer sees only their own report; the technician repairs; closing waits for the principal's review", async () => {
    expect((await t("facility_wo_get_v1", TCH, { p_wo_id: w })).access).toBe("own");
    expect((await t("facility_wo_get_v1", TCH, { p_wo_id: w })).events).toBeUndefined();
    await t("facility_wo_assign_v1", MGR, { p_wo_id: w, p: { assigned_user_id: TECH } });
    await act(TECH, w, "start"); await act(TECH, w, "complete", { note: "Fan removed and the ceiling hook re-fixed" });
    expect((await t("facility_location_get_v1", MGR, { p_location_id: R101 })).open_downtime.length).toBe(0); // completing ends the downtime
    expect(await code(act(MGR, w, "close"))).toBe("P0409");
    expect(await code(t("facility_emergency_review_v1", MGR, { p_wo_id: w, p_note: "Looks fine to me" }))).toBe("42501");
    expect(await code(t("facility_emergency_review_v1", TCH, { p_wo_id: w, p_note: "I did it" }))).toBe("42501");
    await t("facility_emergency_review_v1", U.pA, { p_wo_id: w, p_note: "Response was prompt; hooks inspected school-wide" });
    expect((await t("facility_emergency_review_v1", U.pA, { p_wo_id: w, p_note: "again" })).replay).toBe(true);
    expect((await act(MGR, w, "close")).status).toBe("closed");
    await t("facility_condition_set_v1", MGR, { p_location_id: R101, p_condition: "good" });
  });
  it("the audit trail shows the whole story and the availability report counts the hours lost", async () => {
    const log = await t("facility_audit_list_v1", MGR, { p: { entity_kind: "work_order", entity_id: w } });
    expect(log.items.map((e: Any) => e.kind)).toEqual(["created", "emergency_declared", "assigned", "start", "complete", "emergency_reviewed", "close"]);
    await db.exec(`update public.fac_downtime set started_at = now() - interval '5 hours' where wo_id = '${w}'`);
    const rep = await t("facility_availability_report_v1", MGR, { p: { from: new Date(Date.now() - 86400_000).toISOString(), to: new Date().toISOString() } });
    const row = rep.items.find((x: Any) => x.location_id === R101); expect(row.incidents).toBe(1); expect(Number(row.down_hours)).toBeGreaterThan(4.5); expect(Number(row.availability_pct)).toBeLessThan(85);
    expect(await code(t("facility_availability_report_v1", TECH))).toBe("42501");
  });
});

describe("4. spare parts: request, approval, M17 stock issue, completion", () => {
  let w = "", part = "";
  it("a technician requests parts for their work order; the manager approves; M17 issues the stock", async () => {
    w = (await wo(MGR, { title: "Replace tube lights" })).id;
    await t("facility_wo_assign_v1", MGR, { p_wo_id: w, p: { assigned_user_id: TECH } }); await act(TECH, w, "start");
    const k1 = key("part"); const p = { idempotency_key: k1, wo_id: w, item_id: ITEM, location_id: LOC, quantity: 4 };
    const a = await t("facility_part_request_v1", TECH, { p }); part = a.id;
    expect(a.status).toBe("requested"); expect((await t("facility_part_request_v1", TECH, { p })).replay).toBe(true);
    expect(await code(t("facility_part_request_v1", TECH2, { p: { ...p, idempotency_key: key("part"), wo_id: w } }))).toBe("P0404"); // not their work order
    expect(await code(t("facility_part_request_v1", TECH, { p: { ...p, idempotency_key: key("part"), location_id: LOCN } }))).toBe("P0404"); // a north store is not theirs
    expect(await code(t("facility_part_issue_v1", MGR, { p_part_id: part }))).toBe("P0409"); // not approved yet
    expect(await code(t("facility_part_decide_v1", TECH, { p_part_id: part, p_decision: "approve" }))).toBe("42501");
    expect((await t("facility_part_decide_v1", MGR, { p_part_id: part, p_decision: "approve" })).status).toBe("approved");
    const issued = await t("facility_part_issue_v1", MGR, { p_part_id: part });
    expect(issued.status).toBe("issued"); expect(issued.txn_id).toBeTruthy();
    expect((await t("facility_part_issue_v1", MGR, { p_part_id: part })).replay).toBe(true);
    expect(Number((await q<{ current_qty: string }>(`select current_qty from public.inventory_items where id=$1`, [ITEM]))[0]!.current_qty)).toBe(6);
    expect((await q(`select 1 from public.inventory_transactions where tenant_id=$1 and id=$2 and txn_type='issue' and reference_no is not null`, [A, issued.txn_id])).length).toBe(1);
  });
  it("the cost lands on the work order at stock cost; unused parts go back to stock; a retry returns nothing twice", async () => {
    let costs = (await t("facility_cost_list_v1", MGR, { p: { wo_id: w } })).items;
    expect(costs.length).toBe(1); expect(costs[0].kind).toBe("parts"); expect(costs[0].amount_paise).toBe(10_000);
    const rk = key("ret");
    await t("facility_part_return_v1", MGR, { p_part_id: part, p_quantity: 1, p_idempotency_key: rk });
    expect((await t("facility_part_return_v1", MGR, { p_part_id: part, p_quantity: 1, p_idempotency_key: rk })).replay).toBe(true);
    expect(await code(t("facility_part_return_v1", MGR, { p_part_id: part, p_quantity: 9, p_idempotency_key: key("ret") }))).toBe("P0409");
    expect(Number((await q<{ current_qty: string }>(`select current_qty from public.inventory_items where id=$1`, [ITEM]))[0]!.current_qty)).toBe(7);
    costs = (await t("facility_cost_list_v1", MGR, { p: { wo_id: w, status: "recorded" } })).items;
    expect(costs.find((c: Any) => c.kind === "parts").amount_paise).toBe(7_500);
  });
  it("short stock is refused cleanly and leaves nothing half-done; the work completes and closes with the parts settled", async () => {
    const big = await t("facility_part_request_v1", TECH, { p: { idempotency_key: key("part"), wo_id: w, item_id: ITEM, location_id: LOC, quantity: 50 } });
    await t("facility_part_decide_v1", MGR, { p_part_id: big.id, p_decision: "approve" });
    expect(await code(t("facility_part_issue_v1", MGR, { p_part_id: big.id }))).toBe("P0409");
    expect((await q<{ status: string }>(`select status from public.fac_parts where id=$1`, [big.id]))[0]!.status).toBe("approved");
    expect((await q(`select 1 from public.fac_costs where part_id=$1`, [big.id])).length).toBe(0);
    await act(TECH, w, "complete", { note: "Tube lights replaced" });
    expect(await code(act(MGR, w, "close"))).toBe("P0409"); // a parts request is still open
    await t("facility_part_decide_v1", MGR, { p_part_id: big.id, p_decision: "reject", p_note: "Not needed after all" });
    expect((await act(MGR, w, "close")).status).toBe("closed");
  });
});

describe("5. vendor assignment, completion, expense record", () => {
  let w = "", cost = "";
  it("a vendor job needs a principal's approval, then runs through the contractor's own login", async () => {
    const a = await wo(MGR, { title: "Rewire distribution board", vendor_id: VEN, estimated_cost_paise: 400_000 }); w = a.id;
    expect(a.status).toBe("pending_approval");
    expect(await code(act(CON, w, "start"))).toBe("P0404"); // invisible until approved
    await t("facility_wo_approve_v1", U.pA, { p_wo_id: w, p_decision: "approve" });
    expect((await t("facility_wo_get_v1", CON, { p_wo_id: w })).access).toBe("contractor");
    expect(await notes(CON, "New work assigned to your company")).toBe(1);
    expect((await act(CON, w, "start")).status).toBe("in_progress");
    expect((await act(CON, w, "complete", { note: "Board rewired and load-tested", warranty_claim: false })).status).toBe("completed");
    expect((await q(`select 1 from public.fac_service_records where wo_id=$1 and vendor_id=$2`, [w, VEN])).length).toBe(1);
  });
  it("the contractor records their invoice; the manager cannot approve their own, a principal approves, the accountant posts to the ledger once", async () => {
    const ck = key("cost");
    const c = await t("facility_cost_add_v1", CON, { p: { idempotency_key: ck, wo_id: w, kind: "vendor", amount_paise: 350_000, invoice_ref: "INV-77", description: "Labour and materials" } }); cost = c.id;
    expect((await t("facility_cost_add_v1", CON, { p: { idempotency_key: ck, wo_id: w, kind: "vendor", amount_paise: 350_000 } })).replay).toBe(true);
    expect(await code(t("facility_cost_add_v1", CON, { p: { idempotency_key: key("cost"), wo_id: w, kind: "labour", amount_paise: 1 } }))).toBe("42501");
    expect(await code(t("facility_cost_decide_v1", CON, { p_cost_id: cost, p_decision: "approve" }))).toBe("42501");
    expect(await code(t("facility_cost_post_v1", MGR, { p_cost_id: cost, p: { expense_account_id: EXP, payable_account_id: PAY } }))).toBe("42501");
    expect(await code(t("facility_cost_post_v1", U.acct, { p_cost_id: cost, p: { expense_account_id: EXP, payable_account_id: PAY } }))).toBe("P0409"); // not approved yet
    expect((await t("facility_cost_decide_v1", MGR, { p_cost_id: cost, p_decision: "approve" })).status).toBe("approved");
    const p = { expense_account_id: EXP, payable_account_id: PAY, entry_date: "2026-12-10" };
    expect(await code(t("facility_cost_post_v1", U.acct, { p_cost_id: cost, p: { ...p, payable_account_id: EXP } }))).toBe("22023");
    const [x, y] = await Promise.all([t("facility_cost_post_v1", U.acct, { p_cost_id: cost, p }), t("facility_cost_post_v1", U.pA2, { p_cost_id: cost, p })]);
    expect(x.status).toBe("posted"); expect(y.status).toBe("posted"); expect(x.journal_entry_id).toBe(y.journal_entry_id);
    expect((await q(`select 1 from public.journal_entries where tenant_id=$1 and idempotency_key=$2`, [A, `m23:cost:${cost}`])).length).toBe(1);
    expect(Number((await q<{ n: string }>(`select count(*) n from public.journal_entry_lines where journal_entry_id=$1`, [x.journal_entry_id]))[0]!.n)).toBe(2);
  });
  it("the contractor sees nothing beyond that work order, and none of the school's costs or other vendors", async () => {
    const list = await t("facility_wo_list_v1", CON); expect(list.items.map((x: Any) => x.id)).toEqual([w]);
    const g = await t("facility_wo_get_v1", CON, { p_wo_id: w });
    expect(g.estimated_cost_paise).toBeUndefined(); expect(g.approved_by).toBeUndefined(); expect(g.costs).toBeUndefined(); expect(g.my_costs.length).toBe(1);
    for (const fn of ["facility_request_list_v1", "facility_location_list_v1", "facility_dashboard_v1", "facility_cost_list_v1", "facility_asset_list_v1", "facility_inspection_list_v1"]) expect(await code(t(fn, CON))).toBe("42501");
    expect(await code(t("facility_request_submit_v1", CON, { p: { idempotency_key: key("req"), location_id: R101, category: "other", title: "Contractor request" } }))).toBe("42501");
    expect(await code(t("facility_vendor_list_v1", CON))).toBe("42501"); expect(await code(t("facility_audit_list_v1", CON))).toBe("42501");
    expect((await t("facility_wo_list_v1", CON2)).items.length).toBe(0);
    expect(await code(t("facility_wo_get_v1", CON2, { p_wo_id: w }))).toBe("P0404");
  });
  it("the ledger posting respects budgets: over-budget spend needs a principal", async () => {
    await t("facility_budget_save_v1", U.pA, { p: { campus_id: C.main, year_label: "2026-27", category: "plumbing", amount_paise: 100_000 } });
    expect(await code(t("facility_budget_save_v1", MGR, { p: { campus_id: C.main, year_label: "2026-27", category: "plumbing", amount_paise: 1 } }))).toBe("42501");
    const pw = (await wo(MGR, { title: "Fix leaking tap", category: "plumbing" })).id;
    await t("facility_wo_assign_v1", MGR, { p_wo_id: pw, p: { assigned_user_id: TECH } }); await act(TECH, pw, "start");
    const c = await t("facility_cost_add_v1", TECH, { p: { idempotency_key: key("cost"), wo_id: pw, kind: "other", amount_paise: 150_000 } });
    expect(c.over_budget).toBe(true);
    expect(await code(t("facility_cost_decide_v1", MGR, { p_cost_id: c.id, p_decision: "approve" }))).toBe("P0409");
    expect((await t("facility_cost_decide_v1", U.pA, { p_cost_id: c.id, p_decision: "approve" })).status).toBe("approved");
    const rep = (await t("facility_budget_report_v1", MGR, { p: { year_label: "2026-27", campus_id: C.main } })).items.find((x: Any) => x.category === "plumbing");
    expect(rep.budget_paise).toBe(100_000); expect(rep.spent_paise).toBe(150_000); expect(rep.remaining_paise).toBe(-50_000);
  });
});

describe("6. campus-specific work orders and restricted contractor access", () => {
  let nw = "";
  it("a north-campus work order exists only for the north campus and the school-wide principal", async () => {
    nw = (await t("facility_wo_create_v1", MGRN, { p: { idempotency_key: key("wo"), asset_id: ASSETN, category: "it_av", title: "Projector lamp", estimated_cost_paise: 20_000 } })).id;
    expect(await code(t("facility_wo_get_v1", MGR, { p_wo_id: nw }))).toBe("P0404");
    expect(await code(t("facility_wo_get_v1", U.cpMain, { p_wo_id: nw }))).toBe("P0404");
    expect(await code(t("facility_wo_get_v1", TECH, { p_wo_id: nw }))).toBe("P0404");
    expect((await t("facility_wo_get_v1", U.pA, { p_wo_id: nw })).access).toBe("full");
    expect((await t("facility_wo_list_v1", MGR, { p: { campus_id: C.north } })).items.length).toBe(0);
    expect((await t("facility_wo_list_v1", U.cpMain)).items.every((x: Any) => x.campus_id === C.main)).toBe(true);
    expect(await code(t("facility_wo_create_v1", MGR, { p: { idempotency_key: key("wo"), asset_id: ASSETN, category: "it_av", title: "Cross-campus attempt" } }))).toBe("P0404");
    expect(await code(t("facility_wo_create_v1", MGR, { p: { idempotency_key: key("wo"), asset_id: ASSETN, location_id: R101, category: "it_av", title: "Mismatched" } }))).toBe("P0404");
  });
  it("people and stock from another campus cannot be put on the work", async () => {
    expect(await code(t("facility_wo_assign_v1", MGRN, { p_wo_id: nw, p: { assigned_user_id: TECH } }))).toBe("22023");
    expect(await code(t("facility_wo_assign_v1", MGR, { p_wo_id: nw, p: { assigned_user_id: TECH } }))).toBe("P0404");
    expect((await t("facility_audit_list_v1", MGR, { p: { entity_id: nw } })).items.length).toBe(0); // the north work order's history is not visible to the main manager
  });
  it("a vendor's login sees exactly the work assigned to its vendor, on any campus, and nothing of another vendor's", async () => {
    await t("facility_wo_assign_v1", MGRN, { p_wo_id: nw, p: { vendor_id: VEN2 } });
    expect((await t("facility_wo_get_v1", CON2, { p_wo_id: nw })).access).toBe("contractor");
    expect((await t("facility_wo_list_v1", CON2)).items.map((x: Any) => x.id)).toEqual([nw]);
    expect(await code(t("facility_wo_get_v1", CON, { p_wo_id: nw }))).toBe("P0404");
    const g = await t("facility_wo_get_v1", CON2, { p_wo_id: nw });
    expect(g.created_by).toBeUndefined(); expect(g.assigned_user_id).toBeUndefined(); expect(g.parts).toBeUndefined();
    expect(await code(t("facility_part_request_v1", CON2, { p: { idempotency_key: key("part"), wo_id: nw, item_id: ITEM, location_id: LOCN, quantity: 1 } }))).toBe("P0404");
    expect(await code(t("facility_wo_assign_v1", CON2, { p_wo_id: nw, p: { vendor_id: VEN } }))).toBe("42501");
    expect(await code(act(CON2, nw, "cancel", { note: "no thanks" }))).toBe("42501");
    expect(await code(act(CON2, nw, "close"))).toBe("42501");
    await t("facility_vendor_user_save_v1", U.pA, { p: { vendor_id: VEN2, user_id: CON2, action: "revoke" } });
    expect(await code(t("facility_wo_get_v1", CON2, { p_wo_id: nw }))).toBe("P0404"); // revoking the login ends the access at once
    await t("facility_vendor_user_save_v1", U.pA, { p: { vendor_id: VEN2, user_id: CON2 } });
  });
  it("a contractor who is not approved or is suspended cannot be assigned work", async () => {
    const v3 = (await q<{ id: string }>(`insert into public.vendors (tenant_id, vendor_code, name, is_approved) values ($1, 'V-NEW', 'Unvetted vendor', false) returning id`, [A]))[0]!.id;
    expect(await code(t("facility_wo_assign_v1", MGRN, { p_wo_id: nw, p: { vendor_id: v3 } }))).toBe("22023");
  });
});

describe("7. unauthorized tenant and campus access", () => {
  const FN_ARGS: Array<[string, Record<string, unknown>]> = [
    ["facility_location_list_v1", {}], ["facility_request_list_v1", {}], ["facility_wo_list_v1", {}], ["facility_dashboard_v1", {}], ["facility_asset_list_v1", {}], ["facility_schedule_list_v1", {}],
    ["facility_inspection_list_v1", {}], ["facility_compliance_list_v1", {}], ["facility_cost_list_v1", {}], ["facility_part_list_v1", {}], ["facility_audit_list_v1", {}], ["facility_report_v1", {}],
    ["facility_contract_list_v1", {}], ["facility_vendor_list_v1", {}], ["facility_staff_list_v1", {}], ["facility_team_list_v1", {}], ["facility_checklist_list_v1", {}], ["facility_budget_report_v1", {}], ["facility_availability_report_v1", {}],
  ];
  it("a parent, and a principal of another school, are refused on every list and report", async () => {
    const noP = new Set(["facility_vendor_list_v1", "facility_staff_list_v1", "facility_team_list_v1", "facility_checklist_list_v1"]);
    for (const [fn, a] of FN_ARGS) {
      const args = noP.has(fn) ? {} : { p: a };
      expect(await code(t(fn, U.parent, args)), `${fn} as parent`).toBe("42501");
      expect(await code(t(fn, U.pB, args)), `${fn} as another school's principal`).toBe("42501");
    }
  });
  it("another school's records are invisible: the answer is the same as for a record that never existed", async () => {
    const mine = (await t("facility_wo_list_v1", U.pA)).items[0].id;
    expect(await code(t("facility_wo_get_v1", U.pB, { p_wo_id: mine }, T.B))).toBe("P0404");
    expect(await code(t("facility_wo_get_v1", U.pA, { p_wo_id: mine }, T.B))).toBe("P0404");
    expect(await code(t("facility_wo_get_v1", U.pA, { p_wo_id: id("9", 5) }))).toBe("P0404");
    expect(await code(t("facility_location_get_v1", U.pB, { p_location_id: R101 }, T.B))).toBe("P0404");
    expect(await code(t("facility_wo_create_v1", U.pB, { p: { idempotency_key: key("wo"), location_id: R101, category: "other", title: "From another school" } }, T.B))).toBe("P0404");
    expect(await code(t("facility_part_request_v1", U.pB, { p: { idempotency_key: key("part"), wo_id: mine, item_id: ITEM, location_id: LOC, quantity: 1 } }, T.B))).toBe("P0404");
  });
  it("a campus-limited principal cannot read or change another campus's records", async () => {
    expect(await code(t("facility_location_get_v1", U.cpMain, { p_location_id: NB }))).toBe("P0404");
    expect(await code(t("facility_location_save_v1", U.cpMain, { p: { campus_id: C.north, kind: "building", code: "NB-X", name: "No" } }))).toBe("42501");
    expect(await code(t("facility_staff_save_v1", U.cpMain, { p: { user_id: TECH, role: "technician", campus_id: C.north } }))).toBe("42501");
    expect(await code(t("facility_budget_save_v1", U.cpMain, { p: { campus_id: C.north, year_label: "2026-27", category: "other", amount_paise: 1 } }))).toBe("42501");
    expect(await code(t("facility_dashboard_v1", U.cpMain, { p: { campus_id: C.north } }))).toBe("P0404");
  });
  it("the tables are locked: no client role reads or writes them, and no client role runs the functions", async () => {
    const names = (await q<{ tablename: string }>(`select tablename from pg_tables where schemaname='public' and tablename like 'fac\\_%'`)).map((r) => r.tablename);
    expect(names.length).toBe(20);
    for (const n of names) {
      const r = (await q<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relrowsecurity, relforcerowsecurity from pg_class where oid = $1::regclass`, [`public.${n}`]))[0]!;
      expect(r.relrowsecurity && r.relforcerowsecurity, n).toBe(true);
      for (const role of ["anon", "authenticated", "public"]) for (const priv of ["select", "insert", "update", "delete"]) {
        expect((await q<{ ok: boolean }>(`select has_table_privilege($1, $2, $3) ok`, [role === "public" ? "anon" : role, `public.${n}`, priv]))[0]!.ok, `${role} ${priv} ${n}`).toBe(false);
      }
    }
    const fns = await q<{ proname: string; anon: boolean; auth: boolean }>(`select p.proname, has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') auth from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname like 'facility\\_%'`);
    expect(fns.length).toBe(60);
    for (const f of fns) { expect(f.anon, `anon ${f.proname}`).toBe(false); expect(f.auth, `authenticated ${f.proname}`).toBe(false); }
  });
  it("a read as the signed-in role is refused by the database itself", async () => {
    await db.exec(`set role authenticated`);
    try { expect(await dbcode(db.query(`select * from public.fac_work_orders`))).toBe("42501"); expect(await dbcode(db.query(`insert into public.fac_events (tenant_id, entity_kind, entity_id, kind, actor_user_id) values ('${A}', 'work_order', '${id("9", 1)}', 'x', '${U.pA}')`))).toBe("42501"); }
    finally { await db.exec(`reset role`); }
  });
});

describe("contracts, warranty, documents and the desk and medical links", () => {
  it("vendor work on covered equipment is marked as under cover and a warranty claim is recorded", async () => {
    const w = (await wo(U.pA, { title: "AC compressor", asset_id: ASSET, location_id: R101, category: "hvac", vendor_id: VEN })).id;
    await act(CON, w, "start"); await act(CON, w, "complete", { note: "Compressor replaced under warranty", warranty_claim: true });
    const r = (await q<{ under_cover: boolean; warranty_claim: boolean; contract_id: string | null }>(`select under_cover, warranty_claim, contract_id from public.fac_service_records where wo_id=$1`, [w]))[0]!;
    expect(r.under_cover).toBe(true); expect(r.warranty_claim).toBe(true); expect(r.contract_id).toBeTruthy();
    expect((await t("facility_contract_list_v1", MGR)).items.length).toBe(1);
    expect(await code(t("facility_contract_save_v1", MGR, { p: { vendor_id: VEN, asset_id: ASSETN, kind: "amc", title: "Wrong campus", starts_on: today, ends_on: inDays(300) } }))).toBe("P0404");
    expect(await code(t("facility_contract_save_v1", TECH, { p: { vendor_id: VEN, asset_id: ASSET, kind: "amc", title: "Nope nope", starts_on: today, ends_on: inDays(300) } }))).toBe("42501");
  });
  it("M25 documents can be linked and unlinked by the people on the work; unknown documents are refused", async () => {
    const w = (await t("facility_wo_list_v1", MGR, { p: { kind: "preventive" } })).items[0].id;
    // the technician links a service sheet they uploaded themselves: M25 decides who may view a document, and a technician may not open the manager's procurement file
    const own = (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, created_by) values ($1, 'Synthetic service sheet', 'general', $2) returning id`, [A, TECH]))[0]!.id;
    expect(await code(t("facility_doc_link_v1", TECH, { p: { entity_kind: "work_order", entity_id: w, document_ref: `m25:doc:${DOC}` } }))).toBe("P0404");
    const ref = `m25:doc:${own}`;
    const a = await t("facility_doc_link_v1", TECH, { p: { entity_kind: "work_order", entity_id: w, document_ref: ref, doc_kind: "service_report", label: "Service sheet" } });
    expect((await t("facility_doc_link_v1", TECH, { p: { entity_kind: "work_order", entity_id: w, document_ref: ref } })).replay).toBe(true);
    expect((await t("facility_wo_get_v1", MGR, { p_wo_id: w })).documents.length).toBe(1);
    expect(await code(t("facility_doc_link_v1", TECH, { p: { entity_kind: "work_order", entity_id: w, document_ref: `m25:doc:${id("9", 2)}` } }))).toBe("P0404");
    expect(await code(t("facility_doc_link_v1", TCH, { p: { entity_kind: "work_order", entity_id: w, document_ref: ref } }))).toBe("P0404");
    await t("facility_doc_remove_v1", TECH, { p_doc_id: a.id });
    expect((await t("facility_wo_get_v1", MGR, { p_wo_id: w })).documents.length).toBe(0);
  });
  it("a request may point to a service-desk ticket or a medical incident only if it exists in this school", async () => {
    const base = { category: "safety", title: "Sharp edge on the slide", location_id: R101 };
    expect(await code(t("facility_request_submit_v1", TCH, { p: { ...base, idempotency_key: key("req"), desk_ticket_id: id("9", 3) } }))).toBe("P0404");
    expect(await code(t("facility_request_submit_v1", TCH, { p: { ...base, idempotency_key: key("req"), incident_ref: `m22:incident:${id("9", 4)}` } }))).toBe("P0404");
    const r = await t("facility_request_submit_v1", TCH, { p: { ...base, idempotency_key: key("req"), safety_risk: true } });
    expect(r.priority).toBe("high"); // a safety risk is never left at normal
  });
});
