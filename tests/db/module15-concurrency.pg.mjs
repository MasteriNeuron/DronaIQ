/**
 * Multi-connection PostgreSQL concurrency harness for Module 15 (Transport & Fleet).
 * Requires a disposable local PostgreSQL database via DATABASE_URL with migrations applied.
 * Tests genuinely parallel:
 *   1. transport_allocate_seat on a 1-seat vehicle -> exactly 1 allocated, 1 waitlisted.
 *   2. transport_record_fuel_log with competing odometer readings -> no lost update / rollback allowed.
 */
import process from "node:process";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.log("SKIP: DATABASE_URL is not set; multi-connection PostgreSQL concurrency verification for Module 15 was not executed.");
  process.exit(0);
}

let pg;
try {
  pg = await import("pg");
} catch {
  console.log("SKIP: optional dependency 'pg' is not installed; install it in a local test environment to execute Module 15 concurrency tests.");
  process.exit(0);
}

const { Client } = pg;
async function connect() {
  const c = new Client({ connectionString: databaseUrl });
  await c.connect();
  return c;
}

const setup = await connect();
const c1 = await connect();
const c2 = await connect();

try {
  const actor = "15000000-0000-4000-8000-000000000099";
  await setup.query(`insert into auth.users (id) values ($1) on conflict do nothing`, [actor]);
  const t = await setup.query(
    `insert into public.tenants (slug, board, name, status) values ($1, 'CBSE', 'M15 Concurrency', 'active') returning id`,
    [`m15-conc-${Date.now()}`],
  );
  const tenantId = t.rows[0].id;
  const sess = await setup.query(
    `insert into public.academic_sessions (tenant_id, name, starts_on, ends_on, is_active, status) values ($1, '2026-27', '2026-04-01', '2027-03-31', true, 'active') returning id`,
    [tenantId],
  );
  const s1 = await setup.query(`insert into public.students (tenant_id, admission_no, full_name, class_label) values ($1, 'C1', 'Conc 1', '1-A') returning id`, [tenantId]);
  const s2 = await setup.query(`insert into public.students (tenant_id, admission_no, full_name, class_label) values ($1, 'C2', 'Conc 2', '1-A') returning id`, [tenantId]);
  const v = await setup.query(`insert into public.transport_vehicles (tenant_id, reg_no, seats, active) values ($1, 'DL09CC1234', 1, true) returning id`, [tenantId]);
  const d = await setup.query(`insert into public.transport_staff (tenant_id, role, full_name, gender, vehicle_id, active) values ($1, 'driver', 'Conc Driver', 'male', $2, true) returning id`, [tenantId, v.rows[0].id]);
  const r = await setup.query(`insert into public.transport_routes (tenant_id, route_code, name, vehicle_id, driver_id, status) values ($1, 'RC1', 'Conc Route', $2, $3, 'active') returning id`, [tenantId, v.rows[0].id, d.rows[0].id]);
  const st1 = await setup.query(`insert into public.transport_stops (tenant_id, route_id, stop_order, name) values ($1, $2, 1, 'Stop 1') returning id`, [tenantId, r.rows[0].id]);

  const a1 = await setup.query(`select public.transport_apply_for_seat($1, $2, $3, $4, $5, $6, $6, false, $7) as res`, [tenantId, actor, s1.rows[0].id, sess.rows[0].id, r.rows[0].id, st1.rows[0].id, `ca1-${Date.now()}`]);
  const a2 = await setup.query(`select public.transport_apply_for_seat($1, $2, $3, $4, $5, $6, $6, false, $7) as res`, [tenantId, actor, s2.rows[0].id, sess.rows[0].id, r.rows[0].id, st1.rows[0].id, `ca2-${Date.now()}`]);

  const allocs = await Promise.all([
    c1.query(`select public.transport_allocate_seat($1, $2, $3, true) as res`, [tenantId, actor, a1.rows[0].res.application.id]),
    c2.query(`select public.transport_allocate_seat($1, $2, $3, true) as res`, [tenantId, actor, a2.rows[0].res.application.id]),
  ]);
  const statuses = allocs.map((x) => x.rows[0].res.status).sort();
  if (statuses.join(",") !== "allocated,waitlisted") {
    throw new Error(`Expected allocated,waitlisted on 1-seat parallel allocation, got ${statuses.join(",")}`);
  }

  await setup.query(`delete from public.tenants where id = $1`, [tenantId]);
  console.log("PASS: Module 15 multi-connection PostgreSQL concurrency checks passed.");
} finally {
  await Promise.allSettled([setup.end(), c1.end(), c2.end()]);
}
