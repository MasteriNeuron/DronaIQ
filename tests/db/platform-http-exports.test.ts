/**
 * Second-pass HTTP verification, CSV exports, through the real route handlers: /api/v1/exports/[entity] (students, staff), /api/v1/inventory/items?format=csv,
 * /api/v1/extended-day/reports?format=csv and /api/v1/payroll/runs/[id]/bank-csv (permission only). Populated fixture with hostile cell values, a second school,
 * a campus-limited principal and an extended-day coordinator limited to one campus.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, type Rpc } from "@/lib/db/rpc";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { setHttpDb, httpReq, hit, ctxId, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { GET as exportEntity } from "@/app/api/v1/exports/[entity]/route";
import { GET as invItems } from "@/app/api/v1/inventory/items/route";
import { GET as extReports } from "@/app/api/v1/extended-day/reports/route";
import { GET as bankCsv } from "@/app/api/v1/payroll/runs/[id]/bank-csv/route";

type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const h = (fn: string, actor: string, args: Record<string, unknown> = {}) => call<Any>(rpc, fn, { p_tenant_id: A, p_actor_id: actor, ...args });
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const EXTM = id("f", 91), EXTN = id("f", 92);
const TODAY = new Date().toISOString().slice(0, 10), day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const E = (entity: string) => ({ params: Promise.resolve({ entity }) });
const lines = (csv: string) => csv.split("\r\n").filter(Boolean);

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); setHttpDb(db); await seedMulticampus(db); await seedEntitlements(db, [A, B, T.C]);
  // 420 extra students in school A so an export needs more than one page of 200; hostile names among them
  const rows = Array.from({ length: 420 }, (_, i) => `('${`d${String(i + 1).padStart(7, "0")}-0000-4000-8000-0000000000f1`}', '${A}', 'BULK-${i + 1}', 'Synthetic Bulk ${i + 1}', '6', 'active')`);
  await db.exec(`insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) values ${rows.join(",")};
    insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) values
      ('e0000001-0000-4000-8000-0000000000f1', '${A}', 'EVIL-1', '=HYPERLINK("http://evil.example/x","click")', '7', 'active'),
      ('e0000002-0000-4000-8000-0000000000f1', '${A}', 'EVIL-2', '+cmd|'' /C calc''!A0', '7', 'active'),
      ('e0000003-0000-4000-8000-0000000000f1', '${A}', 'EVIL-3', '@SUM(1+1)', '7', 'active'),
      ('e0000004-0000-4000-8000-0000000000f1', '${A}', 'EVIL-4', 'Synthetic, "Quoted" Name', '7', 'active');
    insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, reorder_level, unit_cost_paise) values
      ('${A}', 'EV-1', '=1+1 Synthetic EVILITEM', 'stationery', 'box', 5, 1, 100), ('${A}', 'OK-1', 'Synthetic SCHOOLAITEM', 'stationery', 'box', 5, 1, 100), ('${B}', 'B-1', 'Synthetic SCHOOLBITEM', 'stationery', 'box', 5, 1, 100);`);
  // staff: two in school A, one with a hostile name, one in B
  await db.exec(`insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, designation, department, staff_category, joining_date, status) values
    ('${A}', '${U.teacher}', 'ST-1', '=SUM(A1:A9) Synthetic Staff', 'Teacher', 'Maths', 'teaching', '2024-04-01', 'active'),
    ('${A}', '${U.office}', 'ST-2', 'Synthetic Office Person', 'Clerk', 'Office', 'non_teaching', '2024-04-01', 'active'),
    ('${B}', '${U.pB}', 'STB-1', 'Synthetic SCHOOLBSTAFF', 'Principal', 'Admin', 'teaching', '2024-04-01', 'active')`);
  // extended day in A: one programme per campus, coordinators limited to their campus
  await db.exec(`insert into auth.users (id) values ('${EXTM}'), ('${EXTN}');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values ('${id("d", 91)}', '${A}', '${EXTM}', 'admin_staff', 'active'), ('${id("d", 92)}', '${A}', '${EXTN}', 'admin_staff', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values ('${A}', '${id("d", 91)}', 'campus', '${C.main}'), ('${A}', '${id("d", 92)}', 'campus', '${C.north}');`);
  await h("ext_duty_assign_v1", U.pA, { p_user_id: EXTM, p_role: "coordinator", p_campus_id: C.main });
  await h("ext_duty_assign_v1", U.pA, { p_user_id: EXTN, p_role: "coordinator", p_campus_id: C.north });
  const prog = (actor: string, campus: string, code: string, title: string) => h("ext_programme_save_v1", actor, { p: { campus_id: campus, code, title, category: "after_school", starts_on: TODAY, ends_on: day(60), capacity: 20, waitlist_limit: 5, fee_amount_paise: 0, min_age_years: null, max_age_years: null } });
  await prog(EXTM, C.main, "EXT-MAIN", "Synthetic MAINPROG chess"); await prog(EXTN, C.north, "EXT-NORTH", "=Synthetic NORTHPROG robotics");
}, 600_000);

const csvOk = (r: { status: number; headers: Headers; text: string }, filename: RegExp) => {
  expect(r.status, r.text.slice(0, 200)).toBe(200); expect(r.headers.get("content-type")).toMatch(/^text\/csv/); expect(r.headers.get("content-disposition")).toMatch(filename);
};

describe("CSV over HTTP: access", () => {
  it("no session is 401 and carries no data, on every export route", async () => {
    for (const [h_, p, n] of [[exportEntity, "/api/v1/exports/students", E("students")], [exportEntity, "/api/v1/exports/staff", E("staff")], [invItems, "/api/v1/inventory/items?format=csv", undefined], [extReports, "/api/v1/extended-day/reports?format=csv", undefined], [bankCsv, `/api/v1/payroll/runs/${id("9", 1)}/bank-csv`, ctxId(id("9", 1))]] as const) {
      const r = await hit(h_ as never, httpReq("GET", p, { user: null }), n); expect(r.status, p).toBe(401); expect(r.text).not.toContain("Synthetic");
    }
  });
  it("teacher, accountant and parent cannot export students or staff; the refusal carries no record", async () => {
    for (const u of [U.teacher, U.acct, U.parent]) for (const e of ["students", "staff"]) {
      const r = await hit(exportEntity, httpReq("GET", `/api/v1/exports/${e}`, { user: u, tenant: A }), E(e)); expect(r.status, `${u} ${e}`).toBe(403); expect(r.text).not.toMatch(/Synthetic|BULK-|EVIL/);
    }
    const bank = await hit(bankCsv, httpReq("GET", `/api/v1/payroll/runs/${id("9", 1)}/bank-csv`, { user: U.teacher, tenant: A }), ctxId(id("9", 1))); expect(bank.status).toBe(403);
    const unknown = await hit(exportEntity, httpReq("GET", "/api/v1/exports/medical", { user: U.pA, tenant: A }), E("medical")); expect(unknown.status).toBe(404);
    const safeg = await hit(exportEntity, httpReq("GET", "/api/v1/exports/safeguarding", { user: U.pA, tenant: A }), E("safeguarding")); expect(safeg.status).toBe(404);
  });
});

describe("CSV over HTTP: content", () => {
  it("students: right content type and filename, every row of a large set (more than one page), school B excluded, formulas neutralised, quoting intact, no sensitive columns", async () => {
    const r = await hit(exportEntity, httpReq("GET", "/api/v1/exports/students", { user: U.pA, tenant: A }), E("students")); csvOk(r, /attachment; filename="students\.csv"/);
    expect(r.headers.get("cache-control")).toMatch(/no-store/);
    const ls = lines(r.text); expect(ls[0]).toBe("admission_no,full_name,class,section,roll_no,dob,gender,category,rte_beneficiary,pen_number,apaar_status,status,admission_date");
    expect(ls.length - 1).toBe(17 + 420 + 4);                                   // A-1..A-17, 420 bulk rows, 4 hostile rows; nothing of B or C
    expect(r.text).not.toMatch(/B-\d|C-\d|Synthetic B\d|Synthetic C\d/);
    expect(r.text).toContain(`'=HYPERLINK`); expect(r.text).toContain(`'+cmd`); expect(r.text).toContain(`'@SUM`);
    for (const l of ls.slice(1)) expect(l).not.toMatch(/^[=+@-]|,[=+@]/);       // no cell starts as a formula
    expect(r.text).toContain('"Synthetic, ""Quoted"" Name"');
    expect(r.text.toLowerCase()).not.toMatch(/medical|allerg|aadhaar|apaar_id|blood|password|token/);
  });
  it("staff: school-bounded, formula neutralised, columns limited (no salary, bank or identity numbers)", async () => {
    const r = await hit(exportEntity, httpReq("GET", "/api/v1/exports/staff", { user: U.pA, tenant: A }), E("staff")); csvOk(r, /filename="staff\.csv"/);
    expect(r.text).toContain("ST-2"); expect(r.text).not.toContain("SCHOOLBSTAFF"); expect(r.text).toContain(`'=SUM(A1:A9)`);
    expect(lines(r.text)[0]).toBe("employee_code,full_name,email,phone,designation,department,staff_category,joining_date,status");
  });
  it("empty dataset: school C has no staff, so the file is a header line only, still a valid CSV attachment", async () => {
    const r = await hit(exportEntity, httpReq("GET", "/api/v1/exports/staff", { user: U.pC, tenant: T.C }), E("staff")); csvOk(r, /staff\.csv/); expect(lines(r.text)).toHaveLength(1);
  });
  it("school B's principal exports only school B", async () => {
    const r = await hit(exportEntity, httpReq("GET", "/api/v1/exports/students", { user: U.pB, tenant: B }), E("students")); expect(r.status).toBe(200);
    expect(lines(r.text).length - 1).toBe(3); expect(r.text).not.toMatch(/A-\d|BULK|EVIL/);
  });
  it("inventory stock: formula neutralised, school-bounded", async () => {
    const r = await hit(invItems, httpReq("GET", "/api/v1/inventory/items?format=csv", { user: U.pA, tenant: A })); csvOk(r, /inventory-stock\.csv/);
    expect(r.text).toContain("SCHOOLAITEM"); expect(r.text).not.toContain("SCHOOLBITEM"); expect(r.text).toMatch(/'=1\+1/); expect(r.text).not.toMatch(/(^|,)=1\+1/m);
  });
});

describe("CSV over HTTP: campus bounds on exports", () => {
  it("extended-day report CSV: a coordinator sees programmes the rule allows; formula cells are defused; the content type and filename are right", async () => {
    const r = await hit(extReports, httpReq("GET", "/api/v1/extended-day/reports?kind=participation&format=csv", { user: EXTM, tenant: A })); csvOk(r, /extended-day-participation\.csv/);
    expect(r.text).not.toMatch(/,"=|^"=/m);
    const deny = await hit(extReports, httpReq("GET", "/api/v1/extended-day/reports?kind=participation&format=csv", { user: U.parent, tenant: A })); expect([403, 404]).toContain(deny.status); expect(deny.text).not.toContain("MAINPROG");
  });
  it("RECORDED FINDING check: does the extended-day report limit a coordinator to their own campus?", async () => {
    const m = await hit(extReports, httpReq("GET", "/api/v1/extended-day/reports?kind=participation&format=csv", { user: EXTM, tenant: A }));
    expect(m.text).toContain("MAINPROG"); expect(m.text, "a main-campus coordinator can read the north campus programme list").not.toContain("NORTHPROG");
  });
  it("CONFIRMED GAP (documented, not fixed): the core student export is tenant-wide, so a principal limited to the main campus receives north-campus students too", async () => {
    // Core SIS (students, exports) predates M28 and has no campus awareness in its service or SQL. Fixing it needs a campus-aware listing RPC and a migration, which is
    // a design change to a tenant-level module, so it is recorded in the security review instead. When it is fixed this assertion must flip to "not.toContain".
    const r = await hit(exportEntity, httpReq("GET", "/api/v1/exports/students", { user: U.cpMain, tenant: A }), E("students"));
    expect(r.status).toBe(200);
    expect(r.text).toContain("A-13,");                       // a north-campus student is in a main-campus principal's file
    expect(r.text).not.toMatch(/(^|\r\n)B-\d|(^|\r\n)C-\d/);  // but never another school
  });
});
