/**
 * M38 business-time arithmetic with fixed instants (no dependency on the clock).
 * A due time must keep the seconds of its start: whole-minute rounding at each closed interval made it up to 59 s late.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./harness";

type Db = Awaited<ReturnType<typeof createDb>>;
let db: Db;
const T = "1a1a1a1a-1111-4111-8111-111111111111";
const CAL = { always: "c0000000-0000-4000-8000-000000000001", office: "c0000000-0000-4000-8000-000000000002" };
const one = async <R>(sql: string) => (await db.query<R>(sql)).rows[0]!;
const add = async (cal: string | null, from: string, min: number) =>
  new Date((await one<{ t: string }>(`select private.hdk_cal_add('${T}', ${cal ? `'${cal}'` : "null"}, '${from}'::timestamptz, ${min}) t`)).t).toISOString();
const between = async (cal: string, a: string, b: string) =>
  (await one<{ m: number }>(`select private.hdk_cal_between('${T}', '${cal}', '${a}'::timestamptz, '${b}'::timestamptz) m`)).m;
const utc = (s: string) => new Date(s).toISOString();

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into public.tenants(id, slug, board, name) values ('${T}', 'sla-time', (enum_range(null::education_board))[1], 'SLA time');
    insert into public.hdk_calendars(id, tenant_id, name, timezone, work_days, start_min, end_min, created_by) values
      ('${CAL.always}', '${T}', 'Always', 'Asia/Kolkata', '{1,2,3,4,5,6,7}', 0, 1440, gen_random_uuid()),
      ('${CAL.office}', '${T}', 'Office', 'Asia/Kolkata', '{1,2,3,4,5,6}', 540, 1020, gen_random_uuid());
    insert into public.hdk_holidays(tenant_id, calendar_id, day, label) values ('${T}', '${CAL.office}', '2026-12-25', 'Synthetic holiday');`);
});

// 2026-12-24 is a Thursday, 12-25 the holiday, 12-26 a working Saturday, 12-27 a Sunday.
describe("private.hdk_cal_add", () => {
  it.each([
    ["crosses local midnight", CAL.always, "2026-12-24T20:00:45.25+05:30", 480, "2026-12-25T04:00:45.25+05:30"],
    ["starts just before closing", CAL.office, "2026-12-23T16:59:30+05:30", 1, "2026-12-24T09:00:30+05:30"],
    ["starts exactly at opening", CAL.office, "2026-12-23T09:00:00+05:30", 480, "2026-12-23T17:00:00+05:30"],
    ["starts exactly at closing", CAL.office, "2026-12-23T17:00:00+05:30", 1, "2026-12-24T09:01:00+05:30"],
    ["starts before opening", CAL.office, "2026-12-23T06:12:34+05:30", 30, "2026-12-23T09:30:00+05:30"],
    ["keeps a partial minute across a weekend", CAL.office, "2026-12-26T16:30:20.5+05:30", 60, "2026-12-28T09:30:20.5+05:30"],
    ["skips a holiday", CAL.office, "2026-12-24T16:00:10+05:30", 120, "2026-12-26T10:00:10+05:30"],
    ["spans several closed intervals", CAL.office, "2026-12-24T16:00:45+05:30", 60 + 480 + 480 + 15, "2026-12-29T09:15:45+05:30"],
  ])("%s", async (_name, cal, from, min, due) => {
    expect(await add(cal, from, min)).toBe(utc(due));
  });
  it("cannot be configured with a daylight-saving timezone", async () => {
    await expect(db.exec(`insert into public.hdk_calendars(tenant_id, name, timezone, created_by) values ('${T}', 'DST', 'Europe/London', gen_random_uuid())`)).rejects.toThrow(/timezone_check/);
  });
  it("without a calendar is plain elapsed time", async () => {
    expect(await add(null, "2026-12-24T23:59:59.9+05:30", 1)).toBe(utc("2026-12-25T00:00:59.9+05:30"));
  });
});

describe("private.hdk_cal_between (pause length, whole minutes)", () => {
  it("rounds down once for the whole span, not once per day", async () => {
    // 30.5 s before closing plus 30.5 s after opening is one whole business minute.
    expect(await between(CAL.office, "2026-12-23T16:59:29.5+05:30", "2026-12-24T09:00:30.5+05:30")).toBe(1);
  });
  it("counts nothing while closed", async () => {
    expect(await between(CAL.office, "2026-12-27T08:00:00+05:30", "2026-12-27T20:00:00+05:30")).toBe(0);
  });
  it("agrees with hdk_cal_add across weekend and holiday", async () => {
    const from = "2026-12-24T16:00:45+05:30";
    expect(await between(CAL.office, from, await add(CAL.office, from, 1035))).toBe(1035);
  });
});
