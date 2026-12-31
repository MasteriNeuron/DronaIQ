/**
 * Module 15 acceptance fix F3 — child tracking around midnight with the database session in UTC and in Asia/Kolkata.
 * REAL PostgreSQL (synthetic data, a disposable database). Without DATABASE_URL the suite is skipped (NOT RUN), never green-by-default.
 *   DATABASE_URL=postgres://postgres@/postgres?host=/tmp/pg&port=54329 npx vitest run tests/db/module15-tracking-timezone.pg.test.ts
 * The defect: getParentChildTracking compared transport_trips.trip_date (written with the DATABASE session's current_date) with a date
 * taken from the application clock in UTC. For 5.5 hours every day (00:00-05:30 IST) the two dates differ, and a trip that crosses
 * 00:00 UTC differs in a UTC session too, so the live trip disappeared or showed stale. Fixed by selecting the trip by started_at.
 * The fake clock only replaces Date (never timers), so the pg driver is unaffected.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDatabase, makeSchool, apply, allocate, type DisposableDb, type PgClientLike, type SchoolFixture } from "./module15-pg-harness.mjs";
import { ACTIVE_TRIP_MAX_AGE_HOURS, createTransportFleetService } from "@/lib/modules/transport-fleet/service";

type Row = Record<string, unknown>;
type Res = { data: unknown; error: { code?: string; message?: string } | null };

/** The slice of the Supabase client the tracking code uses, executed against real PostgreSQL. */
function pgClient(c: PgClientLike) {
  const run = async (sql: string, vals: unknown[]): Promise<Res> => {
    try { return { data: (await c.query(sql, vals)).rows, error: null }; }
    catch (e) { const x = e as { code?: string; message?: string }; return { data: null, error: { code: x.code, message: x.message } }; }
  };
  return {
    rpc: async (fn: string, args: Record<string, unknown>): Promise<Res> => {
      const keys = Object.keys(args);
      const r = await run(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(",")}) as r`, keys.map((k) => args[k]));
      return r.error ? r : { data: (r.data as Row[])[0]!.r, error: null };
    },
    from: (table: string) => {
      const where: string[] = []; const vals: unknown[] = []; let cols = "*"; let order = ""; let limit = "";
      const add = (op: string) => (k: string, v: unknown) => { vals.push(v); where.push(`${k} ${op} $${vals.length}`); return b; };
      const b = {
        select: (x: string) => { cols = x; return b; },
        eq: add("="), gt: add(">"), gte: add(">="),
        in: (k: string, vs: unknown[]) => { vals.push(vs); where.push(`${k} = any($${vals.length})`); return b; },
        order: (k: string, o?: { ascending?: boolean }) => { order = ` order by ${k} ${o?.ascending === false ? "desc" : "asc"}`; return b; },
        limit: (n: number) => { limit = ` limit ${n}`; return b; },
        then: (res: (v: Res) => unknown, rej: (e: unknown) => unknown) => run(`select ${cols} from public.${table}${where.length ? ` where ${where.join(" and ")}` : ""}${order}${limit}`, vals).then(res, rej),
      };
      return b;
    },
  };
}

const hasDb = Boolean(process.env.DATABASE_URL);
if (!hasDb) console.warn("NOT RUN: set DATABASE_URL to a PostgreSQL 16 role that may create databases (module15-tracking-timezone).");

describe.skipIf(!hasDb)("Module 15 child tracking is correct around midnight in UTC and Asia/Kolkata database sessions (real PostgreSQL)", () => {
  let db: DisposableDb;
  const clients: PgClientLike[] = [];

  beforeAll(async () => { db = await createDatabase(); }, 240_000);
  afterEach(() => { vi.useRealTimers(); });
  afterAll(async () => { for (const c of clients) await c.end().catch(() => {}); await db?.drop(); });

  // Instants straddling 00:00 UTC (05:30 IST) and 00:00 IST (18:30 UTC), plus mid-day controls.
  const INSTANTS = ["2026-12-19T18:29:59Z", "2026-12-19T18:30:01Z", "2026-12-19T23:59:59Z", "2026-12-20T00:00:01Z", "2026-12-20T05:29:59Z", "2026-12-20T05:30:01Z", "2026-12-20T09:00:00Z"];

  for (const tz of ["UTC", "Asia/Kolkata"]) {
    describe(`database session time zone ${tz}`, () => {
      let c: PgClientLike; let s: SchoolFixture; let svc: ReturnType<typeof createTransportFleetService>;
      const staff = () => ({ tenantId: s.tenant, userId: s.users.principal, role: "principal" });
      const track = () => svc.getParentChildTracking(staff(), s.students[0]!) as Promise<{ active_trip: { id: string } | null; latest_ping: { latitude: number } | null; student_status?: string }>;

      beforeAll(async () => {
        c = await db.connect(); clients.push(c);
        await c.query(`set timezone = '${tz}'`);
        s = await makeSchool(c, { seats: 5 });
        svc = createTransportFleetService(pgClient(c) as never);
        const a = await apply(c, s, s.users.parent, s.students[0]!);
        await allocate(c, s, s.users.admin, a.application.id);
      }, 120_000);

      /** A trip exactly as the database would have written it `minutesAgo` before `at` (trip_date = that instant's date in this session). */
      const seedTrip = async (at: string, minutesAgo: number, status = "in_progress") => {
        await c.query("update public.transport_trips set status='completed', completed_at = now() where tenant_id=$1 and status='in_progress'", [s.tenant]);
        const started = new Date(Date.parse(at) - minutesAgo * 60_000).toISOString();
        const row = (await c.query(
          `insert into public.transport_trips (tenant_id, route_id, vehicle_id, trip_date, direction, status, started_at, completed_at)
           values ($1,$2,$3, ($4::timestamptz at time zone current_setting('TimeZone'))::date, 'pickup', $5, $4::timestamptz, case when $5 = 'completed' then $4::timestamptz end) returning id`,
          [s.tenant, s.route, s.vehicle, started, status])).rows[0] as { id: string };
        return row.id;
      };
      const seedPing = (tripId: string, at: string, lat = 28.61) => c.query(
        `insert into public.transport_gps_events (tenant_id, trip_id, vehicle_id, latitude, longitude, recorded_at, expires_at)
         values ($1,$2,$3,$4,77.2,$5::timestamptz - interval '30 seconds', $5::timestamptz + interval '1 hour')`, [s.tenant, tripId, s.vehicle, lat, at]);

      it.each(INSTANTS)("finds the live trip and its ping at %s", async (at) => {
        const tripId = await seedTrip(at, 10);
        await seedPing(tripId, at);
        vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(at));
        const r = await track();
        expect(r.active_trip?.id).toBe(tripId);
        expect(r.latest_ping?.latitude).toBeCloseTo(28.61);
      });

      it("a trip that started before midnight and is still running after it is found (the trip_date is yesterday's)", async () => {
        const at = "2026-12-20T00:20:00Z";
        const tripId = await seedTrip(at, 50); // started 23:30 UTC on the 19th
        await seedPing(tripId, at);
        vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(at));
        expect((await track()).active_trip?.id).toBe(tripId);
      });

      it("a trip that was never closed and started more than the allowed hours ago is not shown", async () => {
        const at = "2026-12-20T09:00:00Z";
        const tripId = await seedTrip(at, (ACTIVE_TRIP_MAX_AGE_HOURS + 1) * 60);
        await seedPing(tripId, at);
        vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(at));
        const r = await track();
        expect(r.active_trip).toBeNull(); expect(r.latest_ping).toBeNull();
      });

      it("a completed trip is never shown", async () => {
        const at = "2026-12-20T09:00:00Z";
        const tripId = await seedTrip(at, 10, "completed");
        await seedPing(tripId, at);
        vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(at));
        expect((await track()).active_trip).toBeNull();
      });

      it.each(["2026-12-19T18:30:01Z", "2026-12-20T00:00:01Z"])("sharing stops once the child has alighted, also across midnight (%s)", async (at) => {
        const tripId = await seedTrip(at, 10);
        await seedPing(tripId, at);
        await c.query("select public.transport_boarding_record($1,$2,$3,$4,$5,'boarded')", [s.tenant, s.users.admin, tripId, s.students[0], s.stops[0]]);
        await c.query("select public.transport_boarding_record($1,$2,$3,$4,$5,'alighted')", [s.tenant, s.users.admin, tripId, s.students[0], s.stops[2]]);
        vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(at));
        const r = await track();
        expect(r.student_status).toBe("alighted"); expect(r.latest_ping).toBeNull(); expect(r.active_trip).toBeNull();
      });

      it("a trip started by the real transport_trip_start RPC right now is found whatever the session time zone", async () => {
        await c.query("update public.transport_trips set status='completed', completed_at = now() where tenant_id=$1 and status='in_progress'", [s.tenant]);
        const t = (await c.query("select public.transport_trip_start($1,$2,$3) r", [s.tenant, s.users.admin, JSON.stringify({ route_id: s.route, direction: "pickup" })])).rows[0]!.r as { id: string };
        expect((await track()).active_trip?.id).toBe(t.id);
      });
    });
  }
});
