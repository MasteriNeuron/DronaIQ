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
let studentOtherTenant = "";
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
  const sOther = await db.query<{ id: string }>(
    `insert into public.students (tenant_id, admission_no, full_name, class_label) values ($1, 'ADM-M15-B1', 'Student Other', '5-A') returning id`,
    [tenantB],
  );
  studentA = sA.rows[0]!.id;
  studentB = sB.rows[0]!.id;
  studentOtherTenant = sOther.rows[0]!.id;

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

describe("Module 15 Transport & Fleet database, capacity, GPS privacy & RLS", () => {
  it("enforces cross-tenant FK isolation and idempotent seat applications with capacity waitlist", async () => {
    // Cross-tenant FK rejected on vehicle specs / applications
    expect(
      await denied(
        db.query(
          `insert into public.transport_fee_clearance_snapshots (tenant_id, student_id, academic_session_id, clearance_status, verified_by)
           values ($1, $2, $3, 'cleared', $4)`,
          [tenantA, studentOtherTenant, sessionA, U.admin],
        ),
      ),
    ).toBe("23503");

    // Anon cannot call RPC
    expect(
      await denied(
        as(db, { role: "anon" }, () =>
          db.query(`select public.transport_apply_for_seat($1, $2, $3, $4, $5, $6, $7, false, 'anon-app')`, [
            tenantA, U.parentA, studentA, sessionA, routeA, stop1, stop2,
          ]),
        ),
      ),
    ).toBe("42501");

    // Student A applies twice with same idempotency key
    const a1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { application: { id: string }; replayed: boolean } }>(
        `select public.transport_apply_for_seat($1, $2, $3, $4, $5, $6, $7, false, 'app-stu-a-1') as res`,
        [tenantA, U.parentA, studentA, sessionA, routeA, stop1, stop2],
      ),
    );
    expect(a1.rows[0]!.res.replayed).toBe(false);
    const appAId = a1.rows[0]!.res.application.id;

    const a1Dup = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { replayed: boolean } }>(
        `select public.transport_apply_for_seat($1, $2, $3, $4, $5, $6, $7, false, 'app-stu-a-1') as res`,
        [tenantA, U.parentA, studentA, sessionA, routeA, stop1, stop2],
      ),
    );
    expect(a1Dup.rows[0]!.res.replayed).toBe(true);

    // Allocate seat for Student A (succeeds, reports 1 expired compliance doc, emits outbox event)
    const allocA = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; capacity_used: number; capacity_total: number; expired_compliance_docs: number } }>(
        `select public.transport_allocate_seat($1, $2, $3, true) as res`,
        [tenantA, U.admin, appAId],
      ),
    );
    expect(allocA.rows[0]!.res).toMatchObject({
      status: "allocated",
      capacity_used: 1,
      capacity_total: 1,
      expired_compliance_docs: 1,
    });
    const seatEvt = await db.query(
      `select 1 from public.domain_events where tenant_id = $1 and event_type = 'transport.seat.allocated' and idempotency_key = $2`,
      [tenantA, `transport.seat.allocated:${appAId}`],
    );
    expect(seatEvt.rows).toHaveLength(1);

    // Student B applies for the full 1-seat bus
    const a2 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { application: { id: string } } }>(
        `select public.transport_apply_for_seat($1, $2, $3, $4, $5, $6, $7, false, 'app-stu-b-1') as res`,
        [tenantA, U.parentB, studentB, sessionA, routeA, stop1, stop2],
      ),
    );
    const appBId = a2.rows[0]!.res.application.id;

    // allow_waitlist = false rejects with P0409
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(`select public.transport_allocate_seat($1, $2, $3, false)`, [tenantA, U.admin, appBId]),
        ),
      ),
    ).toBe("P0409");

    // allow_waitlist = true atomically moves Student B to waitlist position 1
    const waitB = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; waitlist_position: number } }>(
        `select public.transport_allocate_seat($1, $2, $3, true) as res`,
        [tenantA, U.admin, appBId],
      ),
    );
    expect(waitB.rows[0]!.res).toMatchObject({ status: "waitlisted", waitlist_position: 1 });
  });

  it("restricts live GPS pings strictly to transport staff and authorized active guardians", async () => {
    // Active ping + expired ping
    await db.query(
      `insert into public.transport_gps_events (tenant_id, trip_id, vehicle_id, latitude, longitude, speed_kmph, provider_ref, recorded_at, expires_at)
       values ($1, $2, $3, 28.613900, 77.209000, 32.5, 'mock-ais140', now(), now() + interval '1 hour')`,
      [tenantA, tripA, vehicleA],
    );
    await db.query(
      `insert into public.transport_gps_events (tenant_id, trip_id, vehicle_id, latitude, longitude, speed_kmph, provider_ref, recorded_at, expires_at)
       values ($1, $2, $3, 28.610000, 77.200000, 28.0, 'mock-ais140', now() - interval '2 days', now() - interval '1 day')`,
      [tenantA, tripA, vehicleA],
    );

    // Anon denied SELECT
    expect(await denied(as(db, { role: "anon" }, () => db.query(`select id from public.transport_gps_events`)))).toBe("42501");

    // Parent A (child assigned to active route) sees ONLY the non-expired ping
    const pA = await as(db, { role: "authenticated", userId: U.parentA }, () => db.query(`select id from public.transport_gps_events`));
    expect(pA.rows).toHaveLength(1);

    // Parent B (child waitlisted, NOT assigned) sees ZERO pings
    const pB = await as(db, { role: "authenticated", userId: U.parentB }, () => db.query(`select id from public.transport_gps_events`));
    expect(pB.rows).toHaveLength(0);

    // Teacher sees ZERO pings
    const teach = await as(db, { role: "authenticated", userId: U.teacher }, () => db.query(`select id from public.transport_gps_events`));
    expect(teach.rows).toHaveLength(0);

    // Tenant B principal sees ZERO pings
    const tb = await as(db, { role: "authenticated", userId: U.tenantBPrincipal }, () => db.query(`select id from public.transport_gps_events`));
    expect(tb.rows).toHaveLength(0);

    // Tenant A principal sees both pings
    const princ = await as(db, { role: "authenticated", userId: U.principal }, () => db.query(`select id from public.transport_gps_events`));
    expect(princ.rows).toHaveLength(2);
  });

  it("reports emergency incidents idempotently (emitting emergency alert outbox) and resolves them", async () => {
    const r1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { incident: { id: string }; event_type: string; replayed: boolean } }>(
        `select public.transport_report_incident($1, $2, 'emergency', 'critical', 'Medical emergency on board', 'inc-emg-1', $3, $4, $5, $6) as res`,
        [tenantA, U.admin, routeA, tripA, vehicleA, studentA],
      ),
    );
    expect(r1.rows[0]!.res).toMatchObject({ event_type: "transport.emergency.alert", replayed: false });
    const incId = r1.rows[0]!.res.incident.id;

    const replay = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { replayed: boolean } }>(
        `select public.transport_report_incident($1, $2, 'emergency', 'critical', 'Medical emergency on board', 'inc-emg-1', $3, $4, $5, $6) as res`,
        [tenantA, U.admin, routeA, tripA, vehicleA, studentA],
      ),
    );
    expect(replay.rows[0]!.res.replayed).toBe(true);

    const evt = await db.query(
      `select 1 from public.domain_events where tenant_id = $1 and event_type = 'transport.emergency.alert' and idempotency_key = $2`,
      [tenantA, `transport.emergency.alert:${incId}`],
    );
    expect(evt.rows).toHaveLength(1);

    // Parent A can read incident linked to Student A; Parent B cannot
    const incA = await as(db, { role: "authenticated", userId: U.parentA }, () => db.query(`select id from public.transport_incidents`));
    expect(incA.rows).toHaveLength(1);
    const incB = await as(db, { role: "authenticated", userId: U.parentB }, () => db.query(`select id from public.transport_incidents`));
    expect(incB.rows).toHaveLength(0);

    const resolved = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { incident: { status: string } } }>(
        `select public.transport_resolve_incident($1, $2, $3, 'Parent notified and first aid provided') as res`,
        [tenantA, U.principal, incId],
      ),
    );
    expect(resolved.rows[0]!.res.incident.status).toBe("resolved");
  });

  it("enforces monotonic odometer and append-only immutability on fuel logs", async () => {
    const f1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { delta_km: number | null; replayed: boolean } }>(
        `select public.transport_record_fuel_log($1, $2, $3, current_date, 'diesel', 40, 360000, 10000, 'HPCL', 'tenants/a/fuel/1.pdf', 'fuel-1') as res`,
        [tenantA, U.admin, vehicleA],
      ),
    );
    expect(f1.rows[0]!.res).toMatchObject({ delta_km: null, replayed: false });

    // Odometer rollback rejected
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(
            `select public.transport_record_fuel_log($1, $2, $3, current_date, 'diesel', 30, 270000, 9500, 'HPCL', null, 'fuel-rollback')`,
            [tenantA, U.admin, vehicleA],
          ),
        ),
      ),
    ).toBe("P0422");

    // Next monotonic fill reports delta_km = 250
    const f2 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { delta_km: string; replayed: boolean } }>(
        `select public.transport_record_fuel_log($1, $2, $3, current_date, 'diesel', 50, 450000, 10250, 'HPCL', null, 'fuel-2') as res`,
        [tenantA, U.admin, vehicleA],
      ),
    );
    expect(Number(f2.rows[0]!.res.delta_km)).toBe(250);

    // Fuel logs are append-only
    expect(await denied(db.query(`delete from public.transport_fuel_logs where vehicle_id = $1`, [vehicleA]))).toBe("55000");
    expect(await denied(db.query(`update public.transport_fuel_logs set total_cost_paise = 1 where vehicle_id = $1`, [vehicleA]))).toBe("55000");
  });

  it("returns truthful Module 25 no-dues evidence without fabricating unpaid dues", async () => {
    // Student B has NO active assignment -> not_applicable
    const noAssign = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { clearance_status: string; has_assignment: boolean } }>(
        `select public.transport_check_no_dues($1, $2, $3) as res`,
        [tenantA, studentB, sessionA],
      ),
    );
    expect(noAssign.rows[0]!.res).toMatchObject({ clearance_status: "not_applicable", has_assignment: false });

    // Student A has an ACTIVE assignment WITHOUT a dues snapshot -> pending_verification (NOT fabricated unpaid!)
    const missing = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { clearance_status: string; outstanding_paise: number | null } }>(
        `select public.transport_check_no_dues($1, $2, $3) as res`,
        [tenantA, studentA, sessionA],
      ),
    );
    expect(missing.rows[0]!.res).toMatchObject({ clearance_status: "pending_verification", outstanding_paise: null });

    // Record authoritative cleared snapshot -> returns cleared
    await db.query(
      `insert into public.transport_fee_clearance_snapshots (tenant_id, student_id, academic_session_id, clearance_status, outstanding_paise, source_invoice_ref, verified_by)
       values ($1, $2, $3, 'cleared', 0, 'INV-TR-2026-001', $4)`,
      [tenantA, studentA, sessionA, U.admin],
    );
    const cleared = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { clearance_status: string; outstanding_paise: number; source_invoice_ref: string } }>(
        `select public.transport_check_no_dues($1, $2, $3) as res`,
        [tenantA, studentA, sessionA],
      ),
    );
    expect(cleared.rows[0]!.res).toMatchObject({
      clearance_status: "cleared",
      outstanding_paise: 0,
      source_invoice_ref: "INV-TR-2026-001",
    });

    // Guardian scoping on clearance snapshots
    const snapA = await as(db, { role: "authenticated", userId: U.parentA }, () => db.query(`select id from public.transport_fee_clearance_snapshots`));
    expect(snapA.rows).toHaveLength(1);
    const snapB = await as(db, { role: "authenticated", userId: U.parentB }, () => db.query(`select id from public.transport_fee_clearance_snapshots`));
    expect(snapB.rows).toHaveLength(0);
  });
});
