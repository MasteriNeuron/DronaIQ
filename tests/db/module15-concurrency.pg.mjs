/**
 * Module 15 multi-connection PostgreSQL concurrency harness (replaces the audited version, which crashed at cleanup
 * and could exit non-zero with no PASS line). Every scenario uses several REAL connections.
 * It builds a disposable database, runs the scenarios, ALWAYS drops the database, and exits 0 only if every scenario
 * passed AND cleanup succeeded. Without DATABASE_URL it reports NOT RUN and exits 2 (never a false PASS).
 */
import process from "node:process";
import { createDatabase, makeSchool, apply, allocate, createRunner, eq, ok, strongKey } from "./module15-pg-harness.mjs";

const db = await createDatabase();
const R = createRunner("module15-concurrency");
let exit = 1;
const many = async (n) => Promise.all(Array.from({ length: n }, () => db.connect()));
const end = (cs) => Promise.all(cs.map((x) => x.end()));
try {
  const c = await db.connect();
  const q = (sql, p) => c.query(sql, p).then((r) => r.rows);

  await R.test("same idempotency key from 8 connections -> one application, identical ids", async () => {
    const s = await makeSchool(c); const key = strongKey(); const cs = await many(8);
    const res = await Promise.all(cs.map((x) => apply(x, s, s.users.parent, s.students[0], key)));
    await end(cs);
    eq(res.filter((r) => !r.replayed).length, 1); eq(new Set(res.map((r) => r.application.id)).size, 1);
  });

  await R.test("6 applicants, 2 seats, concurrent allocation -> exactly 2 seats, queue positions 1..4", async () => {
    const s = await makeSchool(c, { seats: 2, students: 6 });
    const ids = []; for (let i = 0; i < 6; i++) ids.push((await apply(c, s, s.users.parent, s.students[i], strongKey())).application.id);
    const cs = await many(6);
    const res = await Promise.all(ids.map((id, i) => allocate(cs[i], s, s.users.admin, id)));
    await end(cs);
    eq(res.filter((r) => r.status === "allocated").length, 2);
    eq((await q("select count(*)::int n from public.student_transport_assignments where tenant_id=$1 and status='active'", [s.tenant]))[0].n, 2);
    eq((await q("select array_agg(waitlist_position order by waitlist_position) p from public.transport_applications where tenant_id=$1 and status='waitlisted'", [s.tenant]))[0].p, [1, 2, 3, 4]);
  });

  await R.test("concurrent seat release + new allocation: no oversell and FIFO promotion holds", async () => {
    const s = await makeSchool(c, { seats: 1, students: 3 });
    const ids = []; for (let i = 0; i < 3; i++) ids.push((await apply(c, s, s.users.parent, s.students[i], strongKey())).application.id);
    for (const id of ids) await allocate(c, s, s.users.admin, id);
    const [c1, c2] = await many(2);
    await Promise.all([
      c1.query("update public.student_transport_assignments set status='ended', effective_to=current_date where tenant_id=$1 and student_id=$2", [s.tenant, s.students[0]]),
      allocate(c2, s, s.users.admin, ids[2]),
    ]);
    await end([c1, c2]);
    const active = await q("select student_id from public.student_transport_assignments where tenant_id=$1 and status='active'", [s.tenant]);
    eq(active.length, 1, "never more active riders than seats");
    ok(active[0].student_id === s.students[1], "the earliest waiter (not the later applicant) holds the seat");
  });

  await R.test("fuel logging from 6 connections on one vehicle: odometer equals the highest accepted reading, never decreases", async () => {
    const s = await makeSchool(c); const cs = await many(6); const vals = [900, 1400, 1100, 2000, 1700, 1500];
    const res = await Promise.allSettled(vals.map((v, i) => cs[i].query("select public.transport_record_fuel_log($1,$2,$3,current_date,'diesel',10,100000,$4,'v',null,$5)", [s.tenant, s.users.admin, s.vehicle, v, strongKey()])));
    await end(cs);
    const okVals = vals.filter((_, i) => res[i].status === "fulfilled");
    const odo = Number((await q("select current_odometer_km o from public.transport_vehicle_specs where vehicle_id=$1", [s.vehicle]))[0].o);
    eq(odo, Math.max(...okVals));
    const logs = await q("select odometer_km o from public.transport_fuel_logs where tenant_id=$1", [s.tenant]);
    ok(logs.length === okVals.length, "every accepted log persisted");
  });

  await R.test("GPS ingest from 4 connections for the same timestamp: one row, others duplicates", async () => {
    const s = await makeSchool(c);
    await q("insert into public.transport_vehicle_specs (tenant_id, vehicle_id, gps_enabled) values ($1,$2,true) on conflict (tenant_id, vehicle_id) do update set gps_enabled=true", [s.tenant, s.vehicle]);
    await q("insert into public.transport_trips (tenant_id, route_id, vehicle_id, trip_date, direction, status, started_at) values ($1,$2,$3,current_date,'pickup','in_progress',now())", [s.tenant, s.route, s.vehicle]);
    const at = new Date(Date.now() - 3000).toISOString(); const cs = await many(4);
    const res = await Promise.all(cs.map((x) => x.query("select public.transport_ingest_gps_ping($1,$2,28.6,77.2,30,90,$3) r", [s.tenant, s.vehicle, at]).then((r) => r.rows[0].r)));
    await end(cs);
    eq(res.filter((r) => r.accepted).length, 1); eq((await q("select count(*)::int n from public.transport_gps_events where tenant_id=$1", [s.tenant]))[0].n, 1);
  });

  await c.end();
} catch (e) {
  console.error("HARNESS ERROR:", e.stack ?? e);
} finally {
  const failed = R.summary();
  try { await db.drop(); console.log("cleanup: disposable database dropped"); exit = failed === 0 ? 0 : 1; }
  catch (e) { console.error("CLEANUP FAILED:", e.message); exit = 1; }
}
console.log(exit === 0 ? "PASS: module15-concurrency (all scenarios passed, cleanup verified)" : "FAIL: module15-concurrency");
process.exit(exit);
