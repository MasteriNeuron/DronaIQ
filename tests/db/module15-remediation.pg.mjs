/**
 * Module 15 remediation — real PostgreSQL adversarial suite (synthetic data only).
 * Run: DATABASE_URL=postgres://postgres@/postgres?host=/tmp/pg&port=54329 node tests/db/module15-remediation.pg.mjs
 * Exit 0 only if every check passes AND the disposable database was dropped.
 */
import { createDatabase, makeSchool, apply, allocate, createRunner, eq, ok, fails, strongKey, asUser } from "./module15-pg-harness.mjs";
import process from "node:process";

const db = await createDatabase();
const R = createRunner("module15-remediation");
let exit = 1;
try {
  const c = await db.connect();
  const q = (sql, p) => c.query(sql, p).then((r) => r.rows);

  console.log(`\n[setup] ${db.migrations} migrations replayed + remediation re-applied (idempotent)`);

  // ---------------- H4 idempotency ----------------
  await R.test("H4 same actor + same payload replays the original row", async () => {
    const s = await makeSchool(c);
    const key = strongKey();
    const a = await apply(c, s, s.users.parent, s.students[0], key);
    const b = await apply(c, s, s.users.parent, s.students[0], key);
    eq(a.replayed, false); eq(b.replayed, true); eq(a.application.id, b.application.id);
  });
  await R.test("H4 different student under a reused key is rejected, never discloses the other family's row", async () => {
    const s = await makeSchool(c);
    const key = strongKey();
    await apply(c, s, s.users.parent, s.students[0], key);
    const e = await fails(apply(c, s, s.users.parent, s.students[1], key), "P0409", "idempotency_key_reused");
    ok(!/[0-9a-f]{8}-[0-9a-f]{4}/.test(e.message), "error must not carry ids");
  });
  await R.test("H4 a different actor reusing another actor's key gets its OWN row (no cross-actor lookup)", async () => {
    const s = await makeSchool(c);
    const key = strongKey();
    const a = await apply(c, s, s.users.parent, s.students[0], key);
    const other = await s.user();
    const b = await apply(c, s, other, s.students[1], key);
    eq(b.replayed, false); ok(a.application.id !== b.application.id);
    ok(b.application.student_id === s.students[1]);
  });
  await R.test("H4 weak keys rejected (too short / bad charset)", async () => {
    const s = await makeSchool(c);
    await fails(apply(c, s, s.users.parent, s.students[0], "short"), "22023", "weak_idempotency_key");
    await fails(apply(c, s, s.users.parent, s.students[0], "has spaces in it 12345678"), "22023");
  });
  await R.test("H4 concurrent identical keys on separate connections create exactly one row", async () => {
    const s = await makeSchool(c);
    const key = strongKey();
    const conns = await Promise.all([db.connect(), db.connect(), db.connect(), db.connect()]);
    const res = await Promise.all(conns.map((x) => apply(x, s, s.users.parent, s.students[0], key)));
    await Promise.all(conns.map((x) => x.end()));
    eq(res.filter((r) => !r.replayed).length, 1, "exactly one creator");
    eq(new Set(res.map((r) => r.application.id)).size, 1);
    eq((await q("select count(*)::int n from public.transport_applications where tenant_id=$1", [s.tenant]))[0].n, 1);
  });
  await R.test("H4 duplicate live application for same student/session is blocked", async () => {
    const s = await makeSchool(c);
    await apply(c, s, s.users.parent, s.students[0], strongKey());
    await fails(apply(c, s, s.users.parent, s.students[0], strongKey()), "P0409", "duplicate_application");
  });

  // ---------------- M1/M2 seats ----------------
  await R.test("M2 vehicle-less route fails closed", async () => {
    const s = await makeSchool(c, { noVehicle: true });
    const a = await apply(c, s, s.users.parent, s.students[0], strongKey());
    await fails(allocate(c, s, s.users.admin, a.application.id), "P0409", "route_has_no_vehicle");
  });
  await R.test("M2 null/zero seat capacity fails closed", async () => {
    const s = await makeSchool(c, { seats: null });
    const a = await apply(c, s, s.users.parent, s.students[0], strongKey());
    await fails(allocate(c, s, s.users.admin, a.application.id), "P0409", "capacity_not_configured");
  });
  await R.test("M1 FIFO waitlist: positions stable on retry, earliest promoted first when a seat frees", async () => {
    const s = await makeSchool(c, { seats: 1, students: 4 });
    const apps = [];
    for (let i = 0; i < 4; i++) apps.push((await apply(c, s, s.users.parent, s.students[i], strongKey())).application.id);
    const r0 = await allocate(c, s, s.users.admin, apps[0]); eq(r0.status, "allocated");
    const r1 = await allocate(c, s, s.users.admin, apps[1]); eq(r1.waitlist_position, 1);
    const r2 = await allocate(c, s, s.users.admin, apps[2]); eq(r2.waitlist_position, 2);
    const r1b = await allocate(c, s, s.users.admin, apps[1]); eq(r1b.waitlist_position, 1, "retry keeps position");
    const r3 = await allocate(c, s, s.users.admin, apps[3]); eq(r3.waitlist_position, 3);
    // free the seat -> app[1] must be promoted automatically, not app[2]/[3]
    await q("update public.student_transport_assignments set status='ended', effective_to=current_date where tenant_id=$1 and student_id=$2", [s.tenant, s.students[0]]);
    const st = await q("select id, status, waitlist_position from public.transport_applications where tenant_id=$1 order by created_at", [s.tenant]);
    eq(st.map((x) => x.status), ["allocated", "allocated", "waitlisted", "waitlisted"], "earliest waiter promoted");
    eq(st.filter((x) => x.status === "waitlisted").map((x) => x.waitlist_position), [1, 2], "positions renumbered");
  });
  await R.test("M1 a later applicant cannot jump ahead of an earlier waiter", async () => {
    const s = await makeSchool(c, { seats: 1, students: 3 });
    const a = []; for (let i = 0; i < 3; i++) a.push((await apply(c, s, s.users.parent, s.students[i], strongKey())).application.id);
    await allocate(c, s, s.users.admin, a[0]); await allocate(c, s, s.users.admin, a[1]);
    // seat frees via DELETE of assignment, a[2] tries to allocate before trigger promotion would have it
    await q("delete from public.student_transport_assignments where tenant_id=$1 and student_id=$2", [s.tenant, s.students[0]]);
    const st = await q("select status from public.transport_applications where tenant_id=$1 order by created_at", [s.tenant]);
    eq(st.map((x) => x.status), ["allocated", "allocated", "submitted"]);
  });
  await R.test("M2 capacity counts all routes sharing the vehicle", async () => {
    const s = await makeSchool(c, { seats: 1, students: 2 });
    const [{ id: r2 }] = await q("insert into public.transport_routes (tenant_id, route_code, name, vehicle_id, driver_id, status) values ($1,'R2','Second',$2,$3,'active') returning id", [s.tenant, s.vehicle, s.driver]);
    const st2 = []; for (let i = 1; i <= 3; i++) st2.push((await q("insert into public.transport_stops (tenant_id, route_id, stop_order, name) values ($1,$2,$3,'x') returning id", [s.tenant, r2, i]))[0].id);
    const a = await apply(c, s, s.users.parent, s.students[0], strongKey());
    const b = await apply(c, s, s.users.parent, s.students[1], strongKey(), { route: r2, pickup: st2[0], drop: st2[2] });
    eq((await allocate(c, s, s.users.admin, a.application.id)).status, "allocated");
    eq((await allocate(c, s, s.users.admin, b.application.id)).status, "waitlisted");
  });
  await R.test("M2 expired vehicle compliance document blocks allocation", async () => {
    const s = await makeSchool(c);
    await q("insert into public.transport_documents (tenant_id, vehicle_id, doc_type, expires_on, vehicle_ref) values ($1,$2,'fitness', current_date - 1, 'X')", [s.tenant, s.vehicle]).catch(async () => {
      await q("insert into public.transport_documents (tenant_id, vehicle_id, doc_type, expires_on) values ($1,$2,'fitness', current_date - 1)", [s.tenant, s.vehicle]);
    });
    const a = await apply(c, s, s.users.parent, s.students[0], strongKey());
    await fails(allocate(c, s, s.users.admin, a.application.id), "P0409", "compliance_expired");
  });
  await R.test("M2 accessibility need requires a wheelchair-accessible vehicle", async () => {
    const s = await makeSchool(c);
    const a = await apply(c, s, s.users.parent, s.students[0], strongKey(), { access: true });
    await fails(allocate(c, s, s.users.admin, a.application.id), "P0409", "vehicle_not_accessible");
    await q("insert into public.transport_vehicle_specs (tenant_id, vehicle_id, wheelchair_accessible) values ($1,$2,true) on conflict (tenant_id, vehicle_id) do update set wheelchair_accessible=true", [s.tenant, s.vehicle]);
    eq((await allocate(c, s, s.users.admin, a.application.id)).status, "allocated");
  });
  await R.test("M1 concurrent allocation on a 1-seat vehicle: exactly one seat, no oversell (4 connections)", async () => {
    const s = await makeSchool(c, { seats: 1, students: 4 });
    const ids = []; for (let i = 0; i < 4; i++) ids.push((await apply(c, s, s.users.parent, s.students[i], strongKey())).application.id);
    const conns = await Promise.all(ids.map(() => db.connect()));
    const res = await Promise.all(ids.map((id, i) => allocate(conns[i], s, s.users.admin, id)));
    await Promise.all(conns.map((x) => x.end()));
    eq(res.filter((r) => r.status === "allocated").length, 1);
    eq((await q("select count(*)::int n from public.student_transport_assignments where tenant_id=$1 and status='active'", [s.tenant]))[0].n, 1);
    eq((await q("select array_agg(waitlist_position order by waitlist_position) p from public.transport_applications where tenant_id=$1 and status='waitlisted'", [s.tenant]))[0].p, [1, 2, 3]);
  });
  await R.test("M1 cancelling a waitlisted application renumbers the queue", async () => {
    const s = await makeSchool(c, { seats: 1, students: 3 });
    const a = []; for (let i = 0; i < 3; i++) a.push((await apply(c, s, s.users.parent, s.students[i], strongKey())).application.id);
    for (const id of a) await allocate(c, s, s.users.admin, id);
    await c.query("select public.transport_cancel_application($1,$2,$3,false,'changed mind')", [s.tenant, s.users.parent, a[1]]);
    eq((await q("select waitlist_position p from public.transport_applications where id=$1", [a[2]]))[0].p, 1);
  });

  // ---------------- H5 odometer ----------------
  await R.test("H5 spec upsert never resets or changes the odometer; direct writes are refused", async () => {
    const s = await makeSchool(c);
    await c.query("select public.transport_record_fuel_log($1,$2,$3,current_date,'diesel',40,400000,5000,'v',null,$4)", [s.tenant, s.users.admin, s.vehicle, strongKey()]);
    await c.query("select public.transport_upsert_vehicle_spec($1,$2,$3,'owned','diesel','Make',2020,null,null,false,true,null,null,'')", [s.tenant, s.users.admin, s.vehicle]);
    eq(Number((await q("select current_odometer_km o from public.transport_vehicle_specs where vehicle_id=$1", [s.vehicle]))[0].o), 5000);
    await fails(c.query("update public.transport_vehicle_specs set current_odometer_km = 0 where vehicle_id=$1", [s.vehicle]), "55000");
    await fails(c.query("update public.transport_vehicle_specs set current_odometer_km = 9000 where vehicle_id=$1", [s.vehicle]), "55000");
    await fails(c.query("select public.transport_record_fuel_log($1,$2,$3,current_date,'diesel',10,100000,100,'v',null,$4)", [s.tenant, s.users.admin, s.vehicle, strongKey()]), "P0422", "odometer_regression");
  });
  await R.test("H5 concurrent fuel logs keep a monotonic odometer (no lost update)", async () => {
    const s = await makeSchool(c);
    const conns = await Promise.all([db.connect(), db.connect(), db.connect()]);
    const vals = [1000, 1500, 1200];
    const res = await Promise.allSettled(vals.map((v, i) => conns[i].query("select public.transport_record_fuel_log($1,$2,$3,current_date,'diesel',10,100000,$4,'v',null,$5)", [s.tenant, s.users.admin, s.vehicle, v, strongKey()])));
    await Promise.all(conns.map((x) => x.end()));
    const odo = Number((await q("select current_odometer_km o from public.transport_vehicle_specs where vehicle_id=$1", [s.vehicle]))[0].o);
    ok(odo === Math.max(...vals.filter((_, i) => res[i].status === "fulfilled")), `odometer ${odo} must equal the highest accepted reading`);
    ok(res.filter((r) => r.status === "fulfilled").length >= 1);
  });
  await R.test("H4 fuel idempotency: replay ok, payload change conflicts, other actor isolated", async () => {
    const s = await makeSchool(c); const key = strongKey();
    const f = (actor, odo, k = key) => c.query("select public.transport_record_fuel_log($1,$2,$3,current_date,'diesel',10,100000,$4,'v',null,$5) r", [s.tenant, actor, s.vehicle, odo, k]).then((r) => r.rows[0].r);
    const a = await f(s.users.admin, 100); const b = await f(s.users.admin, 100); eq(b.replayed, true); eq(a.log.id, b.log.id);
    await fails(f(s.users.admin, 120), "P0409", "idempotency_key_reused");
    const o = await f(s.users.admin2, 130); eq(o.replayed, false);
  });
  await R.test("M4 tenant deletion succeeds even with append-only fuel logs and history (after audit rows are cleared)", async () => {
    const s = await makeSchool(c);
    await c.query("select public.transport_record_fuel_log($1,$2,$3,current_date,'diesel',10,100000,100,'v',null,$4)", [s.tenant, s.users.admin, s.vehicle, strongKey()]);
    await fails(c.query("delete from public.transport_fuel_logs where tenant_id=$1", [s.tenant]), "55000");
    await fails(c.query("update public.transport_fuel_logs set vendor_name='x' where tenant_id=$1", [s.tenant]), "55000");
    await c.query("alter table public.dpdp_audit_logs disable trigger dpdp_audit_logs_retention_delete");
    await c.query("delete from public.dpdp_audit_logs where tenant_id=$1", [s.tenant]);
    await c.query("alter table public.dpdp_audit_logs enable trigger dpdp_audit_logs_retention_delete");
    await c.query("delete from public.tenants where id=$1", [s.tenant]);
    eq((await q("select count(*)::int n from public.transport_fuel_logs where tenant_id=$1", [s.tenant]))[0].n, 0);
  });

  // ---------------- H2 / H3 GPS ----------------
  const ping = (cx, s, o = {}) => cx.query("select public.transport_ingest_gps_ping($1,$2,$3,$4,$5,$6,$7,'device',$8,$9) r",
    [s.tenant, o.vehicle ?? s.vehicle, 28.6, 77.2, 30, 90, o.at ?? new Date().toISOString(), o.ret ?? 24, o.max ?? 30]).then((r) => r.rows[0].r);
  const startTrip = async (s, status = "in_progress") => (await q("insert into public.transport_trips (tenant_id, route_id, vehicle_id, trip_date, direction, status, started_at) values ($1,$2,$3,current_date,'pickup',$4,now()) returning id", [s.tenant, s.route, s.vehicle, status]))[0].id;
  const enable = (s) => q("insert into public.transport_vehicle_specs (tenant_id, vehicle_id, gps_enabled) values ($1,$2,true) on conflict (tenant_id, vehicle_id) do update set gps_enabled=true", [s.tenant, s.vehicle]);

  await R.test("H2 ping rejected when the device is not enabled", async () => {
    const s = await makeSchool(c); await startTrip(s);
    await fails(ping(c, s), "P0403", "device_not_enabled");
  });
  await R.test("H2 ping rejected without an active trip (scheduled trip does not count)", async () => {
    const s = await makeSchool(c); await enable(s); await startTrip(s, "scheduled");
    await fails(ping(c, s), "P0409", "no_active_trip");
  });
  await R.test("H2 trip is derived from the vehicle: another tenant's/vehicle's trip cannot be written to", async () => {
    const a = await makeSchool(c), b = await makeSchool(c); await enable(a); await enable(b);
    const tripA = await startTrip(a); const tripB = await startTrip(b);
    const r = await ping(c, a);
    eq(r.trip_id, tripA); ok(r.trip_id !== tripB);
    await fails(ping(c, { ...a, vehicle: b.vehicle }), "P0403", "device_not_enabled"); // vehicle of B under tenant A
  });
  await R.test("H2 stale, future, duplicate and out-of-order timestamps are rejected", async () => {
    const s = await makeSchool(c); await enable(s); await startTrip(s);
    const now = Date.now();
    await fails(ping(c, s, { at: new Date(now - 10 * 60e3).toISOString() }), "P0422", "stale_or_future_timestamp");
    await fails(ping(c, s, { at: new Date(now + 10 * 60e3).toISOString() }), "P0422", "stale_or_future_timestamp");
    const t1 = new Date(now - 5e3).toISOString();
    eq((await ping(c, s, { at: t1 })).accepted, true);
    const dup = await ping(c, s, { at: t1 }); eq(dup.accepted, false); eq(dup.duplicate, true);
    await fails(ping(c, s, { at: new Date(now - 20e3).toISOString() }), "P0409", "out_of_order");
    eq((await q("select count(*)::int n from public.transport_gps_events where tenant_id=$1", [s.tenant]))[0].n, 1);
  });
  await R.test("H2 per-vehicle rate limit", async () => {
    const s = await makeSchool(c); await enable(s); await startTrip(s);
    const base = Date.now() - 30e3; // rate limit counts server arrival time, not the device's claimed timestamp
    for (let i = 0; i < 3; i++) await ping(c, s, { at: new Date(base + i * 1000).toISOString(), max: 3 });
    await fails(ping(c, s, { at: new Date(base + 5000).toISOString(), max: 3 }), "P0429", "rate_limited");
  });
  await R.test("H2 evidence tables cannot be written by service_role directly (RPC only)", async () => {
    const s = await makeSchool(c); await startTrip(s);
    await c.query("begin"); await c.query("set local role service_role");
    const e = await fails(c.query("insert into public.transport_gps_events (tenant_id, trip_id, vehicle_id, latitude, longitude, recorded_at, expires_at) values ($1,$2,$3,1,1,now(),now()+interval '1 hour')", [s.tenant, (await c.query("select 1")).rows[0] && s.vehicle, s.vehicle]).catch((x) => { throw x; }), "42501").finally(() => c.query("rollback"));
  });
  await R.test("H3 prune physically deletes expired rows only; staff RLS hides expired rows before pruning", async () => {
    const s = await makeSchool(c); await enable(s); const trip = await startTrip(s);
    await c.query("insert into public.transport_gps_events (tenant_id, trip_id, vehicle_id, latitude, longitude, recorded_at, expires_at) values ($1,$2,$3,1,1,now()-interval '3 hours', now()-interval '1 hour'), ($1,$2,$3,2,2,now()-interval '2 hours', now()-interval '30 minutes'), ($1,$2,$3,3,3,now()-interval '1 minute', now()+interval '23 hours')", [s.tenant, trip, s.vehicle]);
    const seen = await asUser(c, s.users.admin, (x) => x.query("select count(*)::int n from public.transport_gps_events where tenant_id=$1", [s.tenant]).then((r) => r.rows[0].n));
    eq(seen, 1, "admin sees unexpired only");
    const other = await makeSchool(c);
    eq(await asUser(c, other.users.admin, (x) => x.query("select count(*)::int n from public.transport_gps_events where tenant_id=$1", [s.tenant]).then((r) => r.rows[0].n)), 0, "other tenant sees nothing");
    eq(await asUser(c, s.users.parent, (x) => x.query("select count(*)::int n from public.transport_gps_events where tenant_id=$1", [s.tenant]).then((r) => r.rows[0].n)), 0, "guardian has no direct row access");
    const res = (await c.query("select public.transport_prune_gps_events(1,50) r")).rows[0].r;
    eq(res.deleted >= 2, true); eq(res.remaining_expired, 0);
    eq((await q("select count(*)::int n from public.transport_gps_events where tenant_id=$1", [s.tenant]))[0].n, 1, "unexpired row retained");
  });
  await R.test("H3 retention ceiling: expires_at beyond 7 days is rejected", async () => {
    const s = await makeSchool(c); const trip = await startTrip(s);
    await fails(c.query("insert into public.transport_gps_events (tenant_id, trip_id, vehicle_id, latitude, longitude, recorded_at, expires_at) values ($1,$2,$3,1,1,now(), now()+interval '30 days')", [s.tenant, trip, s.vehicle]), "23514");
  });
  await R.test("H3 prune and ingest are not executable by anon/authenticated", async () => {
    await c.query("begin"); await c.query("set local role authenticated");
    await fails(c.query("select public.transport_prune_gps_events()"), "42501").finally(() => c.query("rollback"));
    await c.query("begin"); await c.query("set local role authenticated");
    await fails(c.query("select public.transport_ingest_gps_ping(gen_random_uuid(),gen_random_uuid(),1,1,1,1,now())"), "42501").finally(() => c.query("rollback"));
  });

  // ---------------- H1 RLS: guardian branches removed ----------------
  await R.test("H1 guardian (parent role) has no direct RLS read of applications/incidents/clearance", async () => {
    const s = await makeSchool(c);
    await apply(c, s, s.users.parent, s.students[0], strongKey());
    for (const t of ["transport_applications", "transport_incidents", "transport_fee_clearance_snapshots", "transport_fee_clearance_history"]) {
      eq(await asUser(c, s.users.parent, (x) => x.query(`select count(*)::int n from public.${t}`).then((r) => r.rows[0].n)), 0, t);
    }
    eq(await asUser(c, s.users.admin, (x) => x.query("select count(*)::int n from public.transport_applications").then((r) => r.rows[0].n)), 1);
  });

  // ---------------- M3 clearance ----------------
  const propose = (actor, s, st, o = {}) => c.query("select public.transport_propose_clearance($1,$2,$3,$4,$5,$6,$7,$8,$9) r",
    [s.tenant, actor, s.students[0], s.session, st, o.out ?? 0, o.ev ?? null, o.reason ?? null, o.key ?? strongKey()]).then((r) => r.rows[0].r);
  const decide = (actor, s, id, ap = true) => c.query("select public.transport_decide_clearance($1,$2,$3,$4,'ok') r", [s.tenant, actor, id, ap]).then((r) => r.rows[0].r);
  const noDues = (s, sess = s.session) => c.query("select public.transport_check_no_dues($1,$2,$3) r", [s.tenant, s.students[0], sess]).then((r) => r.rows[0].r);
  await R.test("M3 assignment without evidence is pending_verification, not cleared", async () => {
    const s = await makeSchool(c); const a = await apply(c, s, s.users.parent, s.students[0], strongKey()); await allocate(c, s, s.users.admin, a.application.id);
    const r = await noDues(s); eq(r.clearance_status, "pending_verification"); eq(r.evidence_source, "missing_clearance_snapshot");
  });
  await R.test("M3 no session resolvable -> pending_verification (never a stale 'cleared')", async () => {
    const s = await makeSchool(c); await q("update public.academic_sessions set is_active=false, status='archived' where tenant_id=$1", [s.tenant]);
    const r = (await c.query("select public.transport_check_no_dues($1,$2,null) r", [s.tenant, s.students[0]])).rows[0].r;
    eq(r.clearance_status, "pending_verification"); eq(r.evidence_source, "session_unresolved");
  });
  await R.test("M3 no assignment in session -> not_applicable", async () => {
    const s = await makeSchool(c); eq((await noDues(s)).clearance_status, "not_applicable");
  });
  await R.test("M3 maker-checker: cleared needs evidence; author cannot approve; accountant can propose but not decide; history is append-only", async () => {
    const s = await makeSchool(c); const a = await apply(c, s, s.users.parent, s.students[0], strongKey()); await allocate(c, s, s.users.admin, a.application.id);
    await fails(propose(s.users.accountant, s, "cleared"), "22023", "evidence_required");
    await fails(propose(s.users.parent, s, "cleared", { ev: "INV-2026-0001" }), "P0403");
    const p = await propose(s.users.accountant, s, "cleared", { ev: "INV-2026-0001" });
    eq((await noDues(s)).clearance_status, "pending_verification", "unapproved proposal has no effect");
    await fails(decide(s.users.accountant, s, p.proposal_id), "P0403");
    await fails(decide(s.users.admin, s, p.proposal_id).then(() => decide(s.users.admin, s, p.proposal_id, false)), "P0409", "already_decided");
    const r = await noDues(s); eq(r.clearance_status, "cleared"); eq(r.source_invoice_ref, "INV-2026-0001"); ok(r.approved_at);
    eq((await q("select action from public.transport_fee_clearance_history where tenant_id=$1 order by created_at", [s.tenant])).map((x) => x.action), ["proposed", "approved"]);
    await fails(c.query("update public.transport_fee_clearance_history set reason='x' where tenant_id=$1", [s.tenant]), "55000");
  });
  await R.test("M3 waiver needs principal; pending_dues needs a positive amount; snapshot is session specific", async () => {
    const s = await makeSchool(c); const a = await apply(c, s, s.users.parent, s.students[0], strongKey()); await allocate(c, s, s.users.admin, a.application.id);
    const w = await propose(s.users.accountant, s, "waived", { reason: "Hardship waiver approved" });
    await fails(decide(s.users.admin, s, w.proposal_id), "P0403");
    await decide(s.users.principal, s, w.proposal_id); eq((await noDues(s)).clearance_status, "waived");
    await fails(propose(s.users.accountant, s, "pending_dues", { out: 0 }), "22023", "outstanding_required");
    const [{ id: s2 }] = await q("insert into public.academic_sessions (tenant_id, name, starts_on, ends_on, is_active, status) values ($1,'2027-28','2027-04-01','2028-03-31',false,'upcoming') returning id", [s.tenant]);
    const next = await noDues(s, s2);
    eq(next.clearance_status, "pending_verification", "the open-ended assignment reaches the next session, which has no inherited waiver");
    eq(next.evidence_source, "missing_clearance_snapshot");
  });

  // ---------------- M7 admin writes ----------------
  await R.test("M7 zone create is idempotent, conflicting reuse rejected, audited", async () => {
    const s = await makeSchool(c);
    const z = (n = "Zone A") => c.query("select public.transport_create_zone($1,$2,'ZA',$3,0,5,50000,'') r", [s.tenant, s.users.admin, n]).then((r) => r.rows[0].r);
    eq((await z()).replayed, false); eq((await z()).replayed, true);
    await fails(z("Different"), "P0409", "zone_code_exists");
    eq((await q("select count(*)::int n from public.dpdp_audit_logs where tenant_id=$1 and action='transport.zone.created'", [s.tenant]))[0].n, 1);
  });
  await R.test("M7 charge schedules: invalid dates, outside session, overlap and publish rules", async () => {
    const s = await makeSchool(c);
    const [{ id: zone }] = await q("insert into public.transport_zones (tenant_id, code, name, min_distance_km, max_distance_km, monthly_fee_paise) values ($1,'Z1','Zone One',0,5,50000) returning id", [s.tenant]);
    const cs = (from, to, amt = 60000) => c.query("select public.transport_create_charge_schedule($1,$2,$3,$4,'monthly',$5,$6,$7) r", [s.tenant, s.users.admin, s.session, zone, amt, from, to]).then((r) => r.rows[0].r);
    await fails(cs("2026-08-01", "2026-07-01"), "22023", "invalid_dates");
    await fails(cs("2025-01-01", null), "22023", "outside_session");
    const a = await cs("2026-04-01", "2026-09-30"); eq(a.replayed, false);
    eq((await cs("2026-04-01", "2026-09-30")).replayed, true);
    await fails(cs("2026-08-01", "2026-12-31"), "P0409", "schedule_overlap");
    const p = await c.query("select public.transport_publish_charge_schedule($1,$2,$3) r", [s.tenant, s.users.admin, a.schedule.id]); eq(p.rows[0].r.schedule.status, "published");
    eq((await c.query("select public.transport_publish_charge_schedule($1,$2,$3) r", [s.tenant, s.users.admin, a.schedule.id])).rows[0].r.replayed, true);
  });
  await R.test("M7 maintenance idempotent per actor", async () => {
    const s = await makeSchool(c); const key = strongKey();
    const m = (k = key, d = "Brake pads") => c.query("select public.transport_record_maintenance($1,$2,$3,'repair',$4,null,1000,null,current_date,null,null,null,'open',$5) r", [s.tenant, s.users.admin, s.vehicle, d, k]).then((r) => r.rows[0].r);
    eq((await m()).replayed, false); eq((await m()).replayed, true);
    await fails(m(key, "Other"), "P0409", "idempotency_key_reused");
  });

  // ---------------- incidents ----------------
  await R.test("L2 incident consistency: trip derives route/vehicle, mismatches and unassigned students rejected, acknowledge flow", async () => {
    const s = await makeSchool(c); const trip = await startTrip(s);
    const inc = (o) => c.query("select public.transport_report_incident($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r", [s.tenant, s.users.admin, o.type ?? "delay", o.sev ?? "low", "Bus delayed by traffic", strongKey(), o.route ?? null, o.trip ?? null, o.vehicle ?? null, o.student ?? null]).then((r) => r.rows[0].r);
    const ok1 = await inc({ trip }); eq(ok1.incident.route_id, s.route); eq(ok1.incident.vehicle_id, s.vehicle);
    const o = await makeSchool(c);
    await fails(inc({ trip, route: o.route }), "22023", "trip_mismatch");
    await fails(inc({ route: s.route, student: s.students[0] }), "22023", "student_route_mismatch");
    await fails(inc({ type: "missed_pickup" }), "22023", "missing_context");
    eq((await c.query("select public.transport_acknowledge_incident($1,$2,$3) r", [s.tenant, s.users.admin, ok1.incident.id])).rows[0].r.incident.status, "acknowledged");
  });

  await c.end();
} catch (e) {
  console.error("HARNESS ERROR:", e.stack ?? e);
} finally {
  const failed = R.summary();
  try { await db.drop(); console.log("cleanup: disposable database dropped"); exit = failed === 0 ? 0 : 1; }
  catch (e) { console.error("CLEANUP FAILED:", e.message); exit = 1; }
}
console.log(exit === 0 ? "PASS: module15-remediation (all checks passed, cleanup verified)" : "FAIL: module15-remediation");
process.exit(exit);
