/**
 * Shared synthetic fixture for the Module 15 guardian-access suites (no secrets, no real data).
 * One school, one parent linked to one child, the child assigned to a route with a running trip, a boarding event and a notice.
 */
import { apply, allocate, strongKey } from "./module15-pg-harness.mjs";

/** The six legacy tables whose guardian policies follow Module 4 (five from 015003, transport_notices from 015004), plus the Module 15 tables that must stay closed. */
export const LEGACY_TABLES = ["student_transport_assignments", "transport_trips", "transport_boarding_events", "transport_routes", "transport_stops", "transport_notices"];
export const M15_TABLES = ["transport_gps_events", "transport_applications", "transport_incidents", "transport_fee_clearance_snapshots", "transport_fee_clearance_history"];

export async function seedGuardianCase(c, s) {
  const student = s.students[0];
  const [{ id: guardianId }] = (await c.query("insert into public.guardians (tenant_id, user_id, full_name, phone) values ($1,$2,'Parent One','+919800000001') returning id", [s.tenant, s.users.parent])).rows;
  const [{ id: linkId }] = (await c.query("insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values ($1,$2,$3,'mother',true) returning id", [s.tenant, student, guardianId])).rows;
  const app = await apply(c, s, s.users.parent, student, strongKey("seed"));
  await allocate(c, s, s.users.admin, app.application.id);
  const trip = (await c.query("select public.transport_trip_start($1,$2,$3) r", [s.tenant, s.users.admin, JSON.stringify({ route_id: s.route, direction: "pickup" })])).rows[0].r;
  await c.query("select public.transport_boarding_record($1,$2,$3,$4,$5,'boarded')", [s.tenant, s.users.admin, trip.id, student, s.stops[0]]);
  await c.query("select public.transport_notice_upsert($1,$2,$3)", [s.tenant, s.users.admin, JSON.stringify({ route_id: s.route, title: "Synthetic delay", body: "Route is running late.", severity: "delay", expires_at: new Date(Date.now() + 3600e3).toISOString() })]);
  return { student, guardianId, linkId, tripId: trip.id };
}

/** Row counts the signed-in parent can read (authenticated role, RLS applies). Always rolled back. */
export async function parentRows(c, userId, tables) {
  await c.query("begin");
  try {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    const out = {};
    for (const t of tables) out[t] = (await c.query(`select count(*)::int n from public.${t}`)).rows[0].n;
    return out;
  } finally { await c.query("rollback"); }
}

/** The parent application path (service role RPC keyed on the actor): children, boarding events and notices it returns. */
export async function parentSummary(c, s) {
  const r = (await c.query("select public.transport_parent_summary($1,$2) r", [s.tenant, s.users.parent])).rows[0].r;
  return { children: r.children.length, assignment: r.children.filter((x) => x.assignment).length, events: r.boarding_events.length, notices: r.notices.length };
}
