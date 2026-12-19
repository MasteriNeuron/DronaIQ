import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";

const U = {
  principal: "15000000-0000-4000-8000-000000000001",
  admin: "15000000-0000-4000-8000-000000000002",
  parentA: "15000000-0000-4000-8000-000000000003",
  parentB: "15000000-0000-4000-8000-000000000004",
  teacher: "15000000-0000-4000-8000-000000000005",
  tenantBPrincipal: "15000000-0000-4000-8000-000000000006",
};

let db: PGlite;
let tenantA = "";
let tenantB = "";
let sessionA = "";
let studentA = "";
let studentB = "";
let vehicleA = "";
let driverA = "";
let routeA = "";
let stop1 = "";
let stop2 = "";
let tripA = "";

beforeAll(async () => {
  db = await createDb();
  for (const id of Object.values(U)) {
    await db.query(`insert into auth.users (id) values ($1)`, [id]);
  }
  const ta = await db.query<{ id: string }>(`insert into public.tenants (slug, board, name, status) values ('m15-school-a', 'CBSE', 'M15 School A', 'active') returning id`);
  const tb = await db.query<{ id: string }>(`insert into public.tenants (slug, board, name, status) values ('m15-school-b', 'CBSE', 'M15 School B', 'active') returning id`);
  tenantA = ta.rows[0]!.id;
  tenantB = tb.rows[0]!.id;

  const memberships: Array<[string, string, string]> = [
    [tenantA, U.principal, "principal"],
    [tenantA, U.admin, "admin_staff"],
    [tenantA, U.parentA, "parent"],
    [tenantA, U.parentB, "parent"],
    [tenantA, U.teacher, "teacher"],
    [tenantB, U.tenantBPrincipal, "principal"],
  ];
  for (const [tid, uid, role] of memberships) {
    await db.query(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values ($1, $2, $3, 'active')`, [tid, uid, role]);
  }

  const sess = await db.query<{ id: string }>(
    `insert into public.academic_sessions (tenant_id, name, starts_on, ends_on, is_active, status) values ($1, '2026-27', '2026-04-01', '2027-03-31', true, 'active') returning id`,
    [tenantA],
  );
  sessionA = sess.rows[0]!.id;

  const sA = await db.query<{ id: string }>(
    `insert into public.students (tenant_id, admission_no, full_name, class_label) values ($1, 'ADM-M15-1', 'Student A', '5-A') returning id`,
    [tenantA],
  );
  const sB = await db.query<{ id: string }>(
    `insert into public.students (tenant_id, admission_no, full_name, class_label) values ($1, 'ADM-M15-2', 'Student B', '5-B') returning id`,
    [tenantA],
  );
  studentA = sA.rows[0]!.id;
  studentB = sB.rows[0]!.id;

  // Authoritative guardian links (Module 4)
  const gA = await db.query<{ id: string }>(`insert into public.guardians (tenant_id, user_id, full_name, phone) values ($1, $2, 'Parent A', '+919876543210') returning id`, [tenantA, U.parentA]);
  const gB = await db.query<{ id: string }>(`insert into public.guardians (tenant_id, user_id, full_name, phone) values ($1, $2, 'Parent B', '+919876543211') returning id`, [tenantA, U.parentB]);
  await db.query(`insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values ($1, $2, $3, 'mother', true)`, [tenantA, studentA, gA.rows[0]!.id]);
  await db.query(`insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values ($1, $2, $3, 'father', true)`, [tenantA, studentB, gB.rows[0]!.id]);

  // Existing transport base tables (018 + 042): 1-seat bus to test capacity & waitlist cleanly
  const v = await db.query<{ id: string }>(
    `insert into public.transport_vehicles (tenant_id, reg_no, seats, active) values ($1, 'DL01AB1234', 1, true) returning id`,
    [tenantA],
  );
  vehicleA = v.rows[0]!.id;
  const d = await db.query<{ id: string }>(
    `insert into public.transport_staff (tenant_id, role, full_name, gender, vehicle_id, active) values ($1, 'driver', 'Driver One', 'male', $2, true) returning id`,
    [tenantA, vehicleA],
  );
  driverA = d.rows[0]!.id;

  // Add an expired driver licence compliance document to verify expired_compliance_docs reporting
  await db.query(
    `insert into public.transport_documents (tenant_id, doc_type, expires_on, staff_id) values ($1, 'driver_license', '2025-01-01', $2)`,
    [tenantA, driverA],
  );

  const r = await db.query<{ id: string }>(
    `insert into public.transport_routes (tenant_id, route_code, name, vehicle_id, driver_id, morning_start_time, afternoon_start_time, status)
     values ($1, 'R-01', 'North Loop', $2, $3, '07:00', '14:00', 'active') returning id`,
    [tenantA, vehicleA, driverA],
  );
  routeA = r.rows[0]!.id;
  const st1 = await db.query<{ id: string }>(
    `insert into public.transport_stops (tenant_id, route_id, stop_order, name) values ($1, $2, 1, 'Gate 1') returning id`,
    [tenantA, routeA],
  );
  const st2 = await db.query<{ id: string }>(
    `insert into public.transport_stops (tenant_id, route_id, stop_order, name) values ($1, $2, 2, 'School Campus') returning id`,
    [tenantA, routeA],
  );
  stop1 = st1.rows[0]!.id;
  stop2 = st2.rows[0]!.id;

  const t = await db.query<{ id: string }>(
    `insert into public.transport_trips (tenant_id, route_id, vehicle_id, trip_date, direction, status, started_at)
     values ($1, $2, $3, current_date, 'pickup', 'in_progress', now()) returning id`,
    [tenantA, routeA, vehicleA],
  );
  tripA = t.rows[0]!.id;
}, 120_000);

afterAll(async () => {
  await db?.close();
});

const KEY = (n: string) => `m15-pglite-${n}-0000000000`;
const asSvc = <T>(fn: () => Promise<T>) => as(db, { role: "service_role" }, fn);

describe("Module 15 Transport & Fleet database (remediated contract; the real-PostgreSQL suites cover concurrency)", () => {
  const apply = (student: string, key: string, actor = U.parentA) =>
    db.query<{ res: { replayed: boolean; application: { id: string; student_id: string } } }>(
      `select public.transport_apply_for_seat($1,$2,$3,$4,$5,$6,$7,false,$8) as res`,
      [tenantA, actor, student, sessionA, routeA, stop1, stop2, key],
    ).then((r) => r.rows[0]!.res);

  it("replays idempotently for the same actor and payload, rejects key reuse for another student, and enforces strong keys", async () => {
    const a = await asSvc(() => apply(studentA, KEY("a")));
    const b = await asSvc(() => apply(studentA, KEY("a")));
    expect(a.replayed).toBe(false);
    expect(b.replayed).toBe(true);
    expect(b.application.id).toBe(a.application.id);
    expect(await denied(asSvc(() => apply(studentB, KEY("a"))))).toBe("P0409");
    expect(await denied(asSvc(() => apply(studentB, "short")))).toBe("22023");
  });

  it("allocates within vehicle capacity and waitlists in order, then promotes when the seat is released", async () => {
    // The fixture's expired driver licence must block allocation (M2); renew it to test capacity.
    await db.query(`update public.transport_documents set expires_on = '2025-01-01' where tenant_id=$1`, [tenantA]);
    const blockedApp = (await db.query<{ id: string }>(`select id from public.transport_applications where tenant_id=$1 and student_id=$2`, [tenantA, studentA])).rows[0]!.id;
    expect(await denied(asSvc(() => db.query(`select public.transport_allocate_seat($1,$2,$3,true)`, [tenantA, U.principal, blockedApp])))).toBe("P0409");
    await db.query(`update public.transport_documents set expires_on = '2099-01-01' where tenant_id=$1`, [tenantA]);
    const b = await asSvc(() => apply(studentB, KEY("b"), U.parentB));
    const alloc = (id: string) => db.query<{ r: { status: string; waitlist_position?: number } }>(`select public.transport_allocate_seat($1,$2,$3,true) r`, [tenantA, U.principal, id]).then((r) => r.rows[0]!.r);
    const first = await asSvc(async () => alloc((await db.query<{ id: string }>(`select id from public.transport_applications where tenant_id=$1 and student_id=$2`, [tenantA, studentA])).rows[0]!.id));
    expect(first.status).toBe("allocated");
    const second = await asSvc(() => alloc(b.application.id));
    expect(second.status).toBe("waitlisted");
    expect(second.waitlist_position).toBe(1);
    await db.query(`update public.student_transport_assignments set status='ended', effective_to=current_date where tenant_id=$1 and student_id=$2`, [tenantA, studentA]);
    const promoted = await db.query<{ status: string }>(`select status from public.transport_applications where id=$1`, [b.application.id]);
    expect(promoted.rows[0]!.status).toBe("allocated");
  });

  it("denies direct writes of GPS pings and hides expired pings from staff; parents see no raw pings", async () => {
    expect(await denied(asSvc(() => db.query(`insert into public.transport_gps_events (tenant_id, trip_id, vehicle_id, latitude, longitude, recorded_at, expires_at) values ($1,$2,$3,28.6,77.2,now(),now()+interval '1 day')`, [tenantA, tripA, vehicleA])))).toBe("42501");
    await db.query(`insert into public.transport_gps_events (tenant_id, trip_id, vehicle_id, latitude, longitude, recorded_at, expires_at) values ($1,$2,$3,28.6,77.2,now()-interval '3 hours',now()-interval '2 hours'), ($1,$2,$3,28.7,77.3,now(),now()+interval '1 day')`, [tenantA, tripA, vehicleA]);
    const staff = await as(db, { role: "authenticated", userId: U.principal }, () => db.query(`select 1 from public.transport_gps_events where tenant_id=$1`, [tenantA]));
    expect(staff.rows).toHaveLength(1);
    const parent = await as(db, { role: "authenticated", userId: U.parentA }, () => db.query(`select 1 from public.transport_gps_events where tenant_id=$1`, [tenantA]));
    expect(parent.rows).toHaveLength(0);
    const pruned = await asSvc(() => db.query<{ r: { deleted: number } }>(`select public.transport_prune_gps_events(1000, 5) r`));
    expect(pruned.rows[0]!.r.deleted).toBeGreaterThanOrEqual(1);
    expect((await db.query(`select 1 from public.transport_gps_events where expires_at < now()`)).rows).toHaveLength(0);
  });

  it("only the fuel-log transaction may advance the odometer and vehicle spec upserts never reset it", async () => {
    const fuel = (odo: number, k: string) => db.query(`select public.transport_record_fuel_log($1,$2,$3,current_date,'diesel',40,400000,$4,'v',null,$5) r`, [tenantA, U.principal, vehicleA, odo, k]);
    await asSvc(() => fuel(5000, KEY("f1")));
    expect(await denied(asSvc(() => fuel(100, KEY("f2"))))).toBe("P0422");
    await asSvc(() => db.query(`select public.transport_upsert_vehicle_spec($1,$2,$3,'owned','diesel',null,null,null,null,false,false,null,null,'main')`, [tenantA, U.principal, vehicleA]));
    const odo = await db.query<{ o: string }>(`select current_odometer_km::text o from public.transport_vehicle_specs where vehicle_id=$1`, [vehicleA]);
    expect(Number(odo.rows[0]!.o)).toBe(5000);
    expect(await denied(db.query(`update public.transport_vehicle_specs set current_odometer_km = 0 where vehicle_id=$1`, [vehicleA]))).toBe("55000");
  });

  it("reports incidents idempotently and never reports unpaid dues without evidence", async () => {
    const inc = () => db.query<{ r: { replayed: boolean } }>(`select public.transport_report_incident($1,$2,'breakdown','medium','Flat tyre near gate',$3,$4,$5,$6,null) r`, [tenantA, U.principal, KEY("i1"), routeA, tripA, vehicleA]);
    expect((await asSvc(inc)).rows[0]!.r.replayed).toBe(false);
    expect((await asSvc(inc)).rows[0]!.r.replayed).toBe(true);
    const nd = await asSvc(() => db.query<{ r: Record<string, unknown> }>(`select public.transport_check_no_dues($1,$2,$3) r`, [tenantA, studentB, sessionA]));
    expect(nd.rows[0]!.r).toBeDefined();
    expect(JSON.stringify(nd.rows[0]!.r)).not.toMatch(/"cleared"/);
  });
});
