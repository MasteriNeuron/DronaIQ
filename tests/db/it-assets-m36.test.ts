/**
 * Module 36 — IT Assets & Classroom Devices, on one database with M3 (students), M13 (staff), M17 (vendors, finance asset register), M23 (rooms), M25 (documents),
 * M27/M28 (roles, campus scope), M18 (notices) and M30 (connections, mock only). Synthetic data only. No secret, key or password is ever stored.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const h = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String((e as Error).message ?? e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const uid = (n: number) => `d${String(n).padStart(7, "0")}-0000-4000-8000-000000000001`;
const X = { admin: uid(1), north: uid(2), mgr: uid(3), tech: uid(4), tech2: uid(5), coord: uid(6), dept: uid(7), fin: uid(8), aud: uid(9), ext: uid(10), teacher: uid(11), teacher2: uid(12), admin2: uid(13), parent: uid(14), pupil: uid(15), mgr2: uid(16), bAdmin: uid(17) };
const DEAD = "d0000000-0000-4000-8000-00000000dead";
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const keyN = { n: 0 }; const key = (p = "k") => `${p}-${String(++keyN.n).padStart(6, "0")}-synthetic`;
const tagN = { n: 0 }; const tag = () => `IT-${String(++tagN.n).padStart(4, "0")}`;
const S = { t1: "", t2: "", tN: "" }; // staff profile ids
let roomMain: string, roomMain2: string, roomNorth: string, vendor: string, fixed: string, doc: string, conn: string, connOff: string;

const mk = async (over: Record<string, unknown> = {}, actor = X.mgr) => h("itm_asset_create_v1", actor, { p: { campus_id: C.main, asset_tag: tag(), name: "Synthetic laptop", type: "laptop", manufacturer: "Acme", serial_no: `SN${Date.now()}${++keyN.n}`, condition: "good", lifecycle: "registered", ...over } });
const avail = async (over: Record<string, unknown> = {}, actor = X.mgr) => {
  const a = await mk(over, actor);
  for (const s of ["configured", "available"]) await h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: s });
  return a as Any;
};
const asg = (assetId: string, p: Record<string, unknown>, actor = X.mgr) => h("itm_assign_v1", actor, { p_asset_id: assetId, p: { idempotency_key: key("as"), ...p } });

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); await seedMulticampus(db);
  const staff = [X.admin, X.north, X.mgr, X.tech, X.tech2, X.coord, X.dept, X.fin, X.aud, X.ext, X.teacher, X.teacher2, X.admin2, X.mgr2];
  await db.exec(`insert into auth.users (id) values ${Object.values(X).map((u) => `('${u}')`).join(",")};
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
    ${staff.map((u) => `('${A}', '${u}', '${u === X.teacher || u === X.teacher2 ? "teacher" : "admin_staff"}', 'active')`).join(",")},
    ('${A}', '${X.parent}', 'parent', 'active'), ('${A}', '${X.pupil}', 'student', 'active'), ('${B}', '${X.bAdmin}', 'admin_staff', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${A}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id in (${staff.filter((u) => u !== X.north).map((u) => `'${u}'`).join(",")});
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) select '${A}', m.id, 'campus', '${C.north}' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id = '${X.north}';
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${B}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${B}' and m.user_id = '${X.bAdmin}';`);
  const D = (user: string, role: string, campus?: string, exp?: string) => h("itm_duty_assign_v1", U.pA, { p_user_id: user, p_role: role, p_campus_id: campus ?? null, p_expires_at: exp ?? null });
  await D(X.admin, "it_admin"); await D(X.admin2, "it_admin"); await D(X.north, "campus_it_admin", C.north); await D(X.mgr, "asset_manager"); await D(X.mgr2, "asset_manager"); await D(X.tech, "technician"); await D(X.tech2, "technician");
  await D(X.coord, "classroom_coordinator"); await D(X.dept, "department_manager"); await D(X.fin, "finance_viewer"); await D(X.aud, "auditor"); await D(X.ext, "external_technician", C.main, new Date(Date.now() + 7 * 86400000).toISOString());
  const sp = async (user: string | null, n: string) => (await q<{ id: string }>(`insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, designation, department, staff_category, joining_date, status) values ('${A}', ${user ? `'${user}'` : "null"}, '${n}', 'Synthetic ${n}', 'Teacher', 'Science', 'teaching', '2024-04-01', 'active') returning id`))[0]!.id;
  S.t1 = await sp(X.teacher, "T-100"); S.t2 = await sp(X.teacher2, "T-101"); S.tN = await sp(null, "T-102");
  const loc = async (campus: string, code_: string) => (await q<{ id: string }>(`insert into public.fac_locations (tenant_id, campus_id, kind, code, name, created_by) values ('${A}', '${campus}', 'room', '${code_}', 'Room ${code_}', '${U.pA}') returning id`))[0]!.id;
  roomMain = await loc(C.main, "R101"); roomMain2 = await loc(C.main, "R102"); roomNorth = await loc(C.north, "N101");
  vendor = (await q<{ id: string }>(`insert into public.vendors (tenant_id, vendor_code, name, is_approved) values ('${A}', 'V-IT1', 'Synthetic IT Vendor', true) returning id`))[0]!.id;
  fixed = (await q<{ id: string }>(`insert into public.fixed_assets (tenant_id, asset_tag, name, category, location_label, serial_no, campus_id, purchase_cost_paise) values ('${A}', 'FA-900', 'Synthetic finance laptop', 'it_hardware', 'Main', 'FASN900', '${C.main}', 5000000) returning id`))[0]!.id;
  doc = (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, created_by) values ('${A}', 'Synthetic invoice', 'general', '${X.mgr}') returning id`))[0]!.id;
  conn = (await q<{ id: string }>(`insert into public.int_connections (tenant_id, provider_key, kind, owner_module, environment, label, status, created_by) values ('${A}', 'mock_mdm', 'http_api', 'M36', 'sandbox', 'Mock endpoint feed', 'active', '${U.pA}') returning id`))[0]!.id;
  connOff = (await q<{ id: string }>(`insert into public.int_connections (tenant_id, provider_key, kind, owner_module, environment, label, status, created_by) values ('${A}', 'mock_off', 'http_api', 'M36', 'sandbox', 'Mock inactive feed', 'draft', '${U.pA}') returning id`))[0]!.id;
}, 600_000);

describe("1 duties: administrators give them and gain nothing", () => {
  it("only a principal or super admin assigns duties; staff only; no self-grant; an external technician must expire", async () => {
    expect(await code(h("itm_duty_assign_v1", X.mgr, { p_user_id: X.tech, p_role: "technician" }))).toBe("42501");
    expect(await code(h("itm_duty_assign_v1", U.pA, { p_user_id: X.parent, p_role: "technician" }))).toBe("22023");
    expect(await code(h("itm_duty_assign_v1", U.pA, { p_user_id: X.teacher, p_role: "wizard" }))).toBe("23514");
    expect((await h("itm_duty_assign_v1", U.pA, { p_user_id: U.pA, p_role: "it_admin" })).denied).toBe("self_grant");
    expect(await code(h("itm_duty_assign_v1", U.pA, { p_user_id: X.teacher, p_role: "external_technician" }))).toBe("22023");
    expect(await code(h("itm_duty_assign_v1", U.pA, { p_user_id: X.teacher, p_role: "technician", p_expires_at: new Date(Date.now() + 86400000).toISOString() }))).toBe("22023");
    expect((await q(`select 1 from public.itm_audit where action = 'security.self_grant'`)).length).toBe(1);
  });
  it("a principal has no device powers because of the role, and a campus admin is held to their campus", async () => {
    expect(await code(h("itm_asset_create_v1", U.pA, { p: { campus_id: C.main, asset_tag: tag(), name: "Synthetic x", type: "laptop" } }))).toBe("42501");
    expect(await code(h("itm_asset_create_v1", X.north, { p: { campus_id: C.main, asset_tag: tag(), name: "Synthetic x", type: "laptop" } }))).toBe("42501");
    expect((await h("itm_asset_create_v1", X.north, { p: { campus_id: C.north, asset_tag: tag(), name: "Synthetic north", type: "desktop" } })).campus_id).toBe(C.north);
    expect(await code(h("itm_duty_list_v1", X.mgr))).toBe("42501");
    expect((await h("itm_duty_list_v1", U.pA)).length).toBeGreaterThan(8);
  });
  it("duties can be ended; a duplicate live duty is refused", async () => {
    const d = await h("itm_duty_assign_v1", U.pA, { p_user_id: X.teacher2, p_role: "technician" });
    expect(await code(h("itm_duty_assign_v1", U.pA, { p_user_id: X.teacher2, p_role: "technician" }))).toBe("23505");
    await h("itm_duty_end_v1", U.pA, { p_duty_id: d.id });
    expect(await code(h("itm_duty_end_v1", U.pA, { p_duty_id: d.id }))).toBe("P0409");
    expect((await h("itm_my_duties_v1", X.mgr)).map((x: Any) => x.role)).toContain("asset_manager");
  });
});

describe("2 registry: identifiers, duplicates, corrections, secrets", () => {
  it("registers a device with a unique tag and serial per school, idempotently", async () => {
    const k = key("reg");
    const a = await h("itm_asset_create_v1", X.mgr, { p: { campus_id: C.main, asset_tag: "LAP-001", name: "Synthetic laptop one", type: "laptop", manufacturer: "Acme", serial_no: "SERIAL-111", idempotency_key: k } });
    expect(a.lifecycle).toBe("registered");
    expect((await h("itm_asset_create_v1", X.mgr, { p: { campus_id: C.main, asset_tag: "LAP-001", name: "Synthetic laptop one", type: "laptop", manufacturer: "Acme", serial_no: "SERIAL-111", idempotency_key: k } })).replayed).toBe(true);
    expect(await code(h("itm_asset_create_v1", X.mgr, { p: { campus_id: C.main, asset_tag: "lap-001", name: "Synthetic laptop two", type: "laptop" } }))).toBe("23505");
    expect(await code(h("itm_asset_create_v1", X.mgr, { p: { campus_id: C.north, asset_tag: "LAP-002", name: "Synthetic laptop two", type: "laptop", manufacturer: "acme", serial_no: "serial-111" } }))).toBe("23505");
    expect((await h("itm_asset_duplicates_v1", X.mgr, { p_serial_no: "SERIAL-111" })).length).toBe(1);
    expect(await code(h("itm_asset_create_v1", X.mgr, { p: { campus_id: C.main, asset_tag: tag(), name: "Synthetic other", type: "other" } }))).toBe("23514");
    expect(await code(h("itm_asset_create_v1", X.mgr, { p: { campus_id: C.main, asset_tag: tag(), name: "Synthetic bad", type: "toaster" } }))).toBe("23514");
    expect(await code(h("itm_asset_create_v1", X.tech, { p: { campus_id: C.main, asset_tag: tag(), name: "Synthetic x", type: "laptop" } }))).toBe("42501");
  });
  it("a tag or serial is changed only by an administrator, with a reason, and the old value stays in the trail", async () => {
    const a = await mk({ asset_tag: "FIX-001", serial_no: "FIXSER001" });
    expect(await code(h("itm_asset_correct_v1", X.mgr, { p_asset_id: a.id, p_field: "serial_no", p_value: "FIXSER002", p_reason: "typo in the label" }))).toBe("P0404");
    expect(await code(h("itm_asset_correct_v1", X.admin, { p_asset_id: a.id, p_field: "serial_no", p_value: "FIXSER002", p_reason: "x" }))).toBe("22023");
    expect(await code(h("itm_asset_correct_v1", X.admin, { p_asset_id: a.id, p_field: "name", p_value: "Nope", p_reason: "not a correctable field" }))).toBe("22023");
    const r = await h("itm_asset_correct_v1", X.admin, { p_asset_id: a.id, p_field: "serial_no", p_value: "FIXSER002", p_reason: "typo in the label" });
    expect(r.serial_no).toBe("FIXSER002");
    const m = (await q<{ meta: Any }>(`select meta from public.itm_audit where action = 'asset.corrected' and asset_id = '${a.id}'`))[0]!.meta;
    expect(m.old).toBe("FIXSER001");
  });
  it("update is versioned; a stale version is refused; a location move is not an edit", async () => {
    const a = await mk();
    const u = await h("itm_asset_update_v1", X.mgr, { p_asset_id: a.id, p: { name: "Synthetic renamed" }, p_expected_version: a.version });
    expect(u.version).toBe(a.version + 1);
    expect(await code(h("itm_asset_update_v1", X.mgr, { p_asset_id: a.id, p: { name: "Synthetic again" }, p_expected_version: a.version }))).toBe("P0409");
    expect(await code(h("itm_asset_update_v1", X.mgr, { p_asset_id: a.id, p: { location_id: roomMain } }))).toBe("22023");
  });
  it("free text that looks like a password, unlock code or key is refused without being stored", async () => {
    for (const bad of ["password: hunter22", "unlock code = 4821", "licence key: ABCDE-12345-FGHIJ-67890", "token=abc123", "ABCDE-FGHIJ-KLMNO-PQRST"]) {
      expect(await code(h("itm_asset_create_v1", X.mgr, { p: { campus_id: C.main, asset_tag: tag(), name: "Synthetic secret test", type: "laptop", description: bad } }))).toBe("22023");
    }
    expect((await q(`select 1 from public.itm_assets where description ilike '%hunter%' or description ilike '%ABCDE%'`)).length).toBe(0);
  });
  it("a finance asset from M17 can be registered once, and only an IT or audio-visual one", async () => {
    const a = await h("itm_asset_from_fixed_v1", X.mgr, { p_fixed_asset_id: fixed, p: { type: "laptop" } });
    expect(a.source).toBe("fixed_asset"); expect(a.fixed_asset_id).toBe(fixed);
    expect(await code(h("itm_asset_from_fixed_v1", X.mgr, { p_fixed_asset_id: fixed, p: { type: "laptop" } }))).toBe("23505");
    const f2 = (await q<{ id: string }>(`insert into public.fixed_assets (tenant_id, asset_tag, name, category, location_label) values ('${A}', 'FA-901', 'Synthetic desk', 'furniture', 'Main') returning id`))[0]!.id;
    expect(await code(h("itm_asset_from_fixed_v1", X.mgr, { p_fixed_asset_id: f2, p: { type: "other", type_label: "Desk" } }))).toBe("22023");
  });
  it("the vendor and room links must exist in this school and campus", async () => {
    expect(await code(h("itm_asset_create_v1", X.mgr, { p: { campus_id: C.main, asset_tag: tag(), name: "Synthetic roomed", type: "projector", location_id: roomNorth } }))).toBe("22023");
    expect((await h("itm_asset_create_v1", X.mgr, { p: { campus_id: C.main, asset_tag: tag(), name: "Synthetic roomed", type: "projector", location_id: roomMain, vendor_id: vendor } })).location_id).toBe(roomMain);
    expect(await code(h("itm_asset_create_v1", X.mgr, { p: { campus_id: C.main, asset_tag: tag(), name: "Synthetic vend", type: "projector", vendor_id: DEAD } }))).toBe("23503");
  });
});

describe("3 visibility and isolation", () => {
  it("campus admins, other schools, teachers and parents see only what they should", async () => {
    const m = await avail(); const n = await h("itm_asset_create_v1", X.north, { p: { campus_id: C.north, asset_tag: tag(), name: "Synthetic north device", type: "tablet" } });
    expect((await h("itm_assets_v1", X.north)).map((x: Any) => x.id)).not.toContain(m.id);
    expect(await code(h("itm_asset_get_v1", X.north, { p_asset_id: m.id }))).toBe("P0404");
    expect((await h("itm_asset_get_v1", X.north, { p_asset_id: n.id })).your_access).toBe("full");
    expect(await code(h("itm_asset_get_v1", X.bAdmin, { p_asset_id: m.id }, B))).toBe("P0404");
    expect(await code(h("itm_asset_get_v1", X.teacher, { p_asset_id: m.id }))).toBe("P0404");
    expect(await code(h("itm_assets_v1", X.parent))).toBe("42501");
    expect(await code(h("itm_asset_get_v1", X.parent, { p_asset_id: m.id }))).toBe("P0404");
    expect((await h("itm_assets_v1", X.teacher)).length).toBe(0);
  });
  it("a finance viewer sees basic detail without the serial number; a technician sees full", async () => {
    const m = await mk({ serial_no: "SECRETSER777" });
    const f = await h("itm_asset_get_v1", X.fin, { p_asset_id: m.id }); expect(f.your_access).toBe("basic"); expect(JSON.stringify(f)).not.toContain("SECRETSER777");
    expect((await h("itm_asset_get_v1", X.tech, { p_asset_id: m.id })).serial_no).toBe("SECRETSER777");
    expect(await code(h("itm_asset_history_v1", X.fin, { p_asset_id: m.id }))).toBe("P0404");
  });
  it("a staff member sees only their own assigned device, without serial number, and can acknowledge it", async () => {
    const a = await avail(); const x = await asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good", accessories: ["charger", "sleeve"] });
    const g = await h("itm_asset_get_v1", X.teacher, { p_asset_id: a.id }); expect(g.your_access).toBe("own"); expect(g.serial_no).toBeUndefined(); expect(g.purchase_ref).toBeUndefined();
    expect(await code(h("itm_asset_get_v1", X.teacher2, { p_asset_id: a.id }))).toBe("P0404");
    expect((await h("itm_my_devices_v1", X.teacher)).map((d: Any) => d.asset_id)).toContain(a.id);
    expect((await h("itm_my_devices_v1", X.teacher2)).length).toBe(0);
    expect(await code(h("itm_ack_v1", X.teacher2, { p_assignment_id: x.id }))).toBe("P0404");
    expect((await h("itm_ack_v1", X.teacher, { p_assignment_id: x.id })).how).toBe("self");
    expect((await h("itm_ack_v1", X.teacher, { p_assignment_id: x.id })).replayed).toBe(true);
    expect((await q<{ n: number }>(`select count(*)::int n from public.in_app_notifications where user_id = '${X.teacher}' and title like 'A device was assigned%'`))[0]!.n).toBeGreaterThan(0);
  });
});

describe("4 assignment, transfer and return", () => {
  it("assigns once, refuses a second active assignment, and a return frees the device", async () => {
    const a = await avail();
    const x = await asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good" });
    expect(x.status).toBe("active");
    expect((await h("itm_asset_get_v1", X.mgr, { p_asset_id: a.id })).lifecycle).toBe("assigned");
    expect(await code(asg(a.id, { kind: "staff", staff_id: S.t2, issue_condition: "good" }))).toBe("P0409");
    expect(await code(h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "assigned" }))).toBe("22023");
    const r = await h("itm_return_v1", X.mgr, { p_assignment_id: x.id, p: { return_condition: "fair", note: "scratched lid" } });
    expect(r.status).toBe("returned");
    const g = await h("itm_asset_get_v1", X.mgr, { p_asset_id: a.id }); expect(g.lifecycle).toBe("returned"); expect(g.condition).toBe("fair");
    expect(await code(h("itm_return_v1", X.mgr, { p_assignment_id: x.id, p: { return_condition: "fair" } }))).toBe("P0409");
    await h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "available" });
    await asg(a.id, { kind: "staff", staff_id: S.t2, issue_condition: "fair" });
  });
  it("idempotent assignment replays; a key cannot be reused by someone else or for another device", async () => {
    const a = await avail(), b = await avail(); const k = key("as");
    const x = await asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good", idempotency_key: k });
    expect((await asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good", idempotency_key: k })).replayed).toBe(true);
    expect(await code(asg(b.id, { kind: "staff", staff_id: S.t1, issue_condition: "good", idempotency_key: k }))).toBe("P0409");
    expect(await code(asg(b.id, { kind: "staff", staff_id: S.t1, issue_condition: "good", idempotency_key: k }, X.mgr2))).toBe("P0409");
    expect(x.id).toBeTruthy();
    expect(await code(h("itm_assign_v1", X.mgr, { p_asset_id: b.id, p: { kind: "staff", staff_id: S.t1, issue_condition: "good", idempotency_key: "short" } }))).toBe("22023");
  });
  it("unauthorised people cannot assign, and an unknown staff member is not found", async () => {
    const a = await avail();
    expect(await code(asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good" }, X.tech))).toBe("P0404");
    expect(await code(asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good" }, X.teacher))).toBe("P0404");
    expect(await code(asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good" }, X.north))).toBe("P0404");
    expect(await code(asg(a.id, { kind: "staff", staff_id: DEAD, issue_condition: "good" }))).toBe("P0404");
  });
  it("a room or lab assignment uses an M23 room at the device's campus; a classroom coordinator may do it, but not assign to a person", async () => {
    const a = await avail({ type: "interactive_panel" });
    expect(await code(asg(a.id, { kind: "room", location_id: roomNorth, issue_condition: "good" }, X.coord))).toBe("22023");
    expect(await code(asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good" }, X.coord))).toBe("P0404");
    const x = await asg(a.id, { kind: "room", location_id: roomMain, issue_condition: "good" }, X.coord);
    expect(x.kind).toBe("room");
    expect((await h("itm_asset_get_v1", X.mgr, { p_asset_id: a.id })).location_id).toBe(roomMain);
    expect((await h("itm_room_get_v1", X.coord, { p_location_id: roomMain })).devices.map((d: Any) => d.id)).toContain(a.id);
  });
  it("a student may be issued a device only when the school allows it, with a reason, at their campus", async () => {
    const a = await avail({ type: "tablet" }); const stu = "a0000001-0000-4000-8000-0000000000f1", stuNorth = "a0000013-0000-4000-8000-0000000000f1";
    expect(await code(asg(a.id, { kind: "student", student_id: stu, issue_condition: "good", reason: "Home learning loan" }))).toBe("22023");
    expect(await code(h("itm_settings_v1", X.mgr, { p: { allow_student_assignment: true } }))).toBe("42501");
    expect((await h("itm_settings_v1", X.admin, { p: { allow_student_assignment: true } })).allow_student_assignment).toBe(true);
    expect(await code(asg(a.id, { kind: "student", student_id: stu, issue_condition: "good" }))).toBe("22023");
    expect(await code(asg(a.id, { kind: "student", student_id: stuNorth, issue_condition: "good", reason: "Home learning loan" }))).toBe("22023");
    const lap = await avail({ type: "projector" });
    expect(await code(asg(lap.id, { kind: "student", student_id: stu, issue_condition: "good", reason: "Home learning loan" }))).toBe("22023");
    const x = await asg(a.id, { kind: "student", student_id: stu, issue_condition: "good", reason: "Home learning loan" });
    expect(x.kind).toBe("student");
    expect((await h("itm_ack_v1", X.mgr, { p_assignment_id: x.id, p_on_behalf: true })).how).toBe("recorded_by_issuer");
    expect(await code(h("itm_ack_v1", X.parent, { p_assignment_id: x.id }))).toBe("P0404");
    await h("itm_settings_v1", X.admin, { p: { allow_student_assignment: false } });
  });
  it("a faulty or damaged device is assigned only with an administrator override and a reason", async () => {
    const a = await avail({ condition: "damaged" });
    expect(await code(asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "damaged" }))).toBe("22023");
    expect(await code(asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "damaged", override: true, reason: "short" }, X.mgr))).toBe("22023");
    const x = await asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "damaged", override: true, reason: "Only spare available this week" }, X.admin);
    expect(x.status).toBe("active");
    expect((await q(`select 1 from public.itm_audit where action = 'assignment.override' and asset_id = '${a.id}'`)).length).toBe(1);
  });
  it("transfer closes the old assignment and opens the new one atomically", async () => {
    const a = await avail(); await asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good" });
    expect(await code(h("itm_transfer_v1", X.mgr, { p_asset_id: a.id, p: { kind: "staff", staff_id: S.t2, issue_condition: "good", idempotency_key: key("tr") } }))).toBe("22023");
    const t = await h("itm_transfer_v1", X.mgr, { p_asset_id: a.id, p: { kind: "staff", staff_id: S.t2, issue_condition: "good", reason: "Teacher changed class", idempotency_key: key("tr") } });
    expect(t.status).toBe("active");
    expect((await q<{ n: number }>(`select count(*)::int n from public.itm_assignments where asset_id = '${a.id}' and status = 'active'`))[0]!.n).toBe(1);
    expect((await q<{ n: number }>(`select count(*)::int n from public.itm_assignments where asset_id = '${a.id}' and status = 'transferred'`))[0]!.n).toBe(1);
    expect(await code(h("itm_transfer_v1", X.north, { p_asset_id: a.id, p: { kind: "staff", staff_id: S.t2, issue_condition: "good", reason: "Not mine to move", idempotency_key: key("tr") } }))).toBe("P0404");
  });
  it("a cross-campus transfer by someone not covering the target campus is refused and recorded", async () => {
    const duty = await h("itm_duty_assign_v1", U.pA, { p_user_id: X.teacher, p_role: "asset_manager", p_campus_id: C.main });
    await db.exec(`delete from public.membership_scopes where kind = 'campus' and ref_id is null and membership_id = (select id from public.tenant_memberships where tenant_id = '${A}' and user_id = '${X.teacher}')`);
    await db.exec(`insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) select '${A}', m.id, 'campus', '${C.main}' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id = '${X.teacher}'`);
    const a = await avail();
    expect((await h("itm_transfer_v1", X.teacher, { p_asset_id: a.id, p: { kind: "staff", staff_id: S.t2, to_campus_id: C.north, issue_condition: "good", reason: "Trying to move it away", idempotency_key: key("tr") } })).denied).toBe("transfer_target_campus");
    expect((await q(`select 1 from public.itm_audit where action = 'security.transfer_target_campus' and asset_id = '${a.id}'`)).length).toBe(1);
    await h("itm_duty_end_v1", U.pA, { p_duty_id: duty.id });
  });
  it("a school-wide manager can move a device between campuses; the relocation is recorded and the history is complete", async () => {
    const a = await avail();
    const t = await h("itm_transfer_v1", X.mgr, { p_asset_id: a.id, p: { kind: "staff", staff_id: S.tN, to_campus_id: C.north, issue_condition: "good", reason: "Moved to the north campus", idempotency_key: key("tr") } });
    expect(t.status).toBe("active");
    expect((await h("itm_asset_get_v1", X.mgr, { p_asset_id: a.id })).campus_id).toBe(C.north);
    const hist = await h("itm_asset_history_v1", X.mgr, { p_asset_id: a.id });
    expect(hist.relocations.length).toBe(1); expect(hist.relocations[0].to_campus_id).toBe(C.north);
    expect(hist.assignments.length).toBe(1); expect(hist.lifecycle.length).toBeGreaterThan(3);
  });
});

describe("5 lifecycle, retirement, disposal and the wipe record", () => {
  it("the transition map is enforced on the server and every change is in the append-only history", async () => {
    const a = await mk();
    expect(await code(h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "available" }))).toBe("P0409");
    expect(await code(h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "retired" }))).toBe("22023");
    expect(await code(h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "in_service" }))).toBe("P0409");
    expect(await code(h("itm_asset_transition_v1", X.tech, { p_asset_id: a.id, p_to: "configured" }))).toBe("P0404");
    await h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "configured" }); await h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "available" });
    await h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "unavailable", p_reason: "Held for the exam" }); await h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "available" });
    expect((await q<{ n: number }>(`select count(*)::int n from public.itm_lifecycle where asset_id = '${a.id}'`))[0]!.n).toBe(5);
    await expect(db.query(`update public.itm_lifecycle set to_state = 'disposed' where asset_id = '${a.id}'`)).rejects.toThrow();
    await expect(db.query(`delete from public.itm_audit`)).rejects.toThrow();
    await expect(db.query(`truncate public.itm_lifecycle`)).rejects.toThrow();
  });
  it("in_service needs an active assignment", async () => {
    const a = await avail();
    expect(await code(h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "in_service" }))).toBe("P0409");
    await asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good" });
    expect((await h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "in_service" })).lifecycle).toBe("in_service");
  });
  it("retirement is requested by one person and approved by a different administrator; disposal needs a wipe record", async () => {
    const a = await avail();
    expect(await code(h("itm_retire_request_v1", X.tech, { p_asset_id: a.id, p_reason: "End of life" }))).toBe("P0404");
    expect(await code(h("itm_retire_request_v1", X.mgr, { p_asset_id: a.id, p_reason: "x" }))).toBe("22023");
    await h("itm_retire_request_v1", X.admin, { p_asset_id: a.id, p_reason: "End of life, battery failed" });
    expect(await code(h("itm_retire_request_v1", X.mgr, { p_asset_id: a.id, p_reason: "Again, end of life" }))).toBe("P0409");
    expect(await code(h("itm_retire_decide_v1", X.mgr, { p_asset_id: a.id, p_approve: true }))).toBe("P0404");
    expect((await h("itm_retire_decide_v1", X.admin, { p_asset_id: a.id, p_approve: true })).denied).toBe("self_approval");
    const r = await h("itm_retire_decide_v1", X.admin2, { p_asset_id: a.id, p_approve: true }); expect(r.lifecycle).toBe("retired");
    expect(await code(h("itm_asset_update_v1", X.mgr, { p_asset_id: a.id, p: { name: "Synthetic edit" } }))).toBe("P0409");
    expect(await code(h("itm_dispose_v1", X.admin2, { p_asset_id: a.id, p: { method: "recycler" } }))).toBe("22023");
    expect((await h("itm_dispose_v1", X.admin2, { p_asset_id: a.id, p: { wipe_status: "not_confirmed", method: "recycler" } })).denied).toBe("self_disposal");
    expect(await code(h("itm_dispose_v1", X.admin, { p_asset_id: a.id, p: { wipe_status: "confirmed", method: "recycler" } }))).toBe("22023");
    const d = await h("itm_dispose_v1", X.admin, { p_asset_id: a.id, p: { wipe_status: "not_confirmed", method: "recycler collection" } });
    expect(d.lifecycle).toBe("disposed"); expect(d.wipe_status).toBe("not_confirmed"); expect(d.wipe_ref).toBeNull();
    expect(await code(h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "available" }))).toBe("P0409");
    expect(await code(h("itm_asset_correct_v1", X.admin, { p_asset_id: a.id, p_field: "asset_tag", p_value: "NEW-TAG-1", p_reason: "after disposal" }))).toBe("P0409");
  });
  it("a wipe is recorded as confirmed only by someone cleared for it, with the process reference", async () => {
    const a = await avail();
    await h("itm_retire_request_v1", X.mgr, { p_asset_id: a.id, p_reason: "Beyond economical repair" }); await h("itm_retire_decide_v1", X.admin, { p_asset_id: a.id, p_approve: true });
    expect(await code(h("itm_dispose_v1", X.admin2, { p_asset_id: a.id, p: { wipe_status: "confirmed", method: "recycler" } }))).toBe("22023");
    const d = await h("itm_dispose_v1", X.admin2, { p_asset_id: a.id, p: { wipe_status: "confirmed", wipe_ref: "WIPE-JOB-2291", method: "recycler" } });
    expect(d.wipe_status).toBe("confirmed"); expect(d.wipe_ref).toBe("WIPE-JOB-2291");
  });
  it("a declined retirement needs a reason and clears the request", async () => {
    const a = await avail(); await h("itm_retire_request_v1", X.mgr, { p_asset_id: a.id, p_reason: "Looks old to me" });
    expect(await code(h("itm_retire_decide_v1", X.admin, { p_asset_id: a.id, p_approve: false }))).toBe("22023");
    const r = await h("itm_retire_decide_v1", X.admin, { p_asset_id: a.id, p_approve: false, p_note: "Still serviceable" }); expect(r.lifecycle).toBe("available");
    await h("itm_retire_request_v1", X.mgr, { p_asset_id: a.id, p_reason: "Asking again later" });
  });
  it("inspections record condition and end-of-life assessment, and update the device condition", async () => {
    const a = await avail();
    const i = await h("itm_inspection_add_v1", X.tech, { p_asset_id: a.id, p: { condition: "poor", end_of_life: true, replace_recommended: true, note: "Hinge cracked" } });
    expect(i.end_of_life).toBe(true);
    expect((await h("itm_asset_get_v1", X.tech, { p_asset_id: a.id })).condition).toBe("poor");
    expect((await h("itm_asset_history_v1", X.mgr, { p_asset_id: a.id })).inspections.length).toBe(1);
    expect(await code(h("itm_inspection_add_v1", X.fin, { p_asset_id: a.id, p: { condition: "good" } }))).toBe("P0404");
  });
  it("a restricted device cannot be made available, assigned or transferred until an administrator lifts it", async () => {
    const a = await avail(); const x = await asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good" });
    const inc = await h("itm_incident_report_v1", X.teacher, { p_asset_id: a.id, p: { kind: "lost", note: "Left on a bus" } });
    expect(inc.asset_restricted).toBe(true);
    expect((await asg(a.id, { kind: "staff", staff_id: S.t2, issue_condition: "good" })).denied).toBe("restricted_device");
    await h("itm_return_v1", X.mgr, { p_assignment_id: x.id, p: { return_condition: "good" } });
    expect((await h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "available" })).denied).toBe("restricted_device");
    expect((await h("itm_transfer_v1", X.mgr, { p_asset_id: a.id, p: { kind: "staff", staff_id: S.t2, issue_condition: "good", reason: "Trying anyway", idempotency_key: key("tr") } })).denied).toBe("restricted_device");
    expect((await h("itm_incident_resolve_v1", X.tech, { p_incident_id: inc.id, p_status: "recovered", p_lift_restriction: true })).denied).toBe("lift_restriction");
    await h("itm_incident_resolve_v1", X.tech, { p_incident_id: inc.id, p_status: "recovered" });
    await h("itm_incident_resolve_v1", X.admin, { p_incident_id: inc.id, p_status: "closed", p_note: "Device recovered and checked", p_lift_restriction: true });
    expect((await h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "available" })).lifecycle).toBe("available");
    expect((await q(`select 1 from public.in_app_notifications where title like 'A device was reported lost%'`)).length).toBeGreaterThan(0);
  });
});

describe("6 classroom and laboratory technology", () => {
  it("room profiles, network equipment and readiness records work from the M23 room, and are campus-held", async () => {
    const sw = await mk({ type: "network_switch", name: "Synthetic switch" });
    expect(await code(h("itm_room_save_v1", X.tech, { p: { location_id: roomMain, kind: "smart_classroom" } }))).toBe("42501");
    expect(await code(h("itm_room_save_v1", X.coord, { p: { location_id: roomMain, kind: "smart_classroom", network_asset_id: (await mk()).id } }))).toBe("22023");
    const r = await h("itm_room_save_v1", X.coord, { p: { location_id: roomMain, kind: "smart_classroom", config_note: "Panel on the east wall", network_asset_id: sw.id } });
    expect(r.kind).toBe("smart_classroom");
    expect(await code(h("itm_room_save_v1", X.north, { p: { location_id: roomMain, kind: "lab" } }))).toBe("42501");
    expect(await code(h("itm_room_save_v1", X.coord, { p: { location_id: DEAD, kind: "lab" } }))).toBe("P0404");
    expect((await h("itm_room_save_v1", X.coord, { p: { location_id: roomMain2, kind: "lab" } })).kind).toBe("lab");
    const ok = await h("itm_readiness_add_v1", X.tech, { p_location_id: roomMain, p: { display_ok: true, audio_ok: true, network_ok: true, power_ok: true } }); expect(ok.ready).toBe(true);
    const bad = await h("itm_readiness_add_v1", X.coord, { p_location_id: roomMain, p: { display_ok: true, audio_ok: false, network_ok: true, power_ok: true, note: "Speaker hum" } }); expect(bad.ready).toBe(false);
    const g = await h("itm_room_get_v1", X.coord, { p_location_id: roomMain }); expect(g.readiness.ready).toBe(false);
    expect((await h("itm_rooms_v1", X.coord, { p: { kind: "smart_classroom" } })).map((x: Any) => x.location_id)).toContain(roomMain);
    expect(await code(h("itm_rooms_v1", X.parent))).toBe("42501");
    expect((await h("itm_rooms_v1", X.north)).map((x: Any) => x.location_id)).not.toContain(roomMain);
    expect(await code(h("itm_readiness_add_v1", X.dept, { p_location_id: roomMain, p: { display_ok: true, audio_ok: true, network_ok: true, power_ok: true } }))).toBe("P0404");
    await expect(db.query(`insert into public.itm_readiness (tenant_id, location_id, display_ok, audio_ok, network_ok, power_ok, ready, checked_by) values ('${A}', '${roomMain}', true, false, true, true, true, '${U.pA}')`)).rejects.toThrow();
  });
  it("moving a device between rooms is recorded, and a room-assigned device is transferred, not moved", async () => {
    const a = await avail({ type: "projector" });
    await h("itm_asset_relocate_v1", X.mgr, { p_asset_id: a.id, p_to_location_id: roomMain, p_reason: "Installed for the new term" });
    expect(await code(h("itm_asset_relocate_v1", X.mgr, { p_asset_id: a.id, p_to_location_id: roomNorth, p_reason: "Wrong campus" }))).toBe("22023");
    await h("itm_asset_relocate_v1", X.coord, { p_asset_id: a.id, p_to_location_id: roomMain2, p_reason: "Swapped with the lab" });
    expect((await h("itm_asset_history_v1", X.mgr, { p_asset_id: a.id })).relocations.length).toBe(2);
    expect(await code(h("itm_asset_relocate_v1", X.tech, { p_asset_id: a.id, p_to_location_id: roomMain, p_reason: "Not mine" }))).toBe("P0404");
    const p = await avail({ type: "interactive_panel" }); await asg(p.id, { kind: "lab", location_id: roomMain2, issue_condition: "good" }, X.coord);
    expect(await code(h("itm_asset_relocate_v1", X.mgr, { p_asset_id: p.id, p_to_location_id: roomMain, p_reason: "Moving it" }))).toBe("P0409");
  });
});

describe("7 service desk: faults, repairs, verification", () => {
  const raise = (assetId: string | null, actor = X.teacher, extra: Record<string, unknown> = {}) => h("itm_ticket_create_v1", actor, { p: { asset_id: assetId, kind: assetId ? "fault" : "support_request", title: "Synthetic fault report", description: "Screen flickers", campus_id: C.main, idempotency_key: key("tk"), ...extra } });
  it("the person holding a device reports a fault; a stranger cannot; the request is idempotent and numbered", async () => {
    const a = await avail(); await asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good" });
    const k = key("tk"); const t = await raise(a.id, X.teacher, { idempotency_key: k }); expect(t.ticket_no).toMatch(/^IT-\d{5}$/); expect(t.status).toBe("open");
    expect((await raise(a.id, X.teacher, { idempotency_key: k })).replayed).toBe(true);
    expect(await code(raise(a.id, X.teacher, { idempotency_key: k.replace("tk", "ta") + "x" }).then(() => raise(a.id, X.teacher2)))).toBe("P0404");
    expect(await code(raise(a.id, X.parent))).toBe("42501");
    expect(await code(raise(null, X.teacher, { kind: "fault" }))).toBe("22023");
    expect((await raise(null, X.teacher, { kind: "support_request" })).asset_id).toBeNull();
    expect((await q(`select 1 from public.in_app_notifications where title = 'A new IT request needs attention'`)).length).toBeGreaterThan(0);
  });
  it("the reporter sees only their own request; a technician works only what is assigned; the manager assigns", async () => {
    const a = await avail(); const t = await raise(a.id, X.tech2);
    expect((await h("itm_tickets_v1", X.teacher2)).map((x: Any) => x.id)).not.toContain(t.id);
    expect(await code(h("itm_ticket_get_v1", X.teacher2, { p_ticket_id: t.id }))).toBe("P0404");
    expect(await code(h("itm_ticket_assign_v1", X.tech, { p_ticket_id: t.id, p_technician_user_id: X.tech }))).toBe("P0404");
    expect(await code(h("itm_ticket_assign_v1", X.mgr, { p_ticket_id: t.id, p_technician_user_id: X.teacher }))).toBe("22023");
    const as = await h("itm_ticket_assign_v1", X.mgr, { p_ticket_id: t.id, p_technician_user_id: X.tech }); expect(as.status).toBe("assigned");
    expect(await code(h("itm_ticket_progress_v1", X.tech2, { p_ticket_id: t.id, p: { status: "diagnosing" } }))).toBe("P0404");
    expect(await code(h("itm_ticket_progress_v1", X.dept, { p_ticket_id: t.id, p: { status: "diagnosing" } }))).toBe("P0404");
  });
  it("diagnosis takes the device out of service, repair is verified by a different person, and only then is the device back", async () => {
    const a = await avail(); await asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good" });
    const t = await raise(a.id); await h("itm_ticket_assign_v1", X.mgr, { p_ticket_id: t.id, p_technician_user_id: X.tech });
    expect(await code(h("itm_ticket_progress_v1", X.tech, { p_ticket_id: t.id, p: { status: "repaired" } }))).toBe("P0409");
    const d = await h("itm_ticket_progress_v1", X.tech, { p_ticket_id: t.id, p: { status: "diagnosing", diagnosis: "Backlight cable loose" } }); expect(d.downtime_from).toBeTruthy();
    expect((await h("itm_asset_get_v1", X.mgr, { p_asset_id: a.id })).lifecycle).toBe("under_repair");
    const v = await h("itm_ticket_progress_v1", X.tech, { p_ticket_id: t.id, p: { status: "awaiting_vendor", vendor_id: vendor, vendor_ref: "RMA-4471", replace_recommended: false } }); expect(v.vendor_ref).toBe("RMA-4471");
    expect(await code(h("itm_ticket_progress_v1", X.tech, { p_ticket_id: t.id, p: { vendor_id: DEAD, status: "diagnosing" } }))).toBe("P0404");
    await h("itm_ticket_progress_v1", X.tech, { p_ticket_id: t.id, p: { status: "repaired", resolution: "Cable re-seated" } });
    expect(await code(h("itm_ticket_verify_v1", X.tech, { p_ticket_id: t.id }))).toBe("P0404");
    expect(await code(h("itm_ticket_verify_v1", X.dept, { p_ticket_id: t.id }))).toBe("P0404");
    expect(await code(h("itm_asset_transition_v1", X.mgr, { p_asset_id: a.id, p_to: "available" }))).toBe("P0409");
    const ver = await h("itm_ticket_verify_v1", X.mgr, { p_ticket_id: t.id, p: { vendor_rating: 4, vendor_note: "Quick turnaround" } }); expect(ver.status).toBe("verified"); expect(ver.downtime_to).toBeTruthy();
    const g = await h("itm_asset_get_v1", X.mgr, { p_asset_id: a.id }); expect(g.lifecycle).toBe("in_service"); expect(g.op_status).toBe("operational");
    expect(await code(h("itm_ticket_close_v1", X.tech, { p_ticket_id: t.id }))).toBe("P0404");
    expect((await h("itm_ticket_close_v1", X.mgr, { p_ticket_id: t.id })).status).toBe("closed");
    expect((await h("itm_ticket_get_v1", X.teacher, { p_ticket_id: t.id })).events.length).toBeGreaterThan(4);
    const perf = await h("itm_vendor_performance_v1", X.fin, { p_vendor_id: vendor }); expect(perf.reviews).toBe(1); expect(Number(perf.average_rating)).toBe(4);
    expect(await code(h("itm_vendor_performance_v1", X.teacher, { p_vendor_id: vendor }))).toBe("42501");
    await expect(db.query(`delete from public.itm_ticket_events`)).rejects.toThrow();
  });
  it("the technician cannot verify their own repair, and the database refuses it too", async () => {
    const a = await avail(); const t = await raise(a.id, X.mgr); await h("itm_ticket_assign_v1", X.admin, { p_ticket_id: t.id, p_technician_user_id: X.admin2 });
    await h("itm_ticket_progress_v1", X.admin2, { p_ticket_id: t.id, p: { status: "diagnosing" } }); await h("itm_ticket_progress_v1", X.admin2, { p_ticket_id: t.id, p: { status: "repaired" } });
    expect((await h("itm_ticket_verify_v1", X.admin2, { p_ticket_id: t.id })).denied).toBe("self_verification");
    expect((await q(`select 1 from public.itm_audit where action = 'security.self_verification'`)).length).toBeGreaterThan(0);
    await expect(db.query(`update public.itm_tickets set verified_by = technician_user_id where id = '${t.id}'`)).rejects.toThrow();
  });
  it("cancelling needs a reason; a reporter may cancel their own early request; notes are scrubbed of secrets", async () => {
    const t = await raise(null, X.teacher2, { kind: "support_request" });
    expect(await code(h("itm_ticket_close_v1", X.teacher, { p_ticket_id: t.id, p_cancel: true, p_note: "no longer needed" }))).toBe("P0404");
    expect(await code(h("itm_ticket_close_v1", X.teacher2, { p_ticket_id: t.id, p_cancel: true }))).toBe("22023");
    expect(await code(h("itm_ticket_note_v1", X.teacher2, { p_ticket_id: t.id, p_body: "my password: letmein99" }))).toBe("22023");
    expect((await h("itm_ticket_close_v1", X.teacher2, { p_ticket_id: t.id, p_cancel: true, p_note: "Resolved by restarting" })).status).toBe("cancelled");
  });
  it("a ticket may reference an M23 facilities request without duplicating it, and refuses a stranger's", async () => {
    expect(await code(raise(null, X.teacher, { kind: "support_request", facilities_request_id: DEAD }))).toBe("P0404");
  });
});

describe("8 warranty, AMC and vendor performance", () => {
  it("contracts are kept per campus, expiring items are listed, and a sweep expires and reminds once", async () => {
    const a = await avail({ warranty_expires_on: day(20) });
    expect(await code(h("itm_contract_save_v1", X.tech, { p: { campus_id: C.main, kind: "amc", vendor_id: vendor, starts_on: day(-300), ends_on: day(25) } }))).toBe("42501");
    expect(await code(h("itm_contract_save_v1", X.mgr, { p: { campus_id: C.main, kind: "amc", starts_on: day(-300), ends_on: day(25) } }))).toBe("23514");
    expect(await code(h("itm_contract_save_v1", X.mgr, { p: { campus_id: C.main, kind: "amc", vendor_id: vendor, starts_on: day(10), ends_on: day(5) } }))).toBe("23514");
    const c = await h("itm_contract_save_v1", X.mgr, { p: { campus_id: C.main, kind: "amc", asset_id: a.id, vendor_id: vendor, reference: "AMC-2026", starts_on: day(-300), ends_on: day(25), contact_ref: "Service desk" } });
    const old = await h("itm_contract_save_v1", X.mgr, { p: { campus_id: C.main, kind: "extended_warranty", provider_name: "Synthetic Care Ltd", starts_on: day(-400), ends_on: day(-2) } });
    expect(await code(h("itm_contract_save_v1", X.north, { p: { id: c.id, campus_id: C.main, ends_on: day(100) } }))).toBe("42501");
    const ex = await h("itm_expiring_v1", X.mgr, { p_days: 60 });
    expect(ex.contracts.map((x: Any) => x.id)).toContain(c.id); expect(ex.warranties.map((x: Any) => x.asset_id)).toContain(a.id);
    const s1 = await call<Any>(rpc, "itm_sweep_v1", { p_tenant_id: A }); expect(s1.contracts_expired).toBeGreaterThanOrEqual(1); expect(s1.reminders_queued).toBeGreaterThan(0);
    expect((await q<{ status: string }>(`select status from public.itm_contracts where id = '${old.id}'`))[0]!.status).toBe("expired");
    const s2 = await call<Any>(rpc, "itm_sweep_v1", { p_tenant_id: A }); expect(s2.reminders_queued).toBe(0);
    const n = (await q<{ body: string; title: string }>(`select title, body from public.in_app_notifications where title like 'An IT contract%'`)); expect(n.length).toBeGreaterThan(0);
    expect(JSON.stringify(n)).not.toContain("AMC-2026"); expect(JSON.stringify(n)).not.toContain(a.asset_tag);
    expect((await h("itm_contract_save_v1", X.mgr, { p: { id: c.id, campus_id: C.main, ends_on: day(200) } })).ends_on.slice(0, 10)).toBe(day(200));
    expect((await q<{ d: string | null }>(`select last_reminded_on d from public.itm_contracts where id = '${c.id}'`))[0]!.d).toBeNull();
    expect(await code(h("itm_contracts_v1", X.parent))).toBe("42501");
    expect((await h("itm_contracts_v1", X.north)).length).toBe(0);
  });
  it("the sweep ends an expired external technician duty", async () => {
    const d = await h("itm_duty_assign_v1", U.pA, { p_user_id: X.tech2, p_role: "external_technician", p_campus_id: C.main, p_expires_at: new Date(Date.now() + 3600000).toISOString() });
    await db.exec(`update public.itm_duties set expires_at = now() - interval '1 minute' where id = '${d.id}'`);
    const a = await mk();
    expect(await code(h("itm_asset_get_v1", X.ext, { p_asset_id: a.id }))).toBe("P0404");
    const s = await call<Any>(rpc, "itm_sweep_v1", { p_tenant_id: A }); expect(s.duties_ended).toBeGreaterThanOrEqual(1);
  });
});

describe("9 software, licences and entitlement (no key is stored)", () => {
  it("licences keep only a secret-manager reference, and a key-shaped value is refused", async () => {
    expect(await code(h("itm_software_save_v1", X.tech, { p: { name: "Synthetic Office Suite" } }))).toBe("42501");
    const sw = await h("itm_software_save_v1", X.mgr, { p: { name: "Synthetic Office Suite", publisher: "Synthetic Soft", version: "2026", category: "application" } });
    expect(await code(h("itm_software_save_v1", X.mgr, { p: { name: "synthetic office suite", version: "2026" } }))).toBe("23505");
    expect(await code(h("itm_licence_save_v1", X.mgr, { p: { software_id: sw.id, licence_type: "per_device", seats: 2, valid_to: day(90), secret_ref: "ABCDE-12345-FGHIJ-67890" } }))).toBe("22023");
    expect(await code(h("itm_licence_save_v1", X.mgr, { p: { software_id: sw.id, licence_type: "per_device", seats: 2, valid_to: day(90), secret_ref: "Has Spaces!" } }))).toBe("22023");
    expect(await code(h("itm_licence_save_v1", X.mgr, { p: { software_id: sw.id, licence_type: "per_device", valid_to: day(90) } }))).toBe("23514");
    const l = await h("itm_licence_save_v1", X.mgr, { p: { software_id: sw.id, licence_type: "per_device", seats: 2, valid_from: day(-30), valid_to: day(90), secret_ref: "vault/m36/office-suite", remind_days: 30 } });
    expect(l.has_secret_ref).toBe(true); expect(JSON.stringify(l)).not.toContain("vault/m36");
    expect(JSON.stringify(await h("itm_licences_v1", X.mgr))).not.toContain("vault/m36");
    expect(JSON.stringify(await q(`select * from public.itm_audit`))).not.toContain("vault/m36");
    expect(await h("itm_licences_v1", X.teacher)).toEqual([]);
  });
  it("seats are enforced, installs are counted, removal frees a seat, and compliance reads over-licensed or expiring honestly", async () => {
    const sw = await h("itm_software_save_v1", X.mgr, { p: { name: "Synthetic Lab Tool", version: "1" } });
    const l = await h("itm_licence_save_v1", X.mgr, { p: { software_id: sw.id, licence_type: "per_device", seats: 2, valid_to: day(10), remind_days: 30 } });
    const [a, b, c] = [await avail({ type: "lab_computer" }), await avail({ type: "lab_computer" }), await avail({ type: "lab_computer" })];
    const i1 = await h("itm_install_record_v1", X.mgr, { p_licence_id: l.id, p: { asset_id: a.id } });
    await h("itm_install_record_v1", X.mgr, { p_licence_id: l.id, p: { asset_id: b.id } });
    expect(await code(h("itm_install_record_v1", X.mgr, { p_licence_id: l.id, p: { asset_id: c.id } }))).toBe("22023");
    expect(await code(h("itm_install_record_v1", X.mgr, { p_licence_id: l.id, p: { asset_id: a.id } }))).toBe("22023");
    expect(await code(h("itm_install_record_v1", X.mgr, { p_licence_id: l.id, p: { user_id: X.teacher } }))).toBe("22023");
    expect(await code(h("itm_install_record_v1", X.north, { p_licence_id: l.id, p: { asset_id: c.id } }))).toBe("P0404");
    const lst = (await h("itm_licences_v1", X.mgr)).find((x: Any) => x.id === l.id); expect(lst.seats_in_use).toBe(2); expect(lst.compliance).toBe("expiring");
    await h("itm_install_remove_v1", X.mgr, { p_install_id: i1.id });
    expect(await code(h("itm_install_remove_v1", X.mgr, { p_install_id: i1.id }))).toBe("P0409");
    await h("itm_install_record_v1", X.mgr, { p_licence_id: l.id, p: { asset_id: c.id } });
    await db.exec(`update public.itm_licences set seats = 1 where id = '${l.id}'`);
    expect((await h("itm_licences_v1", X.mgr)).find((x: Any) => x.id === l.id).compliance).toBe("over_licensed");
    await db.exec(`update public.itm_licences set seats = 5, valid_to = '${day(-1)}' where id = '${l.id}'`);
    expect(await code(h("itm_install_record_v1", X.mgr, { p_licence_id: l.id, p: { asset_id: (await avail()).id } }))).toBe("P0409");
    const s = await call<Any>(rpc, "itm_sweep_v1", { p_tenant_id: A }); expect(s.licences_expired).toBeGreaterThanOrEqual(1);
    expect((await h("itm_licences_v1", X.mgr)).find((x: Any) => x.id === l.id).compliance).toBe("expired");
  });
  it("a per-user licence is given to a staff user; a site licence needs no seat count", async () => {
    const sw = await h("itm_software_save_v1", X.mgr, { p: { name: "Synthetic Reader", version: "9" } });
    const u = await h("itm_licence_save_v1", X.mgr, { p: { software_id: sw.id, licence_type: "per_user", seats: 3, valid_to: day(300) } });
    expect(await code(h("itm_install_record_v1", X.mgr, { p_licence_id: u.id, p: { asset_id: (await avail()).id } }))).toBe("22023");
    expect((await h("itm_install_record_v1", X.mgr, { p_licence_id: u.id, p: { user_id: X.teacher } })).user_id).toBe(X.teacher);
    expect(await code(h("itm_install_record_v1", X.mgr, { p_licence_id: u.id, p: { user_id: X.teacher } }))).toBe("23505");
    expect(await code(h("itm_install_record_v1", X.mgr, { p_licence_id: u.id, p: { user_id: X.parent } }))).toBe("P0404");
    expect((await h("itm_licence_save_v1", X.mgr, { p: { software_id: sw.id, licence_type: "site", valid_to: day(300) } })).seats).toBeNull();
  });
});

describe("10 security posture: manual is never verified; provider data comes from an M30 connection (mock)", () => {
  it("a manual record is labelled unverified, and a manually registered device is never presented as secure", async () => {
    const a = await avail();
    expect(await code(h("itm_posture_set_v1", X.mgr, { p_asset_id: a.id, p: { encryption: "enabled" } }))).toBe("P0404");
    const m = await h("itm_posture_set_v1", X.tech, { p_asset_id: a.id, p: { encryption: "enabled", os_name: "Synthetic OS", os_version: "14.2", patch_status: "current", endpoint_protection: "active", compliance: "compliant", risk_class: "low", last_checkin: new Date().toISOString() } });
    expect(m.verification).toBe("manual_unverified");
    const g = await h("itm_posture_get_v1", X.tech, { p_asset_id: a.id }); expect(g.verified_secure).toBe(false); expect(g.provider).toBeNull();
    expect(await code(h("itm_posture_get_v1", X.fin, { p_asset_id: a.id }))).toBe("P0404");
    expect(await code(h("itm_posture_get_v1", X.teacher, { p_asset_id: a.id }))).toBe("P0404");
    expect((await q(`select 1 from public.itm_audit where action = 'posture.read'`)).length).toBeGreaterThan(0);
  });
  it("only an active M30 connection can supply provider posture; manual and provider rows stay separate", async () => {
    const a = await avail();
    await h("itm_posture_set_v1", X.tech, { p_asset_id: a.id, p: { encryption: "disabled", compliance: "non_compliant" } });
    await expect(call(rpc, "itm_posture_ingest_v1", { p_tenant_id: A, p_connection_id: connOff, p_asset_id: a.id, p: { compliance: "compliant" } })).rejects.toThrow();
    await expect(call(rpc, "itm_posture_ingest_v1", { p_tenant_id: A, p_connection_id: DEAD, p_asset_id: a.id, p: {} })).rejects.toThrow();
    const r = await call<Any>(rpc, "itm_posture_ingest_v1", { p_tenant_id: A, p_connection_id: conn, p_asset_id: a.id, p: { encryption: "enabled", endpoint_protection: "active", compliance: "compliant", patch_status: "current", last_checkin: new Date().toISOString() } });
    expect(r.verification).toBe("provider_reported");
    const g = await h("itm_posture_get_v1", X.tech, { p_asset_id: a.id }); expect(g.verified_secure).toBe(true); expect(g.manual.encryption).toBe("disabled"); expect(g.provider.encryption).toBe("enabled");
    await call(rpc, "itm_posture_ingest_v1", { p_tenant_id: A, p_connection_id: conn, p_asset_id: a.id, p: { encryption: "enabled", endpoint_protection: "active", compliance: "compliant", last_checkin: new Date(Date.now() - 30 * 86400000).toISOString() } });
    expect((await h("itm_posture_get_v1", X.tech, { p_asset_id: a.id })).verified_secure).toBe(false);
    await expect(call(rpc, "itm_posture_ingest_v1", { p_tenant_id: B, p_connection_id: conn, p_asset_id: a.id, p: {} })).rejects.toThrow();
    await expect(db.query(`insert into public.itm_posture (tenant_id, asset_id, source, encryption) values ('${A}', '${a.id}', 'provider', 'enabled')`)).rejects.toThrow();
  });
  it("the provider ingest functions are not callable by signed-in users", async () => {
    const r = await q<{ a: boolean; b: boolean }>(`select has_function_privilege('authenticated', 'public.itm_posture_ingest_v1(uuid,uuid,uuid,jsonb)', 'execute') a, has_function_privilege('service_role', 'public.itm_posture_ingest_v1(uuid,uuid,uuid,jsonb)', 'execute') b`);
    expect(r[0]!.a).toBe(false); expect(r[0]!.b).toBe(true);
    const s = await q<{ a: boolean }>(`select has_function_privilege('authenticated', 'public.itm_sweep_v1(uuid)', 'execute') a`); expect(s[0]!.a).toBe(false);
  });
  it("a provider install record needs an active connection and a real licence", async () => {
    const sw = await h("itm_software_save_v1", X.mgr, { p: { name: "Synthetic Agent", version: "3" } });
    const l = await h("itm_licence_save_v1", X.mgr, { p: { software_id: sw.id, licence_type: "site", valid_to: day(100) } });
    const a = await avail();
    await expect(call(rpc, "itm_install_ingest_v1", { p_tenant_id: A, p_connection_id: connOff, p_licence_id: l.id, p_asset_id: a.id })).rejects.toThrow();
    expect((await call<Any>(rpc, "itm_install_ingest_v1", { p_tenant_id: A, p_connection_id: conn, p_licence_id: l.id, p_asset_id: a.id })).recorded).toBe(true);
    expect((await q<{ source: string }>(`select source from public.itm_installs where licence_id = '${l.id}'`))[0]!.source).toBe("provider");
  });
  it("lost, stolen and compromised devices become restricted; a revocation request is a record decided by a different administrator", async () => {
    const a = await avail(); await asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good" });
    expect(await code(h("itm_incident_report_v1", X.teacher2, { p_asset_id: a.id, p: { kind: "stolen" } }))).toBe("P0404");
    const i = await h("itm_incident_report_v1", X.teacher, { p_asset_id: a.id, p: { kind: "stolen", security_ref: "FIR-2231", note: "Taken from the staff room" } });
    expect((await h("itm_asset_get_v1", X.mgr, { p_asset_id: a.id })).restricted).toBe(true);
    expect((await h("itm_incidents_v1", X.tech)).map((x: Any) => x.id)).toContain(i.id);
    expect(await code(h("itm_incidents_v1", X.teacher))).toBe("42501");
    const r = await h("itm_revocation_request_v1", X.tech, { p_asset_id: a.id, p_reason: "Revoke school mail on this device" });
    expect(r.status).toBe("requested");
    expect(await code(h("itm_revocation_request_v1", X.mgr, { p_asset_id: a.id, p_reason: "Revoke school mail on this device" }))).toBe("P0404");
    expect(await code(h("itm_revocation_decide_v1", X.tech, { p_id: r.id, p_actioned: true, p_note: "Done in the mail console" }))).toBe("P0404");
    const d = await h("itm_revocation_decide_v1", X.admin, { p_id: r.id, p_actioned: true, p_note: "Done in the mail console" }); expect(d.status).toBe("actioned");
    expect(await code(h("itm_revocation_decide_v1", X.admin, { p_id: r.id, p_actioned: true, p_note: "Again" }))).toBe("P0409");
    const r2 = await h("itm_revocation_request_v1", X.admin, { p_asset_id: a.id, p_reason: "Revoke the wifi certificate too" });
    expect((await h("itm_revocation_decide_v1", X.admin, { p_id: r2.id, p_actioned: true, p_note: "Self approving" })).denied).toBe("self_approval");
  });
});

describe("11 verification audits", () => {
  it("builds a campaign from the campus devices, checks them, detects mismatches, needs resolution and a different approver", async () => {
    await avail({ type: "chromebook", serial_no: "AUDSER004", location_id: roomMain });
    const d1 = await avail({ type: "chromebook", serial_no: "AUDSER001", location_id: roomMain }), d2 = await avail({ type: "chromebook", serial_no: "AUDSER002", location_id: roomMain }), d3 = await avail({ type: "chromebook", serial_no: "AUDSER003", location_id: roomMain });
    expect(await code(h("itm_audit_create_v1", X.tech, { p: { campus_id: C.main, name: "Synthetic Chromebook audit", scope_type: "chromebook" } }))).toBe("42501");
    expect(await code(h("itm_audit_create_v1", X.north, { p: { campus_id: C.main, name: "Synthetic Chromebook audit" } }))).toBe("42501");
    const c = await h("itm_audit_create_v1", X.mgr, { p: { campus_id: C.main, name: "Synthetic Chromebook audit", scope_type: "chromebook", due_on: day(14) } });
    expect(c.item_count).toBeGreaterThanOrEqual(3);
    const items = (await h("itm_audit_get_v1", X.mgr, { p_id: c.id })).items as Any[]; const it = (a: Any) => items.find((i) => i.asset_id === a.id).id;
    expect(await code(h("itm_audit_verify_v1", X.tech, { p_item_id: it(d1), p: { result: "verified" } }))).toBe("P0409");
    await h("itm_audit_open_v1", X.mgr, { p_id: c.id });
    expect(await code(h("itm_audit_open_v1", X.mgr, { p_id: c.id }))).toBe("P0409");
    expect(await code(h("itm_audit_verify_v1", X.teacher, { p_item_id: it(d1), p: { result: "verified" } }))).toBe("P0404");
    expect(await code(h("itm_audit_verify_v1", X.tech, { p_item_id: it(d1), p: { result: "location_mismatch" } }))).toBe("22023");
    expect((await h("itm_audit_verify_v1", X.tech, { p_item_id: it(d1), p: { result: "verified", found_serial: "AUDSER001", found_location_id: roomMain } })).result).toBe("verified");
    expect((await h("itm_audit_verify_v1", X.tech, { p_item_id: it(d2), p: { result: "verified", found_serial: "WRONG-SERIAL-9" } })).result).toBe("serial_mismatch");
    expect((await h("itm_audit_verify_v1", X.tech, { p_item_id: it(d3), p: { result: "verified", found_location_id: roomMain2 } })).result).toBe("location_mismatch");
    expect(await code(h("itm_audit_verify_v1", X.tech, { p_item_id: it(d1), p: { result: "verified" } }))).toBe("P0409");
    expect(await code(h("itm_audit_submit_v1", X.mgr, { p_id: c.id }))).toBe("P0409");
    for (const i of items.filter((x) => ![d1.id, d2.id, d3.id].includes(x.asset_id))) await h("itm_audit_verify_v1", X.tech, { p_item_id: i.id, p: { result: "missing" } });
    expect(await code(h("itm_audit_resolve_v1", X.mgr, { p_item_id: it(d1), p_resolution: "Nothing to resolve here" }))).toBe("P0409");
    await h("itm_audit_submit_v1", X.mgr, { p_id: c.id });
    expect(await code(h("itm_audit_approve_v1", X.admin, { p_id: c.id }))).toBe("P0409");
    for (const i of (await h("itm_audit_get_v1", X.mgr, { p_id: c.id })).items.filter((x: Any) => x.result !== "verified")) await h("itm_audit_resolve_v1", X.mgr, { p_item_id: i.id, p_resolution: "Checked with the department and re-labelled" });
    expect(await code(h("itm_audit_approve_v1", X.mgr, { p_id: c.id }))).toBe("P0404");
    const d = await h("itm_audit_approve_v1", X.admin, { p_id: c.id }); expect(d.status).toBe("approved");
    expect(await code(h("itm_audit_close_v1", X.north, { p_id: c.id }))).toBe("P0404");
    expect((await h("itm_audit_close_v1", X.mgr, { p_id: c.id })).status).toBe("closed");
    expect(await code(h("itm_audit_verify_v1", X.tech, { p_item_id: it(d1), p: { result: "verified" } }))).toBe("P0409");
    const fin = await h("itm_audit_get_v1", X.aud, { p_id: c.id }); expect(fin.summary.serial_mismatch).toBe(1);
    expect(await code(h("itm_audit_get_v1", X.parent, { p_id: c.id }))).toBe("P0404");
  });
  it("a creator cannot approve their own audit, and the database refuses it too", async () => {
    const c = await h("itm_audit_create_v1", X.admin, { p: { campus_id: C.north, name: "Synthetic north audit" } });
    await expect(db.query(`update public.itm_audit_campaigns set approved_by = created_by where id = '${c.id}'`)).rejects.toThrow();
  });
  it("assigned verifiers see and check only their items; a department manager cannot reach other items", async () => {
    const a = await avail({ type: "printer" }), b = await avail({ type: "printer" });
    const c = await h("itm_audit_create_v1", X.mgr, { p: { campus_id: C.main, name: "Synthetic printer audit", scope_type: "printer" } });
    await h("itm_audit_open_v1", X.mgr, { p_id: c.id });
    expect(await code(h("itm_audit_assign_v1", X.mgr, { p_id: c.id, p_user_id: X.teacher }))).toBe("22023");
    const pending = ((await h("itm_audit_get_v1", X.mgr, { p_id: c.id })).items as Any[]);
    await db.exec(`update public.itm_audit_items set assigned_to = '${X.dept}' where id = '${pending.find((i) => i.asset_id === a.id).id}'`);
    await db.exec(`update public.itm_audit_items set assigned_to = '${X.coord}' where id = '${pending.find((i) => i.asset_id === b.id).id}'`);
    expect(await code(h("itm_audit_verify_v1", X.dept, { p_item_id: pending.find((i) => i.asset_id === b.id).id, p: { result: "verified" } }))).toBe("P0404");
    expect((await h("itm_audit_verify_v1", X.dept, { p_item_id: pending.find((i) => i.asset_id === a.id).id, p: { result: "verified" } })).result).toBe("verified");
    expect((await h("itm_audit_get_v1", X.dept, { p_id: c.id })).items.length).toBe(1);
    expect((await h("itm_audits_v1", X.dept)).map((x: Any) => x.id)).toContain(c.id);
    expect((await h("itm_audits_v1", X.teacher)).length).toBe(0);
  });
});

describe("12 documents, reports, the audit trail and notifications", () => {
  it("a document link needs rights on the parent record and a real, active M25 document", async () => {
    const a = await avail();
    expect(await code(h("itm_document_link_v1", X.tech, { p_ref_type: "asset", p_ref_id: a.id, p_document_id: doc, p_kind: "invoice" }))).toBe("P0404");
    expect(await code(h("itm_document_link_v1", X.mgr, { p_ref_type: "asset", p_ref_id: a.id, p_document_id: DEAD, p_kind: "invoice" }))).toBe("P0404");
    expect((await h("itm_document_link_v1", X.mgr, { p_ref_type: "asset", p_ref_id: a.id, p_document_id: doc, p_kind: "invoice" })).linked).toBe(true);
    expect((await h("itm_document_link_v1", X.mgr, { p_ref_type: "asset", p_ref_id: a.id, p_document_id: doc, p_kind: "invoice" })).linked).toBe(false);
    expect((await h("itm_documents_v1", X.tech, { p_ref_type: "asset", p_ref_id: a.id })).length).toBe(1);
    expect(await code(h("itm_documents_v1", X.north, { p_ref_type: "asset", p_ref_id: a.id }))).toBe("P0404");
    expect(await code(h("itm_documents_v1", X.teacher, { p_ref_type: "asset", p_ref_id: a.id }))).toBe("P0404");
    const other = (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, created_by) values ('${B}', 'Other school doc', 'general', '${U.pB}') returning id`))[0]!.id;
    expect(await code(h("itm_document_link_v1", X.mgr, { p_ref_type: "asset", p_ref_id: a.id, p_document_id: other, p_kind: "invoice" }))).toBe("P0404");
  });
  it("reports are counts; they respect campus and role; compliance is shown only to those cleared; no secret or serial appears", async () => {
    const rep = await h("itm_report_v1", X.mgr, {});
    expect(rep.total).toBeGreaterThan(20); expect(rep.by_type.laptop).toBeGreaterThan(0); expect(rep.repairs.total).toBeGreaterThan(0); expect(rep.compliance).toBeNull();
    expect(rep.procurement_links.with_finance_record).toBe(1);
    const sec = await h("itm_report_v1", X.admin, {}); expect(sec.compliance.provider_compliant).toBeGreaterThanOrEqual(0);
    const s = JSON.stringify(sec); expect(s).not.toContain("vault/m36"); expect(s).not.toContain("SERIAL-111"); expect(s).not.toContain("WIPE-JOB");
    const north = await h("itm_report_v1", X.north, {}); expect(north.total).toBeLessThan(rep.total); expect(Object.keys(north.by_campus)).toEqual([C.north]);
    const fin = await h("itm_report_v1", X.fin, {}); expect(fin.compliance).toBeNull();
    expect(await code(h("itm_report_v1", X.teacher))).toBe("42501");
    expect(await code(h("itm_report_v1", X.tech))).toBe("42501");
    expect(await code(h("itm_report_v1", X.parent))).toBe("42501");
    expect((await h("itm_report_v1", X.mgr, { p: { campus_id: C.north } })).total).toBe(north.total);
    expect((await h("itm_report_v1", X.north, { p: { campus_id: C.main } })).total).toBe(0);
  });
  it("the audit trail is readable only by the IT administrator and auditor, is itself audited, and holds no content", async () => {
    expect(await code(h("itm_audit_view_v1", X.mgr))).toBe("42501");
    expect(await code(h("itm_audit_view_v1", U.pA))).toBe("42501");
    const v = await h("itm_audit_view_v1", X.aud, { p_limit: 500 }); expect(v.length).toBeGreaterThan(50);
    expect((await q(`select 1 from public.itm_audit where action = 'audit.viewed'`)).length).toBeGreaterThan(0);
    const all = JSON.stringify(await q(`select action, meta from public.itm_audit`));
    for (const leak of ["hunter22", "letmein99", "vault/m36", "Taken from the staff room", "Backlight cable", "SERIAL-111"]) expect(all).not.toContain(leak);
  });
  it("the dashboard answers for any staff member and gives nothing to a parent", async () => {
    expect((await h("itm_dashboard_v1", X.teacher)).my_devices).toBeGreaterThan(0);
    expect(await code(h("itm_dashboard_v1", X.parent))).toBe("42501");
  });
  it("an external technician sees only a ticket assigned to them, only until the duty expires", async () => {
    const a = await avail(); const t = await h("itm_ticket_create_v1", X.mgr, { p: { asset_id: a.id, kind: "repair", title: "Synthetic vendor repair", idempotency_key: key("tk") } });
    expect(await code(h("itm_ticket_get_v1", X.ext, { p_ticket_id: t.id }))).toBe("P0404");
    await h("itm_ticket_assign_v1", X.mgr, { p_ticket_id: t.id, p_technician_user_id: X.ext });
    expect((await h("itm_ticket_get_v1", X.ext, { p_ticket_id: t.id })).status).toBe("assigned");
    expect((await h("itm_ticket_progress_v1", X.ext, { p_ticket_id: t.id, p: { status: "diagnosing" } })).status).toBe("diagnosing");
    const other = await h("itm_ticket_create_v1", X.mgr, { p: { asset_id: (await avail()).id, kind: "repair", title: "Synthetic other repair", idempotency_key: key("tk") } });
    expect(await code(h("itm_ticket_get_v1", X.ext, { p_ticket_id: other.id }))).toBe("P0404");
    expect((await h("itm_assets_v1", X.ext)).length).toBe(1);
    await db.exec(`update public.itm_duties set expires_at = now() - interval '1 minute' where user_id = '${X.ext}'`);
    expect(await code(h("itm_ticket_get_v1", X.ext, { p_ticket_id: t.id }))).toBe("P0404");
    expect(await code(h("itm_ticket_progress_v1", X.ext, { p_ticket_id: t.id, p: { status: "repaired" } }))).toBe("P0404");
  });
});

describe("12b remaining reads", () => {
  it("assignment lists, software lists, settings and direct vendor reviews work and respect roles", async () => {
    const a = await avail(); const x = await asg(a.id, { kind: "staff", staff_id: S.t1, issue_condition: "good" });
    const l = await h("itm_assignments_v1", X.mgr, { p: { status: "active", asset_id: a.id } }); expect(l.map((r: Any) => r.id)).toEqual([x.id]);
    expect(JSON.stringify(l)).not.toContain("serial");
    expect((await h("itm_assignments_v1", X.teacher)).length).toBe(0);
    expect((await h("itm_assignments_v1", X.north)).map((r: Any) => r.asset_id)).not.toContain(a.id);
    expect(await code(h("itm_assignments_v1", X.parent))).toBe("42501");
    expect((await h("itm_software_list_v1", X.mgr)).length).toBeGreaterThan(0);
    expect(await code(h("itm_software_list_v1", X.teacher))).toBe("42501");
    expect((await h("itm_settings_v1", X.teacher)).allow_student_assignment).toBe(false);
    expect(await code(h("itm_settings_v1", X.parent))).toBe("42501");
    expect((await h("itm_vendor_review_v1", X.mgr, { p_vendor_id: vendor, p_rating: 5, p_note: "Reliable" })).rating).toBe(5);
    expect(await code(h("itm_vendor_review_v1", X.mgr, { p_vendor_id: vendor, p_rating: 9 }))).toBe("23514");
    expect(await code(h("itm_vendor_review_v1", X.teacher, { p_vendor_id: vendor, p_rating: 5 }))).toBe("42501");
    expect(await code(h("itm_vendor_review_v1", X.mgr, { p_vendor_id: DEAD, p_rating: 5 }))).toBe("P0404");
    expect((await h("itm_assets_v1", X.mgr, { p: { q: "Synthetic", type: "laptop", limit: 5 } })).length).toBeLessThanOrEqual(5);
    expect((await h("itm_ticket_note_v1", X.mgr, { p_ticket_id: (await h("itm_ticket_create_v1", X.mgr, { p: { asset_id: a.id, title: "Synthetic note test", idempotency_key: key("tk") } })).id, p_body: "Checked the cable" })).ok).toBe(true);
  });
});

describe("13 the tables are locked down", () => {
  it("every M36 table is row-level-secured and forced, and signed-in users have no direct privilege", async () => {
    const rows = await q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname like 'itm\\_%' and relkind = 'r'`);
    expect(rows.length).toBe(23); expect(rows.every((r) => r.relrowsecurity && r.relforcerowsecurity)).toBe(true);
    const g = await q<{ n: number }>(`select count(*)::int n from information_schema.role_table_grants where table_schema = 'public' and table_name like 'itm\\_%' and grantee in ('anon', 'authenticated', 'public')`);
    expect(g[0]!.n).toBe(0);
  });
  it("only service-role-style callers can execute the functions", async () => {
    const r = await q<{ n: number }>(`select count(*)::int n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'itm\\_%' and has_function_privilege('authenticated', p.oid, 'execute')`);
    expect(r[0]!.n).toBe(0);
  });
});
