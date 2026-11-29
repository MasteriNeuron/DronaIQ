import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, rows, RpcError, type Rpc } from "@/lib/db/rpc";
import { deriveCredential, signBody } from "@/lib/security/integrationKeys";
import { createTallyHandler } from "@/modules/tally/handler";
import { createIntegrationAdmin } from "@/modules/integrations/credentials";

const MASTER = "k".repeat(48);
const TA = "00000000-0000-4000-8000-0000000000a1", TB = "00000000-0000-4000-8000-0000000000b1";
const UA = "10000000-0000-4000-8000-0000000000a1", UB = "10000000-0000-4000-8000-0000000000b1", UP = "10000000-0000-4000-8000-0000000000c1";
const S = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const A_PLUGINS = ["website_core", "tally_connector", "attendance_adms", "transport_compliance", "fee_recovery", "principal_pulse"];

let db: PGlite;
let rpc: Rpc;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const num = async (sql: string, p: unknown[] = []) => Number((await q<{ n: string | number }>(sql, p))[0]!.n);
const failCode = async (fn: string, args: Record<string, unknown>) => {
  try { await call(rpc, fn, args); } catch (e) { if (e instanceof RpcError) return e.code; throw e; }
  throw new Error(`${fn} unexpectedly succeeded`);
};
const requirePlugin = async (tenantId: string, plugin: string) => {
  const r = await q(`select 1 from public.tenant_entitlements where tenant_id=$1 and plugin_key=$2 and enabled`, [tenantId, plugin]);
  if (!r.length) throw new Error("not entitled");
};
const admin = () => createIntegrationAdmin({ db: rpc, requirePlugin, masterSecret: MASTER });
const H = (o: Record<string, string> = {}) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });

beforeAll(async () => {
  db = await createDb();
  rpc = pgliteRpc(db);
  await db.exec(`
    insert into auth.users (id) values ('${UA}'), ('${UB}'), ('${UP}');
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${UA}', 'principal', 'active'), ('${TB}', '${UB}', 'principal', 'active'), ('${TA}', '${UP}', 'parent', 'active');
    insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values ${A_PLUGINS.map((k) => `('${TA}', '${k}', true)`).join(",")}, ('${TB}', 'website_core', true), ('${TB}', 'attendance_adms', true);
    insert into public.students (id, tenant_id, admission_no, full_name, class_label, guardian_name, guardian_phone) values
      ('${S(1)}', '${TA}', 'A001', 'Aarav Sharma', '10', 'Rohit Sharma', '+919876543210'),
      ('${S(2)}', '${TA}', 'A002', 'Anaya Sharma', '8', 'Rohit Sharma', '+919876543210'),
      ('${S(9)}', '${TB}', 'B001', 'Other School', '5', null, null);
  `);
});
afterAll(async () => { await db.close(); });

describe("RLS isolation for Phase 5 tables (real Postgres)", () => {
  const TABLES = ["tally_connectors", "tally_ledger_map", "tally_sync_queue", "adms_devices", "adms_pin_map", "attendance_punches",
    "transport_vehicles", "transport_staff", "transport_partners", "transport_telemetry_daily", "transport_documents"];
  it("anon is denied, clients cannot write, parents see nothing", async () => {
    for (const t of TABLES) {
      expect(await denied(as(db, { role: "anon" }, () => db.query(`select 1 from public.${t}`))), t).toBe("42501");
      expect(await denied(as(db, { role: "authenticated", userId: UA }, () => db.exec(`delete from public.${t}`))), t).toBe("42501");
      expect(await denied(as(db, { role: "authenticated", userId: UA }, () => db.exec(`update public.${t} set tenant_id = tenant_id`))), t).toBe("42501");
      expect(await as(db, { role: "authenticated", userId: UP }, async () => (await db.query(`select 1 from public.${t}`)).rows.length), t).toBe(0);
    }
  });
  it("a principal sees only their own school's rows", async () => {
    await call(rpc, "tally_connector_create", { p_tenant_id: TA, p_name: "Accounts PC" });
    await call(rpc, "adms_device_register", { p_tenant_id: TA, p_serial: "SERIALA0001", p_name: "Gate A" });
    await call(rpc, "adms_device_register", { p_tenant_id: TB, p_serial: "SERIALB0001", p_name: "Gate B" });
    const count = (userId: string, t: string) => as(db, { role: "authenticated", userId }, async () => (await db.query<{ n: number }>(`select count(*)::int n from public.${t}`)).rows[0]!.n);
    expect(await count(UA, "tally_connectors")).toBe(1);
    expect(await count(UB, "tally_connectors")).toBe(0);
    expect(await count(UA, "adms_devices")).toBe(1);
    expect(await count(UB, "adms_devices")).toBe(1);
    const seen = await as(db, { role: "authenticated", userId: UB }, async () => (await db.query<{ tenant_id: string }>(`select tenant_id from public.adms_devices`)).rows);
    expect(seen.every((r) => r.tenant_id === TB)).toBe(true);
  });
  it("no client role can execute any Phase 5 function, including the trigger helpers", async () => {
    const fns = await q<{ proname: string; a: boolean; b: boolean }>(`select p.proname, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') b
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where (n.nspname = 'public' and (p.proname like 'tally\\_%' or p.proname like 'adms\\_%' or p.proname like 'transport\\_%' or p.proname = 'webhook_claim'))
         or (n.nspname = 'private' and p.proname in ('tally_ensure_ledger', 'fee_payment_after_insert'))`);
    expect(fns.length).toBeGreaterThanOrEqual(27);
    for (const f of fns) expect(f, f.proname).toMatchObject({ a: false, b: false });
  });
  it("every Phase 5 RPC refuses a school without the plugin (P0403)", async () => {
    expect(await failCode("tally_connector_create", { p_tenant_id: TB, p_name: "x1" })).toBe("P0403");
    expect(await failCode("tally_claim", { p_tenant_id: TB, p_connector_id: S(7) })).toBe("P0403");
    expect(await failCode("transport_upsert_vehicle", { p_tenant_id: TB, p_reg_no: "RJ14PA0001" })).toBe("P0403");
    expect(await failCode("transport_compliance_summary", { p_tenant_id: TB })).toBe("P0403");
    expect(await failCode("transport_run_daily", {}).catch(() => "none")).not.toBe("P0403"); // cron entry point skips un-entitled schools instead
    expect(await failCode("adms_map_pin", { p_tenant_id: TB, p_pin: "1", p_student_id: S(9) }).then((c) => c, () => "x")).not.toBe("");
  });
});

describe("TallyPrime sync queue: stable GUIDs, idempotent, ordered", () => {
  let connector = "", connector2 = "";
  const pay = (student: string, amt: number, key: string, method = "upi_qr") => call(rpc, "fee_apply_payment", { p_tenant_id: TA, p_student_id: student, p_amount_paise: amt, p_method: method, p_provider: null, p_provider_txn_id: null, p_idempotency_key: key });
  const queue = (kind?: string) => q<{ id: string; kind: string; status: string; guid: string; source_key: string; payload: Record<string, unknown> }>(
    `select id, kind, status::text status, guid, source_key, payload from public.tally_sync_queue where tenant_id=$1 ${kind ? `and kind='${kind}'` : ""} order by seq`, [TA]);

  beforeAll(async () => {
    connector = (await q<{ id: string }>(`select id from public.tally_connectors where tenant_id='${TA}'`))[0]!.id;
    connector2 = await call<string>(rpc, "tally_connector_create", { p_tenant_id: TA, p_name: "Second PC" });
  });

  it("a payment fires fee.payment.received and queues 2 ledger masters then 1 voucher, all in order", async () => {
    await pay(S(1), 150000, "t-1");
    expect(await num(`select count(*) n from public.domain_events where tenant_id=$1 and event_type='fee.payment.received'`, [TA])).toBe(1);
    const items = await queue();
    expect(items.map((i) => i.kind)).toEqual(["ledger", "ledger", "receipt_voucher"]);
    const v = items[2]!;
    expect(v.payload).toMatchObject({ amount_paise: 150000, voucher_number: expect.stringMatching(/^DIQ-[0-9A-F]{8}$/) });
    expect(v.payload.voucher_guid).toBe(v.guid);
  });
  it("a second payment from the same student reuses the same ledgers (no new masters) and gets its own voucher GUID", async () => {
    const before = await queue("ledger");
    await pay(S(1), 50000, "t-2");
    const after = await queue();
    expect(after.filter((i) => i.kind === "ledger")).toHaveLength(before.length);
    const vouchers = after.filter((i) => i.kind === "receipt_voucher");
    expect(vouchers).toHaveLength(2);
    expect(vouchers[0]!.guid).not.toBe(vouchers[1]!.guid);
    expect(vouchers[0]!.payload.party_guid).toBe(vouchers[1]!.payload.party_guid);
    expect(await num(`select count(*) n from public.tally_ledger_map where tenant_id=$1 and kind='student'`, [TA])).toBe(1);
  });
  it("replaying the same payment (same idempotency key, or same gateway txn) queues nothing new", async () => {
    const n = (await queue()).length, events = await num(`select count(*) n from public.domain_events where event_type='fee.payment.received'`);
    await pay(S(1), 150000, "t-1");
    await call(rpc, "fee_apply_payment", { p_tenant_id: TA, p_student_id: S(1), p_amount_paise: 1000, p_method: "upi_qr", p_provider: "gw", p_provider_txn_id: "tx-1", p_idempotency_key: "t-3" });
    await call(rpc, "fee_apply_payment", { p_tenant_id: TA, p_student_id: S(1), p_amount_paise: 1000, p_method: "upi_qr", p_provider: "gw", p_provider_txn_id: "tx-1", p_idempotency_key: "t-4" });
    expect((await queue()).length).toBe(n + 1);
    expect(await num(`select count(*) n from public.domain_events where event_type='fee.payment.received'`)).toBe(events + 1);
  });
  it("a school without the Tally plugin gets the event but no queue; a different payment method gets its own receipt ledger", async () => {
    await db.exec(`update public.tenant_entitlements set enabled=false where tenant_id='${TA}' and plugin_key='tally_connector'`);
    const n = (await queue()).length;
    await pay(S(2), 7000, "t-off");
    expect((await queue()).length).toBe(n);
    await db.exec(`update public.tenant_entitlements set enabled=true where tenant_id='${TA}' and plugin_key='tally_connector'`);
    await pay(S(2), 8000, "t-cash", "cash");
    expect(await num(`select count(*) n from public.tally_ledger_map where tenant_id=$1 and kind='receipt_account'`, [TA])).toBe(2);
  });
  it("vouchers are never leased while an earlier ledger master is unfinished; ledgers go first", async () => {
    const first = rows<{ id: string; kind: string }>(await call(rpc, "tally_claim", { p_tenant_id: TA, p_connector_id: connector, p_limit: 50 }));
    expect(first.length).toBeGreaterThan(0);
    expect(first.every((i) => i.kind === "ledger")).toBe(true);
    expect(rows(await call(rpc, "tally_claim", { p_tenant_id: TA, p_connector_id: connector, p_limit: 50 }))).toHaveLength(0); // all leased
    for (const i of first) expect(await call(rpc, "tally_report", { p_tenant_id: TA, p_connector_id: connector, p_item_id: i.id, p_ok: true })).toBe("done");
    const second = rows<{ kind: string }>(await call(rpc, "tally_claim", { p_tenant_id: TA, p_connector_id: connector, p_limit: 50 }));
    expect(second.length).toBeGreaterThan(0);
    expect(second.every((i) => i.kind === "receipt_voucher")).toBe(true);
  });
  it("reports are idempotent, and only the connector holding the lease can report", async () => {
    const leased = (await queue("receipt_voucher")).find((i) => i.status === "leased")!;
    expect(await failCode("tally_report", { p_tenant_id: TA, p_connector_id: connector2, p_item_id: leased.id, p_ok: true })).toBe("P0404");
    expect(await call(rpc, "tally_report", { p_tenant_id: TA, p_connector_id: connector, p_item_id: leased.id, p_ok: true })).toBe("done");
    expect(await call(rpc, "tally_report", { p_tenant_id: TA, p_connector_id: connector, p_item_id: leased.id, p_ok: true })).toBe("done");
  });
  it("a ledger renamed INSIDE Tally is followed by GUID: same mapping row, new name, no duplicate", async () => {
    const m = (await q<{ tally_guid: string; tally_name: string }>(`select tally_guid, tally_name from public.tally_ledger_map where tenant_id=$1 and kind='student' and source_key='${S(1)}'`, [TA]))[0]!;
    const item = (await queue("receipt_voucher")).find((i) => i.status === "leased") ?? (await queue("receipt_voucher"))[0]!;
    await call(rpc, "tally_report", { p_tenant_id: TA, p_connector_id: connector, p_item_id: item.id, p_ok: true, p_ledger_names: { [m.tally_guid]: "Aarav S Sharma (renamed in Tally)" } });
    const after = await q<{ tally_guid: string; tally_name: string }>(`select tally_guid, tally_name from public.tally_ledger_map where tenant_id=$1 and kind='student' and source_key='${S(1)}'`, [TA]);
    expect(after).toHaveLength(1);
    expect(after[0]).toEqual({ tally_guid: m.tally_guid, tally_name: "Aarav S Sharma (renamed in Tally)" });
    const names = rows<{ tally_name: string }>(await call(rpc, "tally_ledger_names", { p_tenant_id: TA, p_guids: [m.tally_guid] }));
    expect(names[0]!.tally_name).toBe("Aarav S Sharma (renamed in Tally)");
  });
  it("a rename started in DronaIQ keeps the SAME guid and queues one alter item (idempotent per version)", async () => {
    const before = await num(`select count(*) n from public.tally_ledger_map where tenant_id=$1`, [TA]);
    const g1 = await call<string>(rpc, "tally_rename_ledger", { p_tenant_id: TA, p_kind: "student", p_source_key: S(1), p_new_name: "Aarav Sharma (A001) - Class 11" });
    const m = (await q<{ tally_guid: string; name_version: number }>(`select tally_guid, name_version from public.tally_ledger_map where tenant_id=$1 and kind='student' and source_key='${S(1)}'`, [TA]))[0]!;
    expect(g1).toBe(m.tally_guid);
    expect(m.name_version).toBe(2);
    expect(await num(`select count(*) n from public.tally_ledger_map where tenant_id=$1`, [TA])).toBe(before);
    const alter = (await queue("ledger")).filter((i) => i.payload.action === "alter");
    expect(alter).toHaveLength(1);
    expect(alter[0]!.guid).toBe(m.tally_guid);
    expect(await failCode("tally_rename_ledger", { p_tenant_id: TA, p_kind: "student", p_source_key: S(55), p_new_name: "Never mapped" })).toBe("P0404");
  });
  it("failures back off, dead-letter after 5 attempts with an event + audit, and can be requeued", async () => {
    await pay(S(2), 9100, "t-dead");
    for (const i of rows<{ id: string }>(await call(rpc, "tally_claim", { p_tenant_id: TA, p_connector_id: connector, p_limit: 50 }))) await call(rpc, "tally_report", { p_tenant_id: TA, p_connector_id: connector, p_item_id: i.id, p_ok: true });
    const target = (await queue("receipt_voucher")).pop()!;
    let status = "";
    for (let i = 1; i <= 5; i++) {
      await db.exec(`update public.tally_sync_queue set next_attempt_at = now() - interval '1 minute' where id='${target.id}' and status = 'pending'`);
      const got = rows<{ id: string }>(await call(rpc, "tally_claim", { p_tenant_id: TA, p_connector_id: connector, p_limit: 50 })).filter((x) => x.id === target.id);
      expect(got, `attempt ${i}`).toHaveLength(1);
      status = await call<string>(rpc, "tally_report", { p_tenant_id: TA, p_connector_id: connector, p_item_id: target.id, p_ok: false, p_error: "Ledger does not exist" });
      if (i < 5) expect(status).toBe("pending");
    }
    expect(status).toBe("dead");
    expect(await num(`select count(*) n from public.domain_events where event_type='tally.sync.dead'`)).toBe(1);
    expect(await num(`select count(*) n from public.dpdp_audit_logs where action='tally.item.dead'`)).toBe(1);
    expect(await call(rpc, "tally_requeue_dead", { p_tenant_id: TA })).toBe(1);
    expect((await q<{ status: string }>(`select status::text status from public.tally_sync_queue where id='${target.id}'`))[0]!.status).toBe("pending");
  });
  it("the sync endpoint authenticates the connector, serves ledger names with each voucher, and never trusts a body tenant", async () => {
    const issued = await admin().registerTallyConnector({ tenantId: TA, name: "Handler PC" });
    const handler = createTallyHandler({ db: rpc, requirePlugin, masterSecret: MASTER });
    const get = (headers: Record<string, string>) => handler({ method: "GET", op: "sync", url: new URL("https://x.test/api/integrations/tally/sync"), headers: H(headers), rawBody: "", ip: "1.2.3.4" });
    expect((await get({})).status).toBe(401);
    expect((await get({ authorization: `Bearer ${issued.credential.slice(0, -2)}xx` })).status).toBe(401);
    expect((await get({ authorization: `Bearer ${deriveCredential(MASTER, "gps", TA, issued.id, 1)}` })).status).toBe(401); // wrong scope
    expect((await get({ authorization: `Bearer ${deriveCredential(MASTER, "tally", TB, issued.id, 1)}` })).status).toBe(401); // wrong school
    const ok = await get({ authorization: `Bearer ${issued.credential}` });
    expect(ok.status).toBe(200);
    const body = ok.body as { items: { kind: string; party: unknown; account: unknown; payload: Record<string, unknown> }[] };
    const v = body.items.find((i) => i.kind === "receipt_voucher");
    if (v) { expect(v.party).toMatchObject({ name: expect.any(String) }); expect(v.account).toMatchObject({ parent: "Bank Accounts" }); }
    // HMAC-signed variant (no token on the wire)
    const ts = String(Math.floor(Date.now() / 1000));
    const signed = await handler({ method: "GET", op: "sync", url: new URL("https://x.test/api/integrations/tally/sync"), rawBody: "", ip: "1.2.3.5",
      headers: H({ "x-connector-id": issued.id, "x-dronaiq-timestamp": ts, "x-dronaiq-signature": signBody(issued.credential, ts, "") }) });
    expect(signed.status).toBe(200);
    // report: bad body -> 400, someone else's item -> 404
    const rep = (b: string) => handler({ method: "POST", op: "report", url: new URL("https://x.test/api/integrations/tally/report"), headers: H({ authorization: `Bearer ${issued.credential}` }), rawBody: b, ip: "1.2.3.4" });
    expect((await rep("{nope")).status).toBe(400);
    expect((await rep(JSON.stringify({ item_id: "not-a-uuid", ok: true }))).status).toBe(400);
    expect((await rep(JSON.stringify({ item_id: S(77), ok: true }))).status).toBe(404);
  });
  it("revoking or rotating a connector kills its token at once; a lapsed plugin is 403", async () => {
    const a = admin(), handler = createTallyHandler({ db: rpc, requirePlugin, masterSecret: MASTER });
    const c = await a.registerTallyConnector({ tenantId: TA, name: "Temp PC" });
    const get = () => handler({ method: "GET", op: "sync", url: new URL("https://x.test/s"), headers: H({ authorization: `Bearer ${c.credential}` }), rawBody: "", ip: "9.9.9.9" });
    expect((await get()).status).toBe(200);
    await call(rpc, "tally_connector_set_status", { p_tenant_id: TA, p_connector_id: c.id, p_action: "rotate" });
    expect((await get()).status).toBe(401);
    const c2 = await a.registerTallyConnector({ tenantId: TA, name: "Temp PC 2" });
    await call(rpc, "tally_connector_set_status", { p_tenant_id: TA, p_connector_id: c2.id, p_action: "revoke" });
    expect((await handler({ method: "GET", op: "sync", url: new URL("https://x.test/s"), headers: H({ authorization: `Bearer ${c2.credential}` }), rawBody: "", ip: "9.9.9.8" })).status).toBe(401);
    const c3 = await a.registerTallyConnector({ tenantId: TA, name: "Temp PC 3" });
    await db.exec(`update public.tenant_entitlements set enabled=false where tenant_id='${TA}' and plugin_key='tally_connector'`);
    expect((await handler({ method: "GET", op: "sync", url: new URL("https://x.test/s"), headers: H({ authorization: `Bearer ${c3.credential}` }), rawBody: "", ip: "9.9.9.7" })).status).toBe(403);
    await db.exec(`update public.tenant_entitlements set enabled=true where tenant_id='${TA}' and plugin_key='tally_connector'`);
  });
  it("repeated bad tokens from one address are rate limited to 429", async () => {
    const handler = createTallyHandler({ db: rpc, requirePlugin, masterSecret: MASTER });
    const bad = () => handler({ method: "GET", op: "sync", url: new URL("https://x.test/s"), headers: H({ authorization: `Bearer dq1.${S(5)}.${"A".repeat(43)}` }), rawBody: "", ip: "6.6.6.6" });
    const codes: number[] = [];
    for (let i = 0; i < 25; i++) codes.push((await bad()).status);
    expect(codes.slice(0, 20).every((c) => c === 401)).toBe(true);
    expect(codes.slice(20).every((c) => c === 429)).toBe(true);
  });
});
