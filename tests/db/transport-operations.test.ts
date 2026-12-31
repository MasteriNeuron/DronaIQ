import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createTransportOperationsService } from "@/lib/modules/transport-operations/service";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const UA = "10000000-0000-4000-8000-0000000000a1";
const UB = "10000000-0000-4000-8000-0000000000b1";
const PA = "10000000-0000-4000-8000-0000000000a2";
const PB = "10000000-0000-4000-8000-0000000000b2";
const PC = "10000000-0000-4000-8000-0000000000b3";
const SA = "20000000-0000-4000-8000-0000000000a1";
const SB = "20000000-0000-4000-8000-0000000000a2";
const SC = "20000000-0000-4000-8000-0000000000b1";
const GA = "30000000-0000-4000-8000-0000000000a1";
const GB = "30000000-0000-4000-8000-0000000000a2";
const GC = "30000000-0000-4000-8000-0000000000b1";
const VA = "40000000-0000-4000-8000-0000000000a1";
const VB = "40000000-0000-4000-8000-0000000000b1";
const DRA = "50000000-0000-4000-8000-0000000000a1";
const DRB = "50000000-0000-4000-8000-0000000000a2";
const DRC = "50000000-0000-4000-8000-0000000000b1";
let RA = "";
let RAA = "";
let RB = "";
const ST1 = "70000000-0000-4000-8000-0000000000a1";
const ST2 = "70000000-0000-4000-8000-0000000000a2";
const ST3 = "70000000-0000-4000-8000-0000000000a3";
const ST4 = "70000000-0000-4000-8000-0000000000a4";
const ST5 = "70000000-0000-4000-8000-0000000000b1";
const ST6 = "70000000-0000-4000-8000-0000000000b2";

let db: PGlite;
let rpc: Rpc;
let TRIP_A = "";
const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const asUser = <T>(userId: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId }, fn);
const failCode = async (fn: string, args: Record<string, unknown>) => {
  try { await call(rpc, fn, args); } catch (e) { if (e instanceof RpcError) return e.code; throw e; }
  throw new Error(`${fn} unexpectedly succeeded`);
};

beforeAll(async () => {
  db = await createDb();
  rpc = pgliteRpc(db);
  await db.exec(`
    insert into auth.users (id) values ('${UA}'), ('${UB}'), ('${PA}'), ('${PB}'), ('${PC}');
    insert into public.tenants (id, slug, board, name) values
      ('${TA}', 'transport-a', 'CBSE', 'Transport School A'), ('${TB}', 'transport-b', 'CBSE', 'Transport School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${UA}', 'principal', 'active'), ('${TB}', '${UB}', 'principal', 'active'),
      ('${TA}', '${PA}', 'parent', 'active'), ('${TA}', '${PB}', 'parent', 'active'), ('${TB}', '${PC}', 'parent', 'active');
    insert into public.students (id, tenant_id, admission_no, full_name, class_label, guardian_name, guardian_phone) values
      ('${SA}', '${TA}', 'A001', 'Child A', 'Class 1', 'Parent A', '+919876543210'),
      ('${SB}', '${TA}', 'A002', 'Child B', 'Class 2', 'Parent B', '+919876543211'),
      ('${SC}', '${TB}', 'B001', 'Child C', 'Class 3', 'Parent C', '+919876543212');
    insert into public.guardians (id, tenant_id, user_id, full_name, email) values
      ('${GA}', '${TA}', '${PA}', 'Parent A', 'parent-a@example.test'),
      ('${GB}', '${TA}', '${PB}', 'Parent B', 'parent-b@example.test'),
      ('${GC}', '${TB}', '${PC}', 'Parent C', 'parent-c@example.test');
    insert into public.student_guardians (tenant_id, student_id, guardian_id) values
      ('${TA}', '${SA}', '${GA}'), ('${TA}', '${SB}', '${GB}'), ('${TB}', '${SC}', '${GC}');
    insert into public.transport_vehicles (id, tenant_id, reg_no) values
      ('${VA}', '${TA}', 'MH12AB1234'), ('${VB}', '${TB}', 'MH14CD5678');
    insert into public.transport_staff (id, tenant_id, role, full_name, gender, vehicle_id) values
      ('${DRA}', '${TA}', 'driver', 'Driver A1', 'other', '${VA}'),
      ('${DRB}', '${TA}', 'driver', 'Driver A2', 'other', '${VA}'),
      ('${DRC}', '${TB}', 'driver', 'Driver B', 'other', '${VB}');
  `);
  RA = (await call<{ id: string }>(rpc, "transport_route_upsert", {
    p_tenant_id: TA, p_actor: UA,
    p_data: { route_code: "A-1", name: "School A Route 1", vehicle_id: VA, driver_id: DRA },
  })).id;
  RAA = (await call<{ id: string }>(rpc, "transport_route_upsert", {
    p_tenant_id: TA, p_actor: UA,
    p_data: { route_code: "A-2", name: "School A Route 2", vehicle_id: VA, driver_id: DRB },
  })).id;
  RB = (await call<{ id: string }>(rpc, "transport_route_upsert", {
    p_tenant_id: TB, p_actor: UB,
    p_data: { route_code: "B-1", name: "School B Route 1", vehicle_id: VB, driver_id: DRC },
  })).id;
  for (const [tenant, actor, route, one, two] of [
    [TA, UA, RA, ST1, ST2], [TA, UA, RAA, ST3, ST4], [TB, UB, RB, ST5, ST6],
  ]) {
    await call(rpc, "transport_stops_replace", {
      p_tenant_id: tenant, p_actor: actor, p_route_id: route,
      p_stops: [
        { id: one, stop_order: 1, name: "Main Road", scheduled_pickup_time: "07:30", scheduled_drop_time: "15:30" },
        { id: two, stop_order: 2, name: "Market", scheduled_pickup_time: "07:45", scheduled_drop_time: "15:15" },
      ],
    });
  }
  await call(rpc, "transport_assignment_upsert", {
    p_tenant_id: TA, p_actor: UA, p_data: { student_id: SA, route_id: RA, pickup_stop_id: ST1, drop_stop_id: ST2 },
  });
  await call(rpc, "transport_assignment_upsert", {
    p_tenant_id: TA, p_actor: UA, p_data: { student_id: SB, route_id: RAA, pickup_stop_id: ST3, drop_stop_id: ST4 },
  });
  await call(rpc, "transport_assignment_upsert", {
    p_tenant_id: TB, p_actor: UB, p_data: { student_id: SC, route_id: RB, pickup_stop_id: ST5, drop_stop_id: ST6 },
  });
  const tripForB = await call<{ id: string }>(rpc, "transport_trip_start", {
    p_tenant_id: TA, p_actor: UA, p_data: { route_id: RAA, direction: "pickup", trip_date: "2026-11-29" },
  });
  await call(rpc, "transport_boarding_record", {
    p_tenant_id: TA, p_actor: UA, p_trip_id: tripForB.id, p_student_id: SB, p_stop_id: ST3, p_event_type: "boarded",
  });
  const tripForC = await call<{ id: string }>(rpc, "transport_trip_start", {
    p_tenant_id: TB, p_actor: UB, p_data: { route_id: RB, direction: "pickup", trip_date: "2026-11-29" },
  });
  await call(rpc, "transport_boarding_record", {
    p_tenant_id: TB, p_actor: UB, p_trip_id: tripForC.id, p_student_id: SC, p_stop_id: ST5, p_event_type: "boarded",
  });
});

afterAll(async () => { await db.close(); });

describe("school transport operations", () => {
  it("uses forced RLS, tenant_id NOT NULL, SELECT-only client grants, and service-only pinned RPCs", async () => {
    const tableNames = [
      "transport_routes", "transport_stops", "student_transport_assignments",
      "transport_trips", "transport_boarding_events", "transport_notices",
    ];
    const tables = await q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=any($1)`,
      [tableNames],
    );
    expect(tables).toHaveLength(tableNames.length);
    for (const table of tables) {
      expect(table.relrowsecurity, table.relname).toBe(true);
      expect(table.relforcerowsecurity, table.relname).toBe(true);
      const nullable = await q<{ is_nullable: string }>(
        `select is_nullable from information_schema.columns where table_schema='public' and table_name=$1 and column_name='tenant_id'`,
        [table.relname],
      );
      expect(nullable[0]?.is_nullable, table.relname).toBe("NO");
      expect(await q(`select policyname from pg_policies where schemaname='public' and tablename=$1 and cmd <> 'SELECT'`, [table.relname])).toEqual([]);
      const grants = await q<{ can_select: boolean; can_insert: boolean; can_update: boolean; can_delete: boolean }>(
        `select has_table_privilege('authenticated', $1, 'select') can_select,
                has_table_privilege('authenticated', $1, 'insert') can_insert,
                has_table_privilege('authenticated', $1, 'update') can_update,
                has_table_privilege('authenticated', $1, 'delete') can_delete`,
        [`public.${table.relname}`],
      );
      expect(grants[0]).toEqual({ can_select: true, can_insert: false, can_update: false, can_delete: false });
    }

    const functions = await q<{ proc: string; cfg: string[] | null; anon: boolean; authenticated: boolean; service_role: boolean }>(`
      select p.oid::regprocedure::text proc, p.proconfig cfg,
        has_function_privilege('anon', p.oid, 'execute') anon,
        has_function_privilege('authenticated', p.oid, 'execute') authenticated,
        has_function_privilege('service_role', p.oid, 'execute') service_role
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.prosecdef and p.proname like 'transport_%'
    `);
    expect(functions.length).toBeGreaterThanOrEqual(10);
    for (const fn of functions) {
      expect(fn.cfg?.join(","), fn.proc).toContain('search_path=""');
      expect(fn.anon, fn.proc).toBe(false);
      expect(fn.authenticated, fn.proc).toBe(false);
      expect(fn.service_role, fn.proc).toBe(true);
    }
  });

  it("creates routes and ordered stops, assigns a student, and transitions a trip with idempotent boarding", async () => {
    const stops = await q<{ stop_order: number; name: string }>(
      `select stop_order, name from public.transport_stops where tenant_id=$1 and route_id=$2 order by stop_order`, [TA, RA],
    );
    expect(stops.map((stop) => stop.stop_order)).toEqual([1, 2]);
    expect(stops.map((stop) => stop.name)).toEqual(["Main Road", "Market"]);
    await call(rpc, "transport_stops_replace", {
      p_tenant_id: TA, p_actor: UA, p_route_id: RA,
      p_stops: [
        { id: ST2, stop_order: 1, name: "Market", scheduled_pickup_time: "07:45", scheduled_drop_time: "15:15" },
        { id: ST1, stop_order: 2, name: "Main Road", scheduled_pickup_time: "07:30", scheduled_drop_time: "15:30" },
      ],
    });
    const reordered = await q<{ stop_order: number; name: string }>(
      `select stop_order, name from public.transport_stops where tenant_id=$1 and route_id=$2 order by stop_order`, [TA, RA],
    );
    expect(reordered.map((stop) => stop.name)).toEqual(["Market", "Main Road"]);

    const trip = await call<{ id: string }>(rpc, "transport_trip_start", {
      p_tenant_id: TA, p_actor: UA, p_data: { route_id: RA, direction: "pickup", trip_date: "2026-11-29" },
    });
    TRIP_A = trip.id;
    expect((await q<{ status: string }>(`select status from public.transport_trips where id=$1`, [trip.id]))[0]?.status).toBe("in_progress");
    const progress = await call<{ last_stop_id: string; last_ping_at: string }>(rpc, "transport_trip_progress", {
      p_tenant_id: TA, p_actor: UA, p_trip_id: trip.id, p_stop_id: ST1, p_delay_minutes: 4, p_freshness_note: "Traffic delay",
    });
    expect(progress.last_stop_id).toBe(ST1);
    expect(progress.last_ping_at).toBeTruthy();

    const eventArgs = { p_tenant_id: TA, p_actor: UA, p_trip_id: trip.id, p_student_id: SA, p_stop_id: ST1, p_event_type: "boarded" };
    const first = await call<{ id: string }>(rpc, "transport_boarding_record", eventArgs);
    const replay = await call<{ id: string }>(rpc, "transport_boarding_record", eventArgs);
    expect(replay.id).toBe(first.id);
    expect((await q(`select id from public.transport_boarding_events where tenant_id=$1 and trip_id=$2`, [TA, trip.id]))).toHaveLength(1);

    await call(rpc, "transport_trip_complete", { p_tenant_id: TA, p_actor: UA, p_trip_id: trip.id });
    expect((await q<{ status: string; completed_at: string | null }>(`select status, completed_at from public.transport_trips where id=$1`, [trip.id]))[0]).toMatchObject({ status: "completed" });
    expect((await q(`select action from public.dpdp_audit_logs where tenant_id=$1 and action like 'transport.%'`, [TA])).length).toBeGreaterThanOrEqual(6);
  });

  it("rejects overlapping active assignments and cross-tenant students or mutations", async () => {
    expect(await failCode("transport_assignment_upsert", {
      p_tenant_id: TA, p_actor: UA, p_data: { student_id: SA, route_id: RA, pickup_stop_id: ST1, drop_stop_id: ST2 },
    })).toBe("23505");
    expect(await failCode("transport_assignment_upsert", {
      p_tenant_id: TA, p_actor: UA, p_data: { student_id: SC, route_id: RA, pickup_stop_id: ST1, drop_stop_id: ST2 },
    })).toBe("P0404");
    expect(await failCode("transport_route_upsert", {
      p_tenant_id: TA, p_actor: UB, p_data: { route_code: "X-1", name: "Cross school", driver_id: DRA },
    })).toBe("42501");
    expect(await failCode("transport_route_upsert", {
      p_tenant_id: TB, p_actor: UB, p_route_id: RA, p_data: { status: "inactive" },
    })).toBe("P0404");
    expect(await failCode("transport_trip_progress", {
      p_tenant_id: TB, p_actor: UB, p_trip_id: TRIP_A, p_stop_id: ST1,
    })).toBe("P0404");
    expect(await failCode("transport_assignment_upsert", {
      p_tenant_id: TB, p_actor: UB, p_data: { student_id: SA, route_id: RB, pickup_stop_id: ST5, drop_stop_id: ST6 },
    })).toBe("P0404");
  });

  it("fails closed for parents while the Module 4 guardian-access decision is not installed (direct reads and the parent summary)", async () => {
    // Simulate a database without Module 4 by moving its decision function aside (this tree has Module 4 installed), so
    // no guardian may read transport data (M15 acceptance fix F1). The real M4 + M15 path: module15-guardian-m4.pg.mjs.
    await db.exec("alter function private.fam_access_reason(uuid,uuid,uuid,text,text) rename to fam_access_reason_m4");
    expect((await db.query(`select to_regprocedure('private.fam_access_reason(uuid,uuid,uuid,text,text)') as fn`)).rows[0]).toEqual({ fn: null });
    for (const table of ["transport_routes", "transport_stops", "student_transport_assignments", "transport_trips", "transport_boarding_events"]) {
      const rows = await asUser(PA, () => db.query(`select 1 from public.${table}`));
      expect(rows.rows, table).toHaveLength(0);
    }
    const summary = await createTransportOperationsService(rpc).parentSummary({ tenantId: TA, userId: PA, role: "parent" });
    expect(summary.children).toHaveLength(0);
    // staff are not affected
    const principalA = await asUser(UA, () => db.query(`select id from public.transport_routes`));
    expect(principalA.rows).toHaveLength(2);
  });

  it("scopes direct RLS and parent summary to linked children, routes and schools", async () => {
    // Stand-in for the Module 4 decision (the real one is exercised against real PostgreSQL in module15-guardian-rls.pg.mjs):
    // a guardian linked to the student is 'allowed', anyone else 'no_link'. Everything else in this test is the real transport code.
    await db.exec(`
      create or replace function private.fam_access_reason(p_tenant uuid, p_student uuid, p_guardian uuid, p_category text, p_mode text)
      returns text language sql stable security definer set search_path = '' as $$
        select case when exists (select 1 from public.student_guardians sg
                                  where sg.tenant_id = p_tenant and sg.student_id = p_student and sg.guardian_id = p_guardian)
                    then 'allowed' else 'no_link' end
      $$;
    `);
    const parentARoutes = await asUser(PA, () => db.query<{ id: string }>(`select id from public.transport_routes order by id`));
    expect(parentARoutes.rows.map((row) => row.id)).toEqual([RA]);
    const parentAStops = await asUser(PA, () => db.query<{ id: string }>(`select id from public.transport_stops order by id`));
    expect(parentAStops.rows.map((row) => row.id)).toEqual([ST1, ST2]);
    const parentAEvents = await asUser(PA, () => db.query<{ student_id: string }>(`select student_id from public.transport_boarding_events`));
    expect(parentAEvents.rows.every((row) => row.student_id === SA)).toBe(true);
    const parentATrips = await asUser(PA, () => db.query<{ route_id: string }>(`select route_id from public.transport_trips`));
    expect(parentATrips.rows.map((row) => row.route_id)).toEqual([RA]);
    const parentBEvents = await asUser(PB, () => db.query<{ student_id: string }>(`select student_id from public.transport_boarding_events`));
    expect(parentBEvents.rows.map((row) => row.student_id)).toEqual([SB]);

    const principalA = await asUser(UA, () => db.query<{ tenant_id: string }>(`select tenant_id from public.transport_routes order by tenant_id, id`));
    expect(principalA.rows).toHaveLength(2);
    expect(principalA.rows.every((row) => row.tenant_id === TA)).toBe(true);
    const principalB = await asUser(UB, () => db.query<{ id: string }>(`select id from public.transport_routes`));
    expect(principalB.rows.map((row) => row.id)).toEqual([RB]);

    const service = createTransportOperationsService(rpc);
    const parentSummary = await service.parentSummary({ tenantId: TA, userId: PA, role: "parent" });
    expect(parentSummary.children.map((child) => child.student_id)).toEqual([SA]);
    expect(parentSummary.children[0]?.assignment?.route_id).toBe(RA);
    expect(JSON.stringify(parentSummary)).not.toContain("Child B");
    expect(JSON.stringify(parentSummary)).not.toContain("Child C");
    expect(await failCode("transport_parent_summary", { p_tenant_id: TA, p_actor: PC })).toBe("42501");

    const snapshot = await service.snapshot({ tenantId: TB, userId: UB, role: "principal" });
    expect(snapshot.routes.map((route) => route.id)).toEqual([RB]);
    expect(await failCode("transport_principal_summary", { p_tenant_id: TA, p_actor: UB })).toBe("42501");
  });

  it("gives a guardian blocked for transport no route or school notices, in the parent summary or the table (M15 gate survives M19)", async () => {
    await db.query(
      `insert into public.transport_notices (tenant_id, route_id, title, body, expires_at, created_by)
       values ($1, $2, 'Route A diversion', 'Bus leaves from the back gate', now() + interval '1 day', $3),
              ($1, null, 'All routes', 'Early dispersal', now() + interval '1 day', $3)`, [TA, RA, UA],
    );
    const service = createTransportOperationsService(rpc);
    const before = await service.parentSummary({ tenantId: TA, userId: PA, role: "parent" });
    expect(before.notices.map((n) => n.title).sort()).toEqual(["All routes", "Route A diversion"]);
    // the Module 4 decision now blocks every guardian for every category (custody order, suspension, category_block)
    await db.exec(`
      create or replace function private.fam_access_reason(p_tenant uuid, p_student uuid, p_guardian uuid, p_category text, p_mode text)
      returns text language sql stable security definer set search_path = '' as $$ select 'category_block'::text $$;
    `);
    const blocked = await service.parentSummary({ tenantId: TA, userId: PA, role: "parent" });
    expect(blocked.children).toHaveLength(0);
    expect(blocked.boarding_events).toHaveLength(0);
    expect(blocked.notices).toHaveLength(0);
    const direct = await asUser(PA, () => db.query(`select 1 from public.transport_notices`));
    expect(direct.rows).toHaveLength(0);
  });
});
