/**
 * Transport staff screen, receivables account list and gate visitor lists over HTTP: a campus-limited principal stays inside their campuses.
 * Real route handlers, permission gate and SQL on PGlite (multi-campus fixture); only sign-in is replaced. All data is synthetic.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { seedMulticampus, C, T, U } from "./multicampus-fixture";
import { setHttpDb, httpReq, hit, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { GET as assignments, POST as assign } from "@/app/api/v1/transport/assignments/route";
import { GET as overview } from "@/app/api/v1/transport/routes/route";
import { GET as visitors } from "@/app/api/v1/gate/visitors/route";
import { GET as activeVisitors } from "@/app/api/v1/gate/visitors/active/route";
import { GET as receivables } from "@/app/api/v1/finance/receivables/route";
import { POST as board } from "@/app/api/v1/transport/trips/[id]/boarding/route";

let db: PGlite; let st: (n: number) => string; let route: string; let stop: string; let trip: string; const rows: Record<number, string> = {};
const A = T.A;
const ask = async (h: unknown, method: string, user: string, body?: unknown, params: Record<string, string> = {}) =>
  hit(h as never, httpReq(method, "/api/v1/transport", { user, tenant: A }, body), { params: Promise.resolve(params) } as never) as Promise<{ status: number; json: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any
const one = async (sql: string) => (await db.query<{ id: string }>(sql)).rows[0]!.id;
const ids = (list: Array<Record<string, string>>, key: string) => list.map((x) => String(x[key]));

beforeAll(async () => {
  db = await createDb(); setHttpDb(db); const fx = await seedMulticampus(db); st = fx.stu; await seedEntitlements(db, [A]);
  await db.exec("set session_replication_role = replica");
  route = await one(`insert into public.transport_routes (tenant_id, route_code, name, driver_id) values ('${A}', 'R1', 'Synthetic route', gen_random_uuid()) returning id`);
  stop = await one(`insert into public.transport_stops (tenant_id, route_id, stop_order, name) values ('${A}', '${route}', 1, 'Synthetic stop') returning id`);
  trip = await one(`insert into public.transport_trips (tenant_id, route_id, vehicle_id, trip_date, direction, status) values ('${A}', '${route}', gen_random_uuid(), current_date, 'pickup', 'in_progress') returning id`);
  for (const n of [1, 14]) rows[n] = await one(`insert into public.student_transport_assignments (tenant_id, student_id, route_id, pickup_stop_id, drop_stop_id, effective_from, status) values ('${A}', '${st(n)}', '${route}', '${stop}', '${stop}', current_date - 10, 'active') returning id`);
  for (const n of [1, 14]) await db.exec(`insert into public.student_invoices (tenant_id, student_id, invoice_no, period_label, due_date, gross_paise) values ('${A}', '${st(n)}', 'SYN-${n}', 'Term 1', current_date - 40, 100000)`);
  for (const [pass, campus] of [["V-MAIN", C.main], ["V-NORTH", C.north]] as const) await db.exec(`insert into public.gate_visitors (tenant_id, pass_no, visitor_name, phone, visitor_type, purpose, logged_by, campus_id, status, checked_in_at) values ('${A}', '${pass}', 'Synthetic ${pass}', '9000000000', 'guest', 'synthetic', '${U.pA}', '${campus}', 'checked_in', now())`);
  await db.exec("set session_replication_role = origin");
}, 300_000);

describe("transport staff access stays inside the caller's campuses", () => {
  it("lists only their campuses' students and assignments; a school-wide principal sees both", async () => {
    const mine = await ask(assignments, "GET", U.cpMain);
    expect(mine.status).toBe(200);
    expect(ids(mine.json, "student_id")).toEqual([st(1)]);
    const screen = await ask(overview, "GET", U.cpMain);
    expect(screen.status).toBe(200);
    expect(ids(screen.json.students, "id")).toContain(st(1));
    expect(ids(screen.json.students, "id")).not.toContain(st(14));
    expect(screen.json.routes).toHaveLength(1);
    const all = await ask(assignments, "GET", U.pA);
    expect(ids(all.json, "student_id").sort()).toEqual([st(1), st(14)].sort());
  });

  it("cannot assign, change or record boarding for a north-campus student", async () => {
    expect((await ask(assign, "POST", U.cpMain, { student_id: st(15), route_id: route, pickup_stop_id: stop, drop_stop_id: stop })).status).toBe(404);
    expect((await ask(assign, "POST", U.cpMain, { assignment_id: rows[14], status: "paused" })).status).toBe(404);
    expect((await ask(board, "POST", U.cpMain, { student_id: st(14), stop_id: stop, event_type: "boarded" }, { id: trip })).status).toBe(404);
    const unchanged = await db.query<{ status: string }>(`select status from public.student_transport_assignments where id = '${rows[14]}'`);
    expect(unchanged.rows[0]!.status).toBe("active");
    expect((await ask(board, "POST", U.cpMain, { student_id: st(1), stop_id: stop, event_type: "boarded" }, { id: trip })).status).toBe(201);
  });
});

describe("the per-student receivables list stays inside the caller's campuses", () => {
  it("narrows the accounts, not the school's totals", async () => {
    const mine = await ask(receivables, "GET", U.cpMain);
    expect(mine.status).toBe(200);
    const data = mine.json.data ?? mine.json;
    expect(ids(data.accounts, "student_id")).toContain(st(1));
    expect(ids(data.accounts, "student_id")).not.toContain(st(14));
    const all = await ask(receivables, "GET", U.pA);
    const full = all.json.data ?? all.json;
    // the fixture bills further students at both campuses: what a main-campus principal loses is exactly the north-campus ones (13 to 16)
    const north = [13, 14, 15, 16].map((n) => st(n)), hidden = ids(full.accounts, "student_id").filter((x) => !ids(data.accounts, "student_id").includes(x));
    expect(hidden).toContain(st(14));
    expect(hidden.every((x) => north.includes(x))).toBe(true);
    expect(ids(data.accounts, "student_id").some((x) => north.includes(x))).toBe(false);
    expect(data.total_pending_paise).toBe(full.total_pending_paise);
  });
});

describe("the older visitor lists follow the same campus rule as the reception screens", () => {
  it("shows a main-campus principal main-campus visitors only", async () => {
    const passes = (j: any) => (Array.isArray(j) ? j : j.items).map((v: { pass_no: string }) => v.pass_no).sort(); // eslint-disable-line @typescript-eslint/no-explicit-any
    for (const h of [visitors, activeVisitors]) {
      const mine = await ask(h, "GET", U.cpMain);
      expect(mine.status).toBe(200);
      expect(passes(mine.json)).toEqual(["V-MAIN"]);
      expect(passes((await ask(h, "GET", U.pA)).json)).toEqual(["V-MAIN", "V-NORTH"]);
    }
  });
});
