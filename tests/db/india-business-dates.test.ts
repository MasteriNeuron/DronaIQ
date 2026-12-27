import { beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./harness";

/**
 * Migration 20261231000550: the calendar day used by school rules is India's, whatever zone the database session is in.
 * India is UTC+5:30. A UTC+14 and a UTC-12 session between them disagree with India at every hour of the day, so a rule
 * that still reads the session's day fails in at least one of them, whenever the test runs.
 */
let db: Awaited<ReturnType<typeof createDb>>;
const ZONES = ["UTC", "Pacific/Kiritimati", "Etc/GMT+12"];
const one = async <T,>(sql: string): Promise<T> => ((await db.query(sql)).rows[0] as { v: T }).v;

beforeAll(async () => { db = await createDb(); }, 600_000);

describe("school business dates follow India time", () => {
  it("leaves no rule, default, access policy or view on the session's day", async () => {
    const left = (await db.query(`
      select 'function ' || p.oid::regprocedure::text as o from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public','private') and p.prosrc ~* '\\mcurrent_date\\M|[a-z_]*_at::date|p_now::date|\\(now\\(\\)\\)::date'
      union all select 'default ' || table_name || '.' || column_name from information_schema.columns
        where table_schema in ('public','private') and column_default ~* '\\mcurrent_date\\M'
      union all select 'policy ' || tablename || '.' || policyname from pg_policies where coalesce(qual,'') || coalesce(with_check,'') ~* '\\mcurrent_date\\M'
      union all select 'view ' || viewname from pg_views where schemaname = 'public' and definition ~* '\\mcurrent_date\\M'`)).rows;
    expect(left).toEqual([]);
  });

  it("gives the India date for a column default in every session zone", async () => {
    for (const zone of ZONES) {
      await db.exec(`set timezone = '${zone}'`);
      const expr = await one<string>(`select column_default as v from information_schema.columns where table_schema='public' and table_name='library_loans' and column_name='issued_on'`);
      expect(await one<string>(`select (${expr})::text as v`), zone).toBe(await one<string>(`select (now() at time zone 'Asia/Kolkata')::date::text as v`));
    }
    await db.exec("reset timezone");
  });

  it("puts an instant just after India's midnight on the new day, month and year", async () => {
    // 31 Dec 18:45 UTC is 1 Jan 00:15 in India; 18:15 UTC is still 31 Dec 23:45.
    const day = (ts: string) => one<string>(`select ((('${ts}'::timestamptz) at time zone 'Asia/Kolkata')::date)::text as v`);
    expect(await day("2026-12-31T18:45:00Z")).toBe("2027-01-01");
    expect(await day("2026-12-31T18:15:00Z")).toBe("2026-12-31");
  });

  it("keeps the views running with the caller's access", async () => {
    const rows = (await db.query(`select relname, reloptions from pg_class where relname in ('pulse_attendance_anomalies','pulse_expiring_documents','pulse_fee_aging')`)).rows as { reloptions: string[] }[];
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r.reloptions).toContain("security_invoker=true");
  });
});
