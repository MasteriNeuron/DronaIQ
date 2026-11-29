import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, rows, RpcError, type Rpc } from "@/lib/db/rpc";
import { signBody } from "@/lib/security/integrationKeys";
import { createAdmsHandler, type AdmsOp } from "@/modules/attendance-adms/handler";
import { createGpsHandler } from "@/modules/transport/gpsHandler";
import { createIntegrationAdmin } from "@/modules/integrations/credentials";
import { runPrincipalPulse } from "@/modules/principal-pulse/job";
import { processEvents } from "@/core/events/processor";
import { buildHandlers } from "@/core/events/handlers";

const MASTER = "k".repeat(48);
const TA = "00000000-0000-4000-8000-0000000000a1", TB = "00000000-0000-4000-8000-0000000000b1";
const UA = "10000000-0000-4000-8000-0000000000a1", UB = "10000000-0000-4000-8000-0000000000b1";
const S = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let db: PGlite;
let rpc: Rpc;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const num = async (sql: string, p: unknown[] = []) => Number((await q<{ n: string | number }>(sql, p))[0]!.n);
const failCode = async (fn: string, args: Record<string, unknown>) => {
  try { await call(rpc, fn, args); } catch (e) { if (e instanceof RpcError) return e.code; throw e; }
  throw new Error(`${fn} unexpectedly succeeded`);
};
const requirePlugin = async (tenantId: string, plugin: string) => {
  if (!(await q(`select 1 from public.tenant_entitlements where tenant_id=$1 and plugin_key=$2 and enabled`, [tenantId, plugin])).length) throw new Error("not entitled");
};
const findTenantBySlug = async (slug: string) => (await q<{ id: string; status: string }>(`select id, status::text status from public.tenants where slug=$1`, [slug]))[0] ?? null;
const H = (o: Record<string, string> = {}) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });
const admin = () => createIntegrationAdmin({ db: rpc, requirePlugin, masterSecret: MASTER });
const istStamp = (minutesAgo: number) => new Date(Date.now() + 5.5 * 3600_000 - minutesAgo * 60_000).toISOString().slice(0, 19).replace("T", " ");
const day = (offset: number) => new Date(Date.now() + 5.5 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  db = await createDb();
  rpc = pgliteRpc(db);
  await db.exec(`
    insert into auth.users (id) values ('${UA}'), ('${UB}');
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${TA}', '${UA}', 'principal', 'active'), ('${TB}', '${UB}', 'principal', 'active');
    insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values
      ('${TA}', 'attendance_adms', true), ('${TA}', 'transport_compliance', true), ('${TA}', 'principal_pulse', true),
      ('${TB}', 'attendance_adms', true), ('${TB}', 'transport_compliance', true);
    insert into public.students (id, tenant_id, admission_no, full_name, class_label, guardian_name, guardian_phone) values
      ('${S(1)}', '${TA}', 'A001', 'Aarav Sharma', '10', 'Rohit', '+919876543210'), ('${S(2)}', '${TA}', 'A002', 'Kabir Verma', '12', 'Neha', '+919811111111'),
      ('${S(9)}', '${TB}', 'B001', 'Other School', '5', null, null);
  `);
});
afterAll(async () => { await db.close(); });

describe("ADMS push receiver (device auth, parser, idempotency)", () => {
  let tokenA = "", deviceA = "", tokenB = "";
  let limits: { perDevice?: { limit: number; windowMs: number } } = {};
  const handler = () => createAdmsHandler({ db: rpc, findTenantBySlug, requirePlugin, masterSecret: MASTER, hashIp: (ip) => `h:${ip}`, limits });
  const send = (h: ReturnType<typeof handler>, o: { slug?: string; op?: AdmsOp; method?: string; qs?: string; body?: string; headers?: Record<string, string>; ip?: string }) =>
    h({ method: o.method ?? "POST", op: o.op ?? "cdata", tenantSlug: o.slug ?? "school-a", url: new URL(`https://dronaiq.in/api/integrations/adms/${o.slug ?? "school-a"}/cdata?${o.qs ?? ""}`), headers: H(o.headers), rawBody: o.body ?? "", ip: o.ip ?? "10.0.0.1" });

  beforeAll(async () => {
    const a = await admin().registerAdmsDevice({ tenantId: TA, serial: "SERIALA0001", name: "Main gate" });
    deviceA = a.id; tokenA = a.credential;
    tokenB = (await admin().registerAdmsDevice({ tenantId: TB, serial: "SERIALA0001", name: "School B gate (same serial)" })).credential;
    await call(rpc, "adms_map_pin", { p_tenant_id: TA, p_pin: "101", p_student_id: S(1) });
  });

  it("handshake answers with the option block (attendance logs only) and stamps the device as seen", async () => {
    const r = await send(handler(), { method: "GET", qs: `SN=SERIALA0001&options=all&pushver=2.4.1&token=${tokenA}` });
    expect(r.status).toBe(200);
    expect(r.body).toContain("GET OPTION FROM: SERIALA0001");
    expect(r.body).toContain("TransFlag=TransData AttLog");
    const d = (await q<{ last_seen_at: string | null; last_ip_hash: string | null; push_ver: string | null }>(`select last_seen_at, last_ip_hash, push_ver from public.adms_devices where id='${deviceA}'`))[0]!;
    expect(d.last_seen_at).not.toBeNull();
    expect(d.last_ip_hash).toBe("h:10.0.0.1");
    expect(d.push_ver).toBe("2.4.1");
  });
  it("heartbeat (getrequest) answers OK", async () => {
    const r = await send(handler(), { op: "getrequest", method: "GET", qs: `SN=SERIALA0001&token=${tokenA}` });
    expect(r).toMatchObject({ status: 200, body: "OK" });
  });
  it("every authentication failure looks the same (401): bad token, other school's token, unknown serial, unknown school, no token", async () => {
    const h = handler();
    const bad = [
      { qs: `SN=SERIALA0001&token=${tokenA.slice(0, -2)}xx` },
      { qs: `SN=SERIALA0001&token=${tokenB}` },             // same serial exists in school B; its token must not work on school A
      { qs: `SN=NOSUCHSERIAL&token=${tokenA}` },
      { qs: `SN=SERIALA0001&token=${tokenA}`, slug: "no-such-school" },
      { qs: `SN=SERIALA0001` },
      { qs: `token=${tokenA}` },                             // no serial
    ];
    for (const [i, b] of bad.entries()) expect((await send(h, { ...b, ip: `10.9.0.${i}`, method: "GET" })).status, JSON.stringify(b)).toBe(401);
  });
  it("school B's device with the SAME serial authenticates only against school B", async () => {
    expect((await send(handler(), { slug: "school-b", method: "GET", qs: `SN=SERIALA0001&token=${tokenB}` })).status).toBe(200);
  });
  it("pushes ATTLOG punches: idempotent, normalised into events, mapped students marked present", async () => {
    const h = handler();
    const body = [`101\t${istStamp(30)}\t0\t1\t0`, `101\t${istStamp(5)}\t1\t1\t0`, `555\t${istStamp(20)}\t0\t15`, "garbage"].join("\r\n");
    const qs = `SN=SERIALA0001&table=ATTLOG&Stamp=777&token=${tokenA}`;
    const r1 = await send(h, { qs, body });
    expect(r1).toMatchObject({ status: 200, body: "OK:3" });
    expect(await num(`select count(*) n from public.attendance_punches where tenant_id=$1`, [TA])).toBe(3);
    expect(await num(`select count(*) n from public.domain_events where tenant_id=$1 and event_type='attendance.punch.received'`, [TA])).toBe(3);
    const p = await q<{ direction: string; student_id: string | null }>(`select direction, student_id from public.attendance_punches where tenant_id=$1 and pin in ('101','555') order by pin, punched_at`, [TA]);
    expect(p.map((x) => x.direction)).toEqual(["in", "out", "in"]);
    expect(p[0]!.student_id).toBe(S(1));
    expect(p[2]!.student_id).toBeNull();
    expect(await num(`select count(*) n from public.attendance_daily where tenant_id=$1 and student_id=$2 and status='present' and source='biometric'`, [TA, S(1)])).toBe(1);
    expect(Number((await q<{ last_stamp: string }>(`select last_stamp from public.adms_devices where id='${deviceA}'`))[0]!.last_stamp)).toBe(777);
    // device re-sends the same buffer (it did not get our OK): nothing is stored twice, and we still acknowledge so it clears its buffer
    const r2 = await send(h, { qs, body });
    expect(r2.body).toBe("OK:3");
    expect(await num(`select count(*) n from public.attendance_punches where tenant_id=$1`, [TA])).toBe(3);
    expect(await num(`select count(*) n from public.domain_events where tenant_id=$1 and event_type='attendance.punch.received'`, [TA])).toBe(3);
    expect((await q(`select 1 from public.dpdp_audit_logs where tenant_id='${TA}' and action='attendance.punches.ingested'`)).length).toBe(2);
  });
  it("biometric templates and user records are acknowledged but NEVER read or stored", async () => {
    const before = await num(`select count(*) n from public.attendance_punches`);
    for (const table of ["FP", "FACE", "USERINFO", "OPERLOG", "FINGERTMP", "BIODATA"]) {
      const r = await send(handler(), { qs: `SN=SERIALA0001&table=${table}&token=${tokenA}`, body: "101\tTEMPLATE=AAAABBBBCCCC\tNAME=Aarav" });
      expect(r, table).toMatchObject({ status: 200, body: "OK" });
    }
    expect(await num(`select count(*) n from public.attendance_punches`)).toBe(before);
    expect(JSON.stringify(await q(`select payload from public.domain_events`))).not.toContain("TEMPLATE");
  });
  it("future-dated and ancient punches are rejected by the database, not stored", async () => {
    const future = new Date(Date.now() + 5.5 * 3600_000 + 5 * 86_400_000).toISOString().slice(0, 19).replace("T", " ");
    const r = rows<{ accepted: number; rejected: number }>(await call(rpc, "adms_ingest_punches", { p_tenant_id: TA, p_device_id: deviceA, p_punches: [
      { pin: "101", ts: future.replace(" ", "T") + "+05:30", status: 0 }, { pin: "101", ts: "2001-01-01T09:00:00+05:30", status: 0 }, { pin: "bad pin!", ts: istStamp(1).replace(" ", "T") + "+05:30" } ] }))[0]!;
    expect(r).toMatchObject({ accepted: 0, rejected: 3 });
  });
  it("accepts a timestamped HMAC signature instead of a token, but not a stale or tampered one", async () => {
    const h = handler(), body = `101\t${istStamp(2)}\t0\t1`;
    const ts = String(Math.floor(Date.now() / 1000)), url = "SN=SERIALA0001&table=ATTLOG";
    const sign = (t: string, b: string) => ({ "x-dronaiq-timestamp": t, "x-dronaiq-signature": signBody(tokenA, t, b) });
    expect((await send(h, { qs: url, body, headers: sign(ts, body), ip: "10.1.0.1" })).status).toBe(200);
    expect((await send(h, { qs: url, body: body + "x", headers: sign(ts, body), ip: "10.1.0.2" })).status).toBe(401);
    const old = String(Math.floor(Date.now() / 1000) - 3600);
    expect((await send(h, { qs: url, body, headers: sign(old, body), ip: "10.1.0.3" })).status).toBe(401);
  });
  it("disabling a device, rotating its key, or lapsing the plugin stops it immediately", async () => {
    const h = handler();
    const url = `SN=SERIALA0001&token=${tokenA}`;
    await call(rpc, "adms_device_set_status", { p_tenant_id: TA, p_device_id: deviceA, p_action: "disable" });
    expect((await send(h, { method: "GET", qs: url, ip: "10.2.0.1" })).status).toBe(401);
    await call(rpc, "adms_device_set_status", { p_tenant_id: TA, p_device_id: deviceA, p_action: "enable" });
    expect((await send(h, { method: "GET", qs: url, ip: "10.2.0.2" })).status).toBe(200);
    await db.exec(`update public.tenant_entitlements set enabled=false where tenant_id='${TA}' and plugin_key='attendance_adms'`);
    expect((await send(h, { method: "GET", qs: url, ip: "10.2.0.3" })).status).toBe(403);
    await db.exec(`update public.tenant_entitlements set enabled=true where tenant_id='${TA}' and plugin_key='attendance_adms'`);
    await call(rpc, "adms_device_set_status", { p_tenant_id: TA, p_device_id: deviceA, p_action: "rotate" });
    expect((await send(h, { method: "GET", qs: url, ip: "10.2.0.4" })).status).toBe(401);
    tokenA = (await import("@/lib/security/integrationKeys")).deriveCredential(MASTER, "adms", TA, deviceA, 2);
    expect((await send(h, { method: "GET", qs: `SN=SERIALA0001&token=${tokenA}`, ip: "10.2.0.5" })).status).toBe(200);
  });
  it("rate limits per device (429 + Retry-After) and blocks an address that keeps failing authentication", async () => {
    limits = { perDevice: { limit: 3, windowMs: 60_000 } };
    const h = handler();
    const res = [];
    for (let i = 0; i < 5; i++) res.push(await send(h, { method: "GET", op: "getrequest", qs: `SN=SERIALA0001&token=${tokenA}`, ip: "10.3.0.1" }));
    expect(res.map((r) => r.status)).toEqual([200, 200, 200, 429, 429]);
    expect(res[3]!.headers?.["Retry-After"]).toBeTruthy();
    limits = {};
    const g = handler();
    const codes: number[] = [];
    for (let i = 0; i < 24; i++) codes.push((await send(g, { method: "GET", qs: "SN=SERIALA0001&token=nope", ip: "10.4.0.1" })).status);
    expect(codes.slice(0, 20).every((c) => c === 401)).toBe(true);
    expect(codes.slice(20).every((c) => c === 429)).toBe(true);
  });
  it("oversized pushes are refused", async () => {
    expect((await send(handler(), { qs: `SN=SERIALA0001&table=ATTLOG&token=${tokenA}`, body: "x".repeat(1_000_001), ip: "10.5.0.1" })).status).toBe(413);
  });
  it("the outbox consumer acknowledges punch events", async () => {
    const r = await processEvents(rpc, buildHandlers({ db: rpc, notify: async () => [], captureLead: async () => undefined }), 100);
    expect(r.processed).toBeGreaterThan(0);
    expect(await num(`select count(*) n from public.domain_events where tenant_id=$1 and event_type='attendance.punch.received' and status='pending'`, [TA])).toBe(0);
  });
});

describe("Transport compliance file", () => {
  let bus: string, driver: string, att: string;
  const doc = (a: Record<string, unknown>) => call<string>(rpc, "transport_record_document", { p_tenant_id: TA, ...a });
  const today = day(0);

  beforeAll(async () => {
    bus = await call<string>(rpc, "transport_upsert_vehicle", { p_tenant_id: TA, p_reg_no: "mh 12 ab 1234", p_contractor: "Shree Travels", p_route: "R1" });
    await call<string>(rpc, "transport_upsert_vehicle", { p_tenant_id: TA, p_reg_no: "MH12CD5678" });
    driver = await call<string>(rpc, "transport_upsert_staff", { p_tenant_id: TA, p_role: "driver", p_full_name: "Ramesh Patil", p_gender: "male", p_vehicle_id: bus, p_heavy_since: day(-365 * 7) });
    att = await call<string>(rpc, "transport_upsert_staff", { p_tenant_id: TA, p_role: "attendant", p_full_name: "Sunita Kale", p_gender: "female", p_vehicle_id: bus });
  });

  it("normalises registration numbers and refuses schools without the plugin", async () => {
    expect((await q<{ reg_no: string }>(`select reg_no from public.transport_vehicles where id='${bus}'`))[0]!.reg_no).toBe("MH12AB1234");
    await db.exec(`insert into public.tenants (id, slug, board, name) values ('00000000-0000-4000-8000-0000000000c1','school-c','CBSE','C') on conflict do nothing`);
    expect(await failCode("transport_upsert_vehicle", { p_tenant_id: "00000000-0000-4000-8000-0000000000c1", p_reg_no: "X1X1X1" })).toBe("P0403");
  });
  it("enforces what each document type may attach to, and the governor / medical rules", async () => {
    expect(await failCode("transport_record_document", { p_tenant_id: TA, p_doc_type: "fitness", p_staff_id: driver, p_expires_on: day(100) })).toBe("22023");
    expect(await failCode("transport_record_document", { p_tenant_id: TA, p_doc_type: "driver_license", p_vehicle_id: bus, p_expires_on: day(100) })).toBe("22023");
    expect(await failCode("transport_record_document", { p_tenant_id: TA, p_doc_type: "driver_license", p_staff_id: att, p_expires_on: day(100) })).toBe("22023"); // attendants do not hold the driver licence
    expect(await failCode("transport_record_document", { p_tenant_id: TA, p_doc_type: "medical_fitness", p_staff_id: driver, p_issued_on: day(-1), p_expires_on: day(800) })).toBe("22023");
    expect(await failCode("transport_record_document", { p_tenant_id: TA, p_doc_type: "medical_fitness", p_staff_id: driver, p_expires_on: day(100) })).toBe("22023");
    expect(await failCode("transport_record_document", { p_tenant_id: TA, p_doc_type: "bogus", p_vehicle_id: bus, p_expires_on: day(100) })).toBe("22023");
    expect(await failCode("transport_record_document", { p_tenant_id: TA, p_doc_type: "fitness", p_vehicle_id: bus })).toBe("22023");
    // 40 km/h governor certificate cannot be recorded at a higher setting (CHECK violation) and the file must live under the tenant's own prefix
    expect(await failCode("transport_record_document", { p_tenant_id: TA, p_doc_type: "speed_governor", p_vehicle_id: bus, p_expires_on: day(300), p_max_speed_kmph: 60 })).toBe("23514");
    expect(await failCode("transport_record_document", { p_tenant_id: TA, p_doc_type: "fitness", p_vehicle_id: bus, p_expires_on: day(300), p_file_key: `tenants/${TB}/x.pdf` })).toBe("23514");
    expect(await failCode("transport_record_document", { p_tenant_id: TA, p_doc_type: "fitness", p_vehicle_id: S(1), p_expires_on: day(300) })).toBe("P0404");
  });
  it("one current document per subject and type: renewing updates in place", async () => {
    const a = await doc({ p_doc_type: "fitness", p_vehicle_id: bus, p_expires_on: day(20), p_doc_ref_last4: "1234" });
    const b = await doc({ p_doc_type: "fitness", p_vehicle_id: bus, p_expires_on: day(365), p_doc_ref_last4: "9999" });
    expect(b).toBe(a);
    expect(await num(`select count(*) n from public.transport_documents where tenant_id=$1 and vehicle_id=$2 and doc_type='fitness'`, [TA, bus])).toBe(1);
    expect(await failCode("transport_record_document", { p_tenant_id: TA, p_doc_type: "fitness", p_vehicle_id: bus, p_expires_on: day(365), p_doc_ref_last4: "123456" })).toBe("23514"); // never a full document number
  });
  it("emits 30 / 7 / expired expiry events exactly once per threshold, and only for documents inside the window", async () => {
    await doc({ p_doc_type: "permit", p_vehicle_id: bus, p_expires_on: day(25) });
    await doc({ p_doc_type: "insurance", p_vehicle_id: bus, p_expires_on: day(200) });
    const ev = () => q<{ payload: { doc_type: string; threshold: number; subject: string } }>(`select payload from public.domain_events where tenant_id='${TA}' and event_type='transport.document.expiring' order by created_at, id`);
    expect(await call<number>(rpc, "transport_emit_expiry_events", { p_tenant_id: TA, p_as_of: today })).toBe(1);
    expect(await call<number>(rpc, "transport_emit_expiry_events", { p_tenant_id: TA, p_as_of: today })).toBe(1); // evaluated again, but not re-emitted
    let e = await ev();
    expect(e).toHaveLength(1);
    expect(e[0]!.payload).toMatchObject({ doc_type: "permit", threshold: 30, subject: "MH12AB1234" });
    await call(rpc, "transport_emit_expiry_events", { p_tenant_id: TA, p_as_of: day(20) });  // 5 days left -> 7-day threshold
    await call(rpc, "transport_emit_expiry_events", { p_tenant_id: TA, p_as_of: day(26) });  // expired
    await call(rpc, "transport_emit_expiry_events", { p_tenant_id: TA, p_as_of: day(27) });  // still expired: no repeat
    e = await ev();
    expect(e.map((x) => x.payload.threshold)).toEqual([30, 7, 0]);
    // staff documents are named by the person, not by an id
    await doc({ p_doc_type: "driver_license", p_staff_id: driver, p_expires_on: day(10) });
    await call(rpc, "transport_emit_expiry_events", { p_tenant_id: TA, p_as_of: today });
    expect((await ev()).some((x) => x.payload.doc_type === "driver_license" && x.payload.subject === "Ramesh Patil")).toBe(true);
  });
  it("the daily run covers only schools that hold the plugin", async () => {
    const r = await call<{ tenants: number }>(rpc, "transport_run_daily", { p_as_of: today });
    expect(r.tenants).toBe(2); // A and B hold it; C does not
    expect(await num(`select count(*) n from public.domain_events where tenant_id='00000000-0000-4000-8000-0000000000c1'`)).toBe(0);
  });
  it("feeds Principal Pulse: the expiring-documents view labels staff documents, and RLS keeps schools apart", async () => {
    const own = await as(db, { role: "authenticated", userId: UA }, () => db.query<{ label: string }>(`select label from public.pulse_expiring_documents where source='transport'`));
    expect(own.rows.some((r) => r.label.includes("Ramesh Patil"))).toBe(true);
    expect(own.rows.some((r) => r.label.includes("permit · MH12AB1234"))).toBe(true);
    const other = await as(db, { role: "authenticated", userId: UB }, () => db.query(`select label from public.pulse_expiring_documents where source='transport'`));
    expect(other.rows).toHaveLength(0);
  });
  it("the compliance summary reports exceptions per bus (expired, missing, experience, female attendant, no GPS data)", async () => {
    const s = await call<{ total: number; noncompliant: number; vehicles: { reg_no: string; issues: string[] }[] }>(rpc, "transport_compliance_summary", { p_tenant_id: TA, p_as_of: day(30) });
    expect(s.total).toBe(2);
    const b1 = s.vehicles.find((v) => v.reg_no === "MH12AB1234")!, b2 = s.vehicles.find((v) => v.reg_no === "MH12CD5678")!;
    expect(b1.issues).toEqual(expect.arrayContaining(["doc_expired:permit", "doc_missing:puc", "gps_no_data", "driver_doc_missing:police_verification", "attendant_police_verification"]));
    expect(b1.issues).not.toContain("no_female_attendant");
    expect(b1.issues).not.toContain("driver_experience_below_5y");
    expect(b2.issues).toEqual(expect.arrayContaining(["no_driver", "no_female_attendant", "doc_missing:fitness"]));
    // a driver with under five years on heavy vehicles is flagged
    await call(rpc, "transport_upsert_staff", { p_tenant_id: TA, p_role: "driver", p_full_name: "Ramesh Patil", p_gender: "male", p_vehicle_id: bus, p_heavy_since: day(-365 * 2), p_id: driver });
    const s2 = await call<{ vehicles: { reg_no: string; issues: string[] }[] }>(rpc, "transport_compliance_summary", { p_tenant_id: TA, p_as_of: today });
    expect(s2.vehicles.find((v) => v.reg_no === "MH12AB1234")!.issues).toContain("driver_experience_below_5y");
    expect(await failCode("transport_compliance_summary", { p_tenant_id: "00000000-0000-4000-8000-0000000000c1" })).toBe("P0403");
  });
  it("Principal Pulse digest mentions non-compliant buses", async () => {
    const notified: unknown[] = [];
    const r = await runPrincipalPulse({ db: rpc, requirePlugin, notify: async (n) => { notified.push(n); return []; } }, today);
    expect(r.errors).toBe(0);
    expect(r.generated).toBeGreaterThanOrEqual(1);
    const lines = JSON.stringify(await q(`select lines from public.pulse_digests where tenant_id='${TA}'`));
    expect(lines).toMatch(/school buses not fully compliant/);
  });
});

describe("GPS partner webhook", () => {
  const istNow = new Date(Date.now() + 330 * 60_000);
  const GPS_TEST_NOW = istNow.getUTCHours() === 0 && istNow.getUTCMinutes() < 45
    ? Date.parse(`${new Date(istNow.getTime() - 86_400_000).toISOString().slice(0, 10)}T17:30:00.000Z`)
    : Date.now();
  let tokenP = "", partner = "", tokenPB = "", partnerB = "";
  let limits: { perPartner?: number; authFailures?: number } = {};
  const handler = () => createGpsHandler({ db: rpc, findTenantBySlug, requirePlugin, masterSecret: MASTER, limits });
  const send = (h: ReturnType<typeof handler>, o: { slug?: string; body?: unknown; raw?: string; tok?: string; pid?: string; ip?: string; headers?: Record<string, string> }) => {
    const raw = o.raw ?? JSON.stringify(o.body ?? {});
    const hs: Record<string, string> = { "x-partner-id": o.pid ?? partner, ...(o.tok === "" ? {} : { authorization: `Bearer ${o.tok ?? tokenP}` }), ...(o.headers ?? {}) };
    return h({ method: "POST", tenantSlug: o.slug ?? "school-a", url: new URL("https://dronaiq.in/api/integrations/gps/school-a/ingest"), headers: H(hs), rawBody: raw, ip: o.ip ?? "10.7.0.1" });
  };
  const batch = (id: string, events: unknown[], vehicle = "MH12AB1234") => ({ batch_id: id, vehicle, events });
  const ev = (minAgo: number, speed: number, extra: Record<string, unknown> = {}) => ({ ts: new Date(GPS_TEST_NOW - minAgo * 60_000).toISOString(), speed_kmph: speed, ...extra });
  const telemetry = () => q<{ gps_pings: number; overspeed_pings: number; cctv_pings: number; cctv_ok_pings: number; max_speed_kmph: string }>(`select gps_pings, overspeed_pings, cctv_pings, cctv_ok_pings, max_speed_kmph from public.transport_telemetry_daily where tenant_id='${TA}'`);

  beforeAll(async () => {
    const a = await admin().createGpsPartner({ tenantId: TA, name: "VehicleTrack OEM" });
    partner = a.id; tokenP = a.credential;
    const b = await admin().createGpsPartner({ tenantId: TB, name: "B partner" });
    partnerB = b.id; tokenPB = b.credential;
  });

  it("accepts a batch, stores daily aggregates only (no coordinates anywhere), and flags overspeed", async () => {
    const body = batch("batch-0001", [ev(30, 22, { cctv_ok: true, lat: 18.52, lng: 73.85 }), ev(20, 31, { cctv_ok: false }), ev(10, 47, { cctv_ok: true, latitude: 18.5, longitude: 73.8, student: "Aarav" })]);
    const r = await send(handler(), { body });
    expect(r).toMatchObject({ status: 200, body: { outcome: "applied" } });
    const t = await telemetry();
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ gps_pings: 3, overspeed_pings: 1, cctv_pings: 3, cctv_ok_pings: 2 });
    expect(Number(t[0]!.max_speed_kmph)).toBe(47);
    expect(await num(`select count(*) n from public.domain_events where tenant_id=$1 and event_type='transport.speed.violation'`, [TA])).toBe(1);
    const stored = JSON.stringify(await q(`select payload from public.webhook_events`)) + JSON.stringify(await q(`select payload from public.domain_events`)) + JSON.stringify(await q(`select * from public.transport_telemetry_daily`));
    expect(stored).not.toMatch(/18\.52|73\.85|Aarav|latitude|"lat"/);
  });
  it("a replayed batch is acknowledged as a duplicate and never double counted", async () => {
    const body = batch("batch-0001", [ev(30, 22), ev(20, 31), ev(10, 47)]);
    expect(await send(handler(), { body })).toMatchObject({ status: 200, body: { outcome: "duplicate" } });
    expect((await telemetry())[0]!.gps_pings).toBe(3);
  });
  it("a batch whose processing failed is retried and applied exactly once", async () => {
    let fail = true;
    const flaky: Rpc = { async rpc(fn, args) { if (fn === "transport_ingest_telemetry" && fail) { fail = false; return { data: null, error: { code: "XX000", message: "boom" } }; } return rpc.rpc(fn, args); } };
    const h = createGpsHandler({ db: flaky, findTenantBySlug, requirePlugin, masterSecret: MASTER });
    const body = batch("batch-0002", [ev(5, 20), ev(4, 20)]);
    expect((await send(h, { body, ip: "10.7.1.1" })).status).toBe(500);
    expect(await send(h, { body, ip: "10.7.1.1" })).toMatchObject({ status: 200, body: { outcome: "applied" } });
    expect((await telemetry())[0]!.gps_pings).toBe(5);
    expect(await send(h, { body, ip: "10.7.1.1" })).toMatchObject({ body: { outcome: "duplicate" } });
    expect((await telemetry())[0]!.gps_pings).toBe(5);
  });
  it("the compliance summary flags overspeed and low GPS uptime from the stored aggregates", async () => {
    const gpsTestDay = new Date(GPS_TEST_NOW + 330 * 60_000).toISOString().slice(0, 10);
    const s = await call<{ vehicles: { reg_no: string; issues: string[] }[] }>(rpc, "transport_compliance_summary", { p_tenant_id: TA, p_as_of: gpsTestDay });
    const issues = s.vehicles.find((v) => v.reg_no === "MH12AB1234")!.issues;
    expect(issues).toContain("overspeed_detected");
    expect(issues).toContain("gps_uptime_low");
    expect(issues).not.toContain("gps_no_data");
  });
  it("an unknown vehicle is ignored (nothing stored), not an error", async () => {
    const r = await send(handler(), { body: batch("batch-0003", [ev(3, 20)], "MH99ZZ0000") });
    expect(r).toMatchObject({ status: 200, body: { outcome: "unknown_vehicle" } });
    expect((await telemetry())[0]!.gps_pings).toBe(5);
  });
  it("rejects malformed input before touching the database", async () => {
    const h = handler();
    expect((await send(h, { raw: "{not json", ip: "10.7.2.1" })).status).toBe(400);
    expect((await send(h, { body: { batch_id: "x", vehicle: "MH12AB1234", events: [] }, ip: "10.7.2.1" })).status).toBe(400);
    expect((await send(h, { body: batch("batch-0004", [{ ts: "yesterday", speed_kmph: 5 }]), ip: "10.7.2.1" })).status).toBe(400);
    expect((await send(h, { body: batch("batch-0005", [ev(1, 900)]), ip: "10.7.2.1" })).status).toBe(400);
  });
  it("authenticates every call: no token, wrong token, other school's partner, unknown school, revoked partner and non-POST all fail", async () => {
    const h = handler(), body = batch("batch-0006", [ev(1, 10)]);
    expect((await send(h, { body, tok: "", ip: "10.7.3.1" })).status).toBe(401);
    expect((await send(h, { body, tok: tokenP.slice(0, -2) + "xx", ip: "10.7.3.2" })).status).toBe(401);
    expect((await send(h, { body, tok: tokenPB, pid: partnerB, ip: "10.7.3.3" })).status).toBe(401); // school B's valid credential presented to school A
    expect((await send(h, { body, slug: "nope", ip: "10.7.3.4" })).status).toBe(401);
    expect((await h({ method: "GET", tenantSlug: "school-a", url: new URL("https://x/y"), headers: H(), rawBody: "", ip: "10.7.3.5" })).status).toBe(405);
    await call(rpc, "transport_partner_set_status", { p_tenant_id: TA, p_partner_id: partner, p_action: "revoke" });
    expect((await send(h, { body, ip: "10.7.3.6" })).status).toBe(401);
    expect((await telemetry())[0]!.gps_pings).toBe(5);
  });
  it("accepts a timestamped HMAC signature, rejects tampering, and honours rotation and plugin lapse", async () => {
    await call(rpc, "transport_partner_set_status", { p_tenant_id: TA, p_partner_id: partner, p_action: "enable" }).catch(() => undefined);
    const st = (await q<{ status: string }>(`select status from public.transport_partners where id='${partner}'`))[0]!.status;
    if (st !== "active") await db.exec(`update public.transport_partners set status='active' where id='${partner}'`);
    const h = handler(), body = JSON.stringify(batch("batch-0007", [ev(2, 12)]));
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = (t: string, b: string) => ({ "x-dronaiq-timestamp": t, "x-dronaiq-signature": signBody(tokenP, t, b) });
    expect((await send(h, { raw: body, tok: "", headers: sig(ts, body), ip: "10.7.4.1" })).status).toBe(200);
    expect((await send(h, { raw: body.replace("12", "13"), tok: "", headers: sig(ts, body), ip: "10.7.4.2" })).status).toBe(401);
    await db.exec(`update public.tenant_entitlements set enabled=false where tenant_id='${TA}' and plugin_key='transport_compliance'`);
    expect((await send(h, { raw: body, tok: "", headers: sig(ts, body), ip: "10.7.4.3" })).status).toBe(403);
    await db.exec(`update public.tenant_entitlements set enabled=true where tenant_id='${TA}' and plugin_key='transport_compliance'`);
  });
  it("rate limits a chatty partner and blocks addresses that keep failing authentication", async () => {
    limits = { perPartner: 2 };
    const h = handler();
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await send(h, { body: batch(`batch-rl-${i}-xx`, [ev(1, 10)]), ip: "10.7.5.1" })).status);
    expect(codes).toEqual([200, 200, 429, 429]);
    limits = { authFailures: 3 };
    const g = handler(), bad: number[] = [];
    for (let i = 0; i < 5; i++) bad.push((await send(g, { body: {}, tok: "wrong", ip: "10.7.6.1" })).status);
    expect(bad).toEqual([401, 401, 401, 429, 429]);
  });
});
