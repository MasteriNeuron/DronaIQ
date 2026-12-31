import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb, as, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U, MEM } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

/**
 * Module 30 on one database with M27 (roles), M28 (campus scope) and the domain-event outbox. Synthetic users only. No provider is contacted:
 * the database holds configuration, ciphertext (a fake here), counters and history; the HTTP side is tested in the unit tests with mocks.
 */
type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const PRIN = U.pA, PRIN2 = U.pA2, MAINP = U.cpMain, OFFICE = U.office, TEACH = U.teacher, ACCT = U.acct;
const t = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const svc = (fn: string, args: Record<string, unknown> = {}) => call<Any>(rpc, fn, args);
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String(e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
let n = 0, seq = 0;
const CT = (tag = "a") => `v2.k1.${tag}iv.${tag}tag.${tag}ct${++n}`;
const emit = async (type: string, payload: Record<string, unknown>, tenant = A) => { await db.query(`select public.emit_domain_event($1, $2, $3::jsonb, $4)`, [tenant, type, JSON.stringify(payload), `m30-${++seq}-${type}`]); };
const providerSeq = () => `prov_${++n}`;

/** A sandbox connection with a credential and a good test, active. */
async function liveConn(o: { kind?: string; env?: string; campus?: string | null; provider?: string; actor?: string; rate?: number; quota?: number } = {}) {
  const actor = o.actor ?? PRIN;
  const c = await t("int_conn_create_v1", actor, { p_provider_key: o.provider ?? providerSeq(), p_kind: o.kind ?? "webhook_out", p_owner_module: "M30", p_environment: o.env ?? "sandbox", p_label: "Test connection", p_campus_id: o.campus ?? null,
    p_base_url: "https://sandbox.example.test", p_config: {}, p_rate_per_minute: o.rate ?? 60, p_daily_quota: o.quota ?? 10000 });
  await t("int_cred_set_v1", actor, { p_connection_id: c.id, p_kind: "api_key", p_ciphertext: CT(), p_last4: "1234" });
  await t("int_test_record_v1", actor, { p_connection_id: c.id, p_ok: true, p_latency_ms: 40, p_note: "ok" });
  const act = await t("int_conn_status_v1", actor, { p_connection_id: c.id, p_action: "activate" });
  return { id: c.id as string, status: act.status as string };
}

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await seedMulticampus(db);
}, 600_000);

describe("1 and 2: registration, configuration, credentials", () => {
  it("a connection is created per school or campus, once per provider and environment; the list never shows a secret", async () => {
    const c = await t("int_conn_create_v1", PRIN, { p_provider_key: "razorpay", p_kind: "payment_gateway", p_owner_module: "M11", p_environment: "sandbox", p_label: "Razorpay sandbox", p_base_url: "https://api.razorpay.com", p_config: { account: "acc_1" } });
    expect(c).toMatchObject({ status: "draft", health: "unknown", environment: "sandbox", credentials: [] });
    expect(await code(t("int_conn_create_v1", PRIN, { p_provider_key: "razorpay", p_kind: "payment_gateway", p_owner_module: "M11", p_environment: "sandbox", p_label: "Duplicate one" }))).toBe("P0409");
    await t("int_conn_create_v1", PRIN, { p_provider_key: "razorpay", p_kind: "payment_gateway", p_owner_module: "M11", p_environment: "production", p_label: "Razorpay live" });
    await t("int_conn_create_v1", PRIN, { p_provider_key: "razorpay", p_kind: "payment_gateway", p_owner_module: "M11", p_environment: "sandbox", p_label: "North campus", p_campus_id: C.north });
    expect(await code(t("int_conn_create_v1", PRIN, { p_provider_key: "x_bad", p_kind: "payment_gateway", p_owner_module: "M11", p_environment: "sandbox", p_label: "ab" }))).toBe("22023");
    expect(await code(t("int_conn_create_v1", PRIN, { p_provider_key: "x_bad2", p_kind: "payment_gateway", p_owner_module: "M11", p_environment: "sandbox", p_label: "Bad url", p_base_url: "http://insecure.example" }))).toBe("22023");
    expect(await code(t("int_conn_create_v1", PRIN, { p_provider_key: "x_bad3", p_kind: "payment_gateway", p_owner_module: "M11", p_environment: "sandbox", p_label: "Bad campus", p_campus_id: C.bMain }))).toBe("P0404");
    expect(JSON.stringify(await t("int_conn_list_v1", PRIN, { p: {} }))).not.toMatch(/ciphertext|v2\./);
  });
  it("credentials are stored only as server-encrypted ciphertext, rotate with a new version, and revoke at once", async () => {
    const c = await t("int_conn_create_v1", PRIN, { p_provider_key: "cred_probe", p_kind: "http_api", p_owner_module: "M30", p_environment: "sandbox", p_label: "Credential probe", p_base_url: "https://sandbox.example.test" });
    expect(await code(t("int_cred_set_v1", PRIN, { p_connection_id: c.id, p_kind: "api_key", p_ciphertext: "sk_live_plaintext_secret", p_last4: "cret" }))).toBe("22023");
    const k1 = await t("int_cred_set_v1", PRIN, { p_connection_id: c.id, p_kind: "api_key", p_ciphertext: CT("x"), p_last4: "ab12" });
    expect(k1).toMatchObject({ version: 1, status: "active", last4: "ab12" }); expect(JSON.stringify(k1)).not.toMatch(/ciphertext|v2\./);
    const k2 = await t("int_cred_set_v1", PRIN, { p_connection_id: c.id, p_kind: "api_key", p_ciphertext: CT("y"), p_last4: "cd34" });
    expect(k2.version).toBe(2);
    const rows = await q<{ status: string; ciphertext: string; version: number }>(`select status, ciphertext, version from public.int_credentials where connection_id = '${c.id}' order by version`);
    expect(rows.map((r) => `${r.version}:${r.status}`)).toEqual(["1:rotated", "2:active"]);
    expect(rows[0]!.ciphertext).toBe("redacted");
    const runtime = await svc("int_credential_runtime_v1", { p_tenant_id: A, p_connection_id: c.id, p_testing: true });
    expect(runtime.credentials).toHaveLength(1); expect(runtime.credentials[0].version).toBe(2);
    await expect(db.query(`update public.int_credentials set ciphertext = 'v2.k1.a.b.c' where connection_id = '${c.id}' and status = 'active'`)).rejects.toThrow();
    await expect(db.query(`update public.int_credentials set status = 'active' where connection_id = '${c.id}' and version = 1`)).rejects.toThrow();
    expect(await code(t("int_cred_revoke_v1", PRIN, { p_connection_id: c.id, p_kind: "api_key", p_reason: "" }))).toBe("22023");
    await t("int_cred_revoke_v1", PRIN, { p_connection_id: c.id, p_kind: "api_key", p_reason: "key leaked in a chat" });
    expect((await svc("int_credential_runtime_v1", { p_tenant_id: A, p_connection_id: c.id, p_testing: true })).credentials).toEqual([]);
    expect(await code(t("int_cred_revoke_v1", PRIN, { p_connection_id: c.id, p_kind: "api_key", p_reason: "again" }))).toBe("P0404");
    expect((await q<{ ciphertext: string }>(`select ciphertext from public.int_credentials where connection_id = '${c.id}' and status = 'revoked'`))[0]!.ciphertext).toBe("redacted");
  });
  it("revoking the credential of a working connection suspends it", async () => {
    const live = await liveConn();
    expect(live.status).toBe("active");
    await t("int_cred_revoke_v1", PRIN, { p_connection_id: live.id, p_kind: "api_key", p_reason: "rotation by hand" });
    expect((await t("int_conn_get_v1", PRIN, { p_connection_id: live.id })).status).toBe("suspended");
    expect(await code(t("int_conn_status_v1", PRIN, { p_connection_id: live.id, p_action: "resume" }))).toBe("22023");
  });
  it("activation needs a credential and a good test; production needs a second administrator", async () => {
    const c = await t("int_conn_create_v1", PRIN, { p_provider_key: providerSeq(), p_kind: "http_api", p_owner_module: "M1", p_environment: "production", p_label: "Production probe", p_base_url: "https://scan.example.test" });
    expect(await code(t("int_conn_status_v1", PRIN, { p_connection_id: c.id, p_action: "activate" }))).toBe("22023");
    await t("int_test_record_v1", PRIN, { p_connection_id: c.id, p_ok: true, p_latency_ms: 10 });
    expect(await code(t("int_conn_status_v1", PRIN, { p_connection_id: c.id, p_action: "activate" }))).toBe("22023");
    await t("int_cred_set_v1", PRIN, { p_connection_id: c.id, p_kind: "api_key", p_ciphertext: CT(), p_last4: "9999" });
    const pend = await t("int_conn_status_v1", PRIN, { p_connection_id: c.id, p_action: "activate" });
    expect(pend.status).toBe("pending_approval");
    expect((await svc("int_credential_runtime_v1", { p_tenant_id: A, p_connection_id: c.id })) ).toBeNull();
    expect((await t("int_conn_decide_v1", PRIN, { p_connection_id: c.id, p_approve: true })).denied).toBe("self_approval");
    expect(await code(t("int_conn_decide_v1", PRIN2, { p_connection_id: c.id, p_approve: false, p_note: "" }))).toBe("22023");
    expect((await t("int_conn_decide_v1", PRIN2, { p_connection_id: c.id, p_approve: true })).status).toBe("active");
    expect(await q(`select 1 from public.int_events where connection_id = '${c.id}' and action = 'connection.denied_self'`)).toHaveLength(1);
    const c2 = await t("int_conn_create_v1", PRIN, { p_provider_key: providerSeq(), p_kind: "http_api", p_owner_module: "M1", p_environment: "production", p_label: "Rejected probe", p_config: { auth: "none" }, p_base_url: "https://scan.example.test" });
    await t("int_test_record_v1", PRIN, { p_connection_id: c2.id, p_ok: true });
    await t("int_conn_status_v1", PRIN, { p_connection_id: c2.id, p_action: "activate" });
    expect((await t("int_conn_decide_v1", PRIN2, { p_connection_id: c2.id, p_approve: false, p_note: "not ready for live" })).status).toBe("draft");
  });
  it("changing the address of a working connection suspends it until it is tested again", async () => {
    const live = await liveConn();
    const u = await t("int_conn_update_v1", PRIN, { p_connection_id: live.id, p_base_url: "https://other.example.test" });
    expect(u).toMatchObject({ status: "suspended", last_test_ok: null });
    const same = await t("int_conn_update_v1", PRIN, { p_connection_id: live.id, p_label: "Renamed probe" });
    expect(same.label).toBe("Renamed probe");
    expect(await code(t("int_conn_update_v1", PRIN, { p_connection_id: live.id, p_label: "Stale write", p_expected_updated_at: "2020-01-01T00:00:00Z" }))).toBe("P0409");
  });
  it("suspend, resume and deactivate; deactivation wipes credentials and stops deliveries, endpoints and sync jobs", async () => {
    const live = await liveConn();
    expect(await code(t("int_conn_status_v1", PRIN, { p_connection_id: live.id, p_action: "suspend", p_reason: "" }))).toBe("22023");
    expect((await t("int_conn_status_v1", PRIN, { p_connection_id: live.id, p_action: "suspend", p_reason: "provider maintenance" })).status).toBe("suspended");
    expect((await t("int_conn_status_v1", PRIN, { p_connection_id: live.id, p_action: "resume" })).status).toBe("active");
    await t("int_cred_set_v1", PRIN, { p_connection_id: live.id, p_kind: "webhook_secret", p_ciphertext: CT(), p_last4: "wxyz" });
    const ep = await t("int_endpoint_create_v1", PRIN, { p_connection_id: live.id, p_scheme: "hmac_sha256", p_event_types: [], p_tolerance_seconds: 300 });
    const job = await t("int_sync_set_v1", PRIN, { p_connection_id: live.id, p_name: "nightly", p_resource: "students.export", p_direction: "push", p_schedule_minutes: 60 });
    await t("int_conn_status_v1", PRIN, { p_connection_id: live.id, p_action: "deactivate", p_reason: "contract ended" });
    expect((await q<{ status: string }>(`select status from public.int_webhook_endpoints where id = '${ep.id}'`))[0]!.status).toBe("disabled");
    expect((await q<{ status: string }>(`select status from public.int_sync_jobs where id = '${job.id}'`))[0]!.status).toBe("paused");
    expect(await q(`select 1 from public.int_credentials where connection_id = '${live.id}' and status = 'active'`)).toHaveLength(0);
    expect(await code(t("int_conn_status_v1", PRIN, { p_connection_id: live.id, p_action: "resume" }))).toBe("P0409");
    expect(await code(t("int_cred_set_v1", PRIN, { p_connection_id: live.id, p_kind: "api_key", p_ciphertext: CT(), p_last4: "zzzz" }))).toBe("P0409");
  });
});

describe("8, 9: isolation, authorization, audit", () => {
  it("another school sees nothing; campus-scoped administrators stay inside their campuses; others are refused", async () => {
    const north = await liveConn({ campus: C.north, kind: "http_api", provider: "north_only" });
    const school = await liveConn({ kind: "http_api", provider: "school_wide" });
    expect(await code(t("int_conn_get_v1", U.pB, { p_connection_id: school.id }, B))).toBe("P0404");
    expect(await code(t("int_cred_list_v1", U.pB, { p_connection_id: school.id }, B))).toBe("P0404");
    expect(await code(t("int_cred_set_v1", U.pB, { p_connection_id: school.id, p_kind: "api_key", p_ciphertext: CT(), p_last4: "evil" }, B))).toBe("P0404");
    expect(await t("int_conn_list_v1", U.pB, { p: {} }, B)).toEqual([]);
    expect(await code(t("int_conn_get_v1", MAINP, { p_connection_id: north.id }))).toBe("P0404");
    expect(await code(t("int_conn_get_v1", MAINP, { p_connection_id: school.id }))).toBe("P0404");
    const main = await t("int_conn_create_v1", MAINP, { p_provider_key: "main_only", p_kind: "http_api", p_owner_module: "M30", p_environment: "sandbox", p_label: "Main campus only", p_campus_id: C.main });
    expect(await code(t("int_conn_create_v1", MAINP, { p_provider_key: "main_school", p_kind: "http_api", p_owner_module: "M30", p_environment: "sandbox", p_label: "Whole school try" }))).toBe("42501");
    expect(await code(t("int_conn_create_v1", MAINP, { p_provider_key: "main_north", p_kind: "http_api", p_owner_module: "M30", p_environment: "sandbox", p_label: "North campus try", p_campus_id: C.north }))).toBe("42501");
    expect((await t("int_conn_list_v1", MAINP, { p: {} })).map((x: Any) => x.id)).toEqual([main.id]);
    expect((await t("int_conn_list_v1", PRIN, { p: {} })).length).toBeGreaterThan(3);
    for (const who of [TEACH, U.parent]) expect(await code(t("int_conn_list_v1", who, { p: {} }))).toBe("42501");
    expect((await t("int_conn_list_v1", OFFICE, { p: {} })).every((x: Any) => x.campus_id === C.north)).toBe(true); // admin staff look, inside their campus only
    expect(await code(t("int_conn_create_v1", OFFICE, { p_provider_key: "office_try", p_kind: "http_api", p_owner_module: "M30", p_environment: "sandbox", p_label: "Office try", p_campus_id: C.north }))).toBe("42501");
    expect(await code(t("int_conn_create_v1", TEACH, { p_provider_key: "teacher_try", p_kind: "http_api", p_owner_module: "M30", p_environment: "sandbox", p_label: "Teacher try" }))).toBe("42501");
  });
  it("the accountant sees payment connections only, never credentials or the audit log; admin staff look but cannot change", async () => {
    const pay = await liveConn({ kind: "payment_gateway", provider: "pay_probe" });
    const other = await liveConn({ kind: "http_api", provider: "other_probe" });
    const seen = (await t("int_conn_list_v1", ACCT, { p: {} })).map((x: Any) => x.id);
    expect(seen).toContain(pay.id); expect(seen).not.toContain(other.id);
    expect(await code(t("int_conn_get_v1", ACCT, { p_connection_id: other.id }))).toBe("42501");
    expect(await code(t("int_cred_list_v1", ACCT, { p_connection_id: pay.id }))).toBe("42501");
    expect(await code(t("int_events_list_v1", ACCT, { p: {} }))).toBe("42501");
    expect(await code(t("int_health_v1", ACCT))).toBe("42501");
    expect(await code(t("int_conn_status_v1", ACCT, { p_connection_id: pay.id, p_action: "suspend", p_reason: "not allowed" }))).toBe("42501");
    const staff = await q<{ user_id: string }>(`select user_id from public.tenant_memberships where tenant_id = '${A}' and role = 'admin_staff' and designation is null limit 1`);
    if (staff[0]) { expect(await code(t("int_cred_set_v1", staff[0].user_id, { p_connection_id: pay.id, p_kind: "api_key", p_ciphertext: CT(), p_last4: "nope" }))).toBe("42501"); }
  });
  it("every change is in an append-only audit log that never contains a secret", async () => {
    await expect(db.query(`update public.int_events set action = 'x.y.z' where tenant_id = '${A}'`)).rejects.toThrow();
    await expect(db.query(`delete from public.int_events where tenant_id = '${A}'`)).rejects.toThrow();
    await expect(db.query(`truncate public.int_events`)).rejects.toThrow();
    const c = await t("int_conn_create_v1", PRIN, { p_provider_key: providerSeq(), p_kind: "http_api", p_owner_module: "M30", p_environment: "sandbox", p_label: "Audit probe", p_config: { region: "in", api_key: "SHOULD-NOT-APPEAR", nested: { password: "hunter2", fine: 1 } } });
    expect(JSON.stringify(c.config)).not.toContain("SHOULD-NOT-APPEAR"); expect(JSON.stringify(c.config)).not.toContain("hunter2");
    await t("int_cred_set_v1", PRIN, { p_connection_id: c.id, p_kind: "api_key", p_ciphertext: "v2.k1.iv.tag.AUDITSECRETCT", p_last4: "cret" });
    const log = JSON.stringify(await t("int_events_list_v1", PRIN, { p: { connection_id: c.id } }));
    expect(log).not.toContain("AUDITSECRETCT"); expect(log).not.toContain("SHOULD-NOT-APPEAR"); expect(log).not.toContain("hunter2");
    expect(log).toContain("connection.created"); expect(log).toContain("credential.set");
  });
});

const ep = async (connId: string, scheme = "hmac_sha256", events: string[] = []) => {
  await t("int_cred_set_v1", PRIN, { p_connection_id: connId, p_kind: "webhook_secret", p_ciphertext: CT("w"), p_last4: "whk1" });
  return t("int_endpoint_create_v1", PRIN, { p_connection_id: connId, p_scheme: scheme, p_event_types: events, p_tolerance_seconds: 300 });
};
const hookConn = async (provider?: string) => {
  const c = await liveConn({ kind: "webhook_out", provider });
  await t("int_cred_set_v1", PRIN, { p_connection_id: c.id, p_kind: "webhook_secret", p_ciphertext: CT("s"), p_last4: "sec1" });
  return c;
};
const sub = (connId: string, events: string[], fields: string[] = [], campus: string | null = null, url = "https://hooks.example.test/in") =>
  t("int_sub_create_v1", PRIN, { p_connection_id: connId, p_name: "Test subscription", p_target_url: url, p_event_types: events, p_payload_fields: fields, p_campus_id: campus });
const claim = async (worker = "w1", limit = 20) => (await svc("int_delivery_claim_v1", { p_worker: worker, p_limit: limit })) as Any[];
const finish = (d: Any, o: Record<string, unknown>) => svc("int_delivery_complete_v1", { p_tenant_id: A, p_delivery_id: d.id, p_worker: "w1", ...o });
const dueNow = (id: string) => db.query(`update public.int_deliveries set next_attempt_at = now() where id = '${id}'`);

describe("5, 7: rate limits and quotas", () => {
  it("the per-minute limit and the daily quota refuse atomically and say when to retry; refusals are counted", async () => {
    const c = await liveConn({ kind: "http_api", rate: 3, quota: 5 });
    await db.query(`delete from public.int_usage where connection_id = '${c.id}'`); // setup calls (the connection test) are counted too; start from zero
    const use = (cost = 1) => svc("int_consume_v1", { p_tenant_id: A, p_connection_id: c.id, p_cost: cost });
    expect((await use()).allowed).toBe(true); expect((await use(2)).allowed).toBe(true);
    const r = await use();
    expect(r).toMatchObject({ allowed: false, reason: "rate_limited", remaining_minute: 0 }); expect(r.retry_after_seconds).toBeGreaterThan(0);
    await db.query(`delete from public.int_usage where connection_id = '${c.id}' and period = 'm'`);
    expect((await use(2)).allowed).toBe(true); // day total now 5
    await db.query(`delete from public.int_usage where connection_id = '${c.id}' and period = 'm'`);
    expect(await use()).toMatchObject({ allowed: false, reason: "daily_quota_exceeded", remaining_day: 0 });
    const u = await t("int_usage_v1", PRIN, { p_days: 7 });
    const row = u.by_connection.find((x: Any) => x.connection_id === c.id);
    expect(row).toMatchObject({ calls: 5, throttled: 2, used_today: 5, daily_quota: 5, rate_per_minute: 3 });
  });
  it("an inactive connection is never allowed (unless it is being tested), and another school's id is unknown", async () => {
    const c = await t("int_conn_create_v1", PRIN, { p_provider_key: providerSeq(), p_kind: "http_api", p_owner_module: "M30", p_environment: "sandbox", p_label: "Idle connection" });
    expect(await svc("int_consume_v1", { p_tenant_id: A, p_connection_id: c.id })).toMatchObject({ allowed: false, reason: "connection_not_active" });
    expect((await svc("int_consume_v1", { p_tenant_id: A, p_connection_id: c.id, p_testing: true })).allowed).toBe(true);
    expect(await code(svc("int_consume_v1", { p_tenant_id: B, p_connection_id: c.id }))).toBe("P0404");
  });
});

describe("4, 3: inbound webhooks, replay and duplicates", () => {
  it("an endpoint reveals its runtime secret only to server code; a replayed provider event is counted, not processed twice", async () => {
    const c = await liveConn({ kind: "payment_gateway", provider: "inbound_probe" });
    const e = await ep(c.id, "razorpay", ["payment.captured", "payment.failed"]);
    const run = await svc("int_endpoint_runtime_v1", { p_endpoint_id: e.id });
    expect(run).toMatchObject({ tenant_id: A, scheme: "razorpay", endpoint_status: "active", connection_status: "active", environment: "sandbox" });
    expect(run.secret_ciphertext).toMatch(/^v2\./);
    const first = await svc("int_inbound_record_v1", { p_tenant_id: A, p_endpoint_id: e.id, p_provider_event_id: "evt_1", p_event_type: "payment.captured", p_payload: { amount: 100 } });
    expect(first.duplicate).toBe(false);
    for (let i = 0; i < 3; i++) expect((await svc("int_inbound_record_v1", { p_tenant_id: A, p_endpoint_id: e.id, p_provider_event_id: "evt_1", p_event_type: "payment.captured", p_payload: { amount: 100 } })).duplicate).toBe(true);
    expect(await q(`select 1 from public.int_inbound_events where endpoint_id = '${e.id}'`)).toHaveLength(1);
    expect((await q<{ duplicates: number }>(`select duplicates from public.int_inbound_events where endpoint_id = '${e.id}'`))[0]!.duplicates).toBe(3);
    expect(await q(`select 1 from public.domain_events where tenant_id = '${A}' and event_type = 'integration.inbound.received' and payload->>'inbound_id' = '${first.id}'`)).toHaveLength(1);
    expect(await svc("int_inbound_record_v1", { p_tenant_id: A, p_endpoint_id: e.id, p_provider_event_id: "evt_2", p_event_type: "refund.created", p_payload: {} })).toEqual({ ignored: true });
    expect(await code(svc("int_inbound_record_v1", { p_tenant_id: B, p_endpoint_id: e.id, p_provider_event_id: "evt_x", p_event_type: "payment.captured", p_payload: {} }))).toBe("P0404");
    const list = JSON.stringify(await t("int_inbound_list_v1", PRIN, { p: { connection_id: c.id } }));
    expect(list).toContain("evt_1"); expect(list).not.toContain("amount");
    await svc("int_inbound_mark_v1", { p_tenant_id: A, p_inbound_id: first.id, p_ok: true });
    await t("int_endpoint_status_v1", PRIN, { p_endpoint_id: e.id, p_action: "disable" });
    expect(await code(svc("int_inbound_record_v1", { p_tenant_id: A, p_endpoint_id: e.id, p_provider_event_id: "evt_3", p_event_type: "payment.captured", p_payload: {} }))).toBe("P0404");
  });
  it("rejected calls are counted and logged at most once a minute", async () => {
    const c = await liveConn({ kind: "payment_gateway", provider: "reject_probe" });
    const e = await ep(c.id, "hmac_sha256");
    for (let i = 0; i < 5; i++) await svc("int_inbound_reject_v1", { p_tenant_id: A, p_endpoint_id: e.id, p_reason: "bad_signature" });
    expect(await q(`select 1 from public.int_events where ref_id = '${e.id}' and action = 'webhook.rejected'`)).toHaveLength(1);
    const row = (await t("int_usage_v1", PRIN, { p_days: 1 })).by_connection.find((x: Any) => x.connection_id === c.id);
    expect(row.rejected).toBe(5);
  });
});

describe("6, 10: outbound deliveries, retry, dead letters, outages", () => {
  it("a subscription only carries the fields the administrator listed, only for matching events and campus, and never sensitive event families", async () => {
    const c = await hookConn();
    expect(await code(sub(c.id, ["iam.membership.status_changed"]))).toBe("22023");
    expect(await code(sub(c.id, ["dpdp.breach.opened"]))).toBe("22023");
    expect(await code(sub(c.id, ["integration.delivery.dead"]))).toBe("22023");
    expect(await code(sub(c.id, ["fee.payment.received"], ["pan_number"]))).toBe("22023");
    for (const bad of ["http://hooks.example.test/in", "https://127.0.0.1/in", "https://user:pw@hooks.example.test/in", "https://localhost/in", "https://10.0.0.5/in"]) expect(await code(sub(c.id, ["fee.payment.received"], [], null, bad))).toBe("22023");
    const s = await sub(c.id, ["fee.payment.received", "student.*"], ["amount", "receipt_no"], C.main);
    const other = await t("int_conn_create_v1", PRIN, { p_provider_key: providerSeq(), p_kind: "webhook_out", p_owner_module: "M30", p_environment: "sandbox", p_label: "No secret yet" });
    expect(await code(sub(other.id, ["fee.payment.received"]))).toBe("22023");
    await emit("fee.payment.received", { amount: 500, receipt_no: "R-1", payer_name: "Private Person", campus_id: C.main });
    await emit("fee.payment.received", { amount: 900, receipt_no: "R-2", campus_id: C.north });
    await emit("student.enrolled", { campus_id: C.main, name: "Never Sent" });
    await emit("attendance.absent_marked", { campus_id: C.main });
    await emit("iam.membership.changed", { campus_id: C.main });
    const r = await svc("int_ingest_events_v1", {});
    expect(r.deliveries_created).toBe(2);
    const d = await q<{ event_type: string; payload: Any }>(`select event_type, payload from public.int_deliveries where subscription_id = '${s.id}' order by created_at`);
    expect(d.map((x) => x.event_type).sort()).toEqual(["fee.payment.received", "student.enrolled"]);
    const fee = d.find((x) => x.event_type === "fee.payment.received")!;
    expect(fee.payload.data).toEqual({ amount: 500, receipt_no: "R-1" }); expect(JSON.stringify(d)).not.toContain("Private Person"); expect(JSON.stringify(d)).not.toContain("Never Sent");
    await svc("int_ingest_events_v1", {}); expect(await q(`select 1 from public.int_deliveries where subscription_id = '${s.id}'`)).toHaveLength(2);
    await t("int_sub_status_v1", PRIN, { p_subscription_id: s.id, p_action: "delete" });
  });
  it("a failing receiver is retried with back-off, becomes a dead letter after the limit, and can be requeued or discarded with a reason", async () => {
    const c = await hookConn(); const s = await sub(c.id, ["retry.probe"], ["n"]);
    await emit("retry.probe", { n: 1 }); await svc("int_ingest_events_v1", {});
    let [d] = await claim(); expect(d).toMatchObject({ attempt: 1, target_url: "https://hooks.example.test/in" }); expect(d.secret_ciphertext).toMatch(/^v2\./);
    expect(await claim()).toHaveLength(0);
    expect(await finish(d, { p_ok: false, p_status: 503, p_error: "unavailable", p_reachable: false })).toMatchObject({ status: "pending" });
    expect(await claim()).toHaveLength(0); // backing off
    for (let i = 2; i <= 6; i++) { await dueNow(d.id); [d] = await claim(); expect(d.attempt).toBe(i); const r = await finish(d, { p_ok: false, p_status: 503, p_error: "unavailable", p_reachable: false }); if (i === 6) expect(r.status).toBe("dead"); }
    expect(await q(`select 1 from public.domain_events where event_type = 'integration.delivery.dead' and payload->>'delivery_id' = '${d.id}'`)).toHaveLength(1);
    expect((await t("int_delivery_list_v1", PRIN, { p: { status: "dead" } })).map((x: Any) => x.id)).toContain(d.id);
    expect(JSON.stringify(await t("int_delivery_list_v1", PRIN, { p: {} }))).not.toContain("secret_ciphertext");
    expect(await code(t("int_delivery_requeue_v1", PRIN, { p_delivery_id: d.id, p_reason: "" }))).toBe("22023");
    await t("int_delivery_requeue_v1", PRIN, { p_delivery_id: d.id, p_reason: "receiver fixed" });
    [d] = await claim(); expect(d.attempt).toBe(1);
    expect(await finish(d, { p_ok: true, p_status: 200, p_reachable: true })).toEqual({ status: "delivered" });
    expect(await finish(d, { p_ok: true, p_status: 200 })).toMatchObject({ stale: true });
    expect(await code(t("int_delivery_discard_v1", PRIN, { p_delivery_id: d.id, p_reason: "not dead" }))).toBe("P0409");
    await t("int_sub_status_v1", PRIN, { p_subscription_id: s.id, p_action: "delete" });
  });
  it("a permanent refusal (a 4xx) is dead at once; a worker that vanishes loses its lease and the next worker retries", async () => {
    const c = await hookConn(); await sub(c.id, ["perm.probe", "lease.probe"], ["n"]);
    await emit("perm.probe", { n: 1 }); await emit("lease.probe", { n: 2 }); await svc("int_ingest_events_v1", {});
    const got = await claim("w1", 10); expect(got).toHaveLength(2);
    const perm = got.find((x) => x.event_type === "perm.probe")!, lost = got.find((x) => x.event_type === "lease.probe")!;
    expect(await finish(perm, { p_ok: false, p_status: 400, p_error: "bad request", p_permanent: true, p_reachable: true })).toEqual({ status: "dead" });
    expect(await claim("w2")).toHaveLength(0);
    await db.query(`update public.int_deliveries set lease_expires_at = now() - interval '1 minute' where id = '${lost.id}'`);
    const again = await claim("w2"); expect(again).toHaveLength(1); expect(again[0]).toMatchObject({ id: lost.id, attempt: 2 });
    expect(await svc("int_delivery_complete_v1", { p_tenant_id: A, p_delivery_id: lost.id, p_worker: "w1", p_ok: true, p_status: 200 })).toMatchObject({ stale: true });
    expect(await svc("int_delivery_complete_v1", { p_tenant_id: A, p_delivery_id: lost.id, p_worker: "w2", p_ok: true, p_status: 200 })).toEqual({ status: "delivered" });
  });
  it("three failed attempts mark the connection down once, open one incident and tell the administrators; the next success resolves it", async () => {
    const c = await hookConn(); await sub(c.id, ["outage.probe"], []);
    for (let i = 0; i < 3; i++) { await emit("outage.probe", {}); await svc("int_ingest_events_v1", {}); const [d] = await claim("w1", 1); await finish(d, { p_ok: false, p_status: 0, p_error: "timeout", p_reachable: false }); }
    const conn = await t("int_conn_get_v1", PRIN, { p_connection_id: c.id });
    expect(conn).toMatchObject({ health: "down", consecutive_failures: 3 }); expect(conn.open_incident.status).toBe("open");
    expect(await q(`select 1 from public.in_app_notifications where user_id = '${PRIN}' and title like 'An integration is down%'`)).not.toHaveLength(0);
    expect(await q(`select 1 from public.domain_events where event_type = 'integration.health.down' and payload->>'connection_id' = '${c.id}'`)).toHaveLength(1);
    const h = await t("int_health_v1", PRIN);
    expect(h.open_incidents.map((i: Any) => i.connection_id)).toContain(c.id);
    await svc("int_health_record_v1", { p_tenant_id: A, p_connection_id: c.id, p_ok: true, p_latency_ms: 30 });
    expect((await t("int_conn_get_v1", PRIN, { p_connection_id: c.id })).health).toBe("healthy");
    expect(await t("int_incident_list_v1", PRIN, { p: { connection_id: c.id } })).toEqual([expect.objectContaining({ status: "resolved" })]);
    expect(await q(`select 1 from public.domain_events where event_type = 'integration.health.recovered' and payload->>'connection_id' = '${c.id}'`)).toHaveLength(1);
  });
  it("a deactivated connection's pending deliveries are cancelled and a paused subscription holds its deliveries", async () => {
    const c = await hookConn(); const s = await sub(c.id, ["pause.probe"], []);
    await emit("pause.probe", {}); await svc("int_ingest_events_v1", {});
    await t("int_sub_status_v1", PRIN, { p_subscription_id: s.id, p_action: "pause" });
    expect(await claim("w1", 50)).toEqual(expect.not.arrayContaining([expect.objectContaining({ subscription_id: s.id })]));
    await t("int_conn_status_v1", PRIN, { p_connection_id: c.id, p_action: "deactivate", p_reason: "closing test" });
    expect((await q<{ status: string }>(`select status from public.int_deliveries where subscription_id = '${s.id}'`))[0]!.status).toBe("cancelled");
  });
  it("concurrent claimers never receive the same delivery twice", async () => {
    const c = await hookConn(); await sub(c.id, ["claim.probe"], []);
    for (let i = 0; i < 6; i++) await emit("claim.probe", { i });
    await svc("int_ingest_events_v1", {});
    const a = await claim("wa", 4), b = await claim("wb", 4);
    const ids = [...a, ...b].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length); expect(ids.length).toBe(6);
  });
});

describe("mappings, sync jobs, sweep, direct access", () => {
  it("mapping versions are immutable and numbered; bad rules are refused", async () => {
    const c = await liveConn({ kind: "http_api" });
    const rules = [{ from: "student.full_name", to: "name", transform: "trim" }, { from: "student.class", to: "grade", transform: "map", values: { "5": "V" } }];
    expect((await t("int_mapping_set_v1", PRIN, { p_connection_id: c.id, p_name: "student_out", p_direction: "outbound", p_rules: rules })).version).toBe(1);
    expect((await t("int_mapping_set_v1", PRIN, { p_connection_id: c.id, p_name: "student_out", p_direction: "outbound", p_rules: rules.slice(0, 1) })).version).toBe(2);
    expect((await t("int_mapping_list_v1", PRIN, { p_connection_id: c.id }))[0]).toMatchObject({ name: "student_out", version: 2 });
    await expect(db.query(`update public.int_mappings set rules = '[{"from":"a","to":"b"}]' where connection_id = '${c.id}'`)).rejects.toThrow();
    await expect(db.query(`delete from public.int_mappings where connection_id = '${c.id}'`)).rejects.toThrow();
    for (const bad of [[{ from: "a b", to: "x" }], [{ from: "a", to: "x", transform: "eval" }], [{ from: "a", to: "x", transform: "map" }], []]) expect(await code(t("int_mapping_set_v1", PRIN, { p_connection_id: c.id, p_name: "bad_one", p_direction: "inbound", p_rules: bad }))).toBe("22023");
  });
  it("sync jobs are claimed once, record their run and cursor, back off on failure, and stop after repeated failure", async () => {
    const c = await liveConn({ kind: "http_api" });
    const j = await t("int_sync_set_v1", PRIN, { p_connection_id: c.id, p_name: "pull_fees", p_resource: "fees.pull", p_direction: "pull", p_schedule_minutes: 15 });
    expect(await code(t("int_sync_set_v1", PRIN, { p_connection_id: c.id, p_name: "too_fast", p_resource: "fees.pull", p_direction: "pull", p_schedule_minutes: 1 }))).toBe("22023");
    expect(await svc("int_sync_claim_v1", { p_worker: "s1" })).toEqual([]);
    await t("int_sync_run_now_v1", PRIN, { p_job_id: j.id });
    const [run] = await svc("int_sync_claim_v1", { p_worker: "s1" }) as Any[];
    expect(run).toMatchObject({ job_id: j.id, resource: "fees.pull", attempt: 1 });
    expect(await svc("int_sync_claim_v1", { p_worker: "s2" })).toEqual([]);
    expect(await svc("int_sync_complete_v1", { p_tenant_id: A, p_run_id: run.run_id, p_worker: "s2", p_ok: true })).toMatchObject({ stale: true });
    expect(await svc("int_sync_complete_v1", { p_tenant_id: A, p_run_id: run.run_id, p_worker: "s1", p_ok: true, p_items: 12, p_cursor: { after: "x1" } })).toEqual({ status: "ok" });
    expect((await t("int_sync_list_v1", PRIN, { p_connection_id: c.id }))[0]).toMatchObject({ cursor: { after: "x1" }, last_run: { status: "ok", items: 12 } });
    let last = "";
    for (let i = 0; i < 5; i++) {
      await db.query(`update public.int_sync_jobs set next_run_at = now() where id = '${j.id}'`);
      const [r] = await svc("int_sync_claim_v1", { p_worker: "s1" }) as Any[];
      last = (await svc("int_sync_complete_v1", { p_tenant_id: A, p_run_id: r.run_id, p_worker: "s1", p_ok: false, p_error: "provider 500" })).status;
    }
    expect(last).toBe("dead");
    expect((await q<{ status: string }>(`select status from public.int_sync_jobs where id = '${j.id}'`))[0]!.status).toBe("paused");
    expect(await q(`select 1 from public.domain_events where event_type = 'integration.sync.dead'`)).not.toHaveLength(0);
    expect((await t("int_sync_runs_list_v1", PRIN, { p_job_id: j.id })).length).toBe(6);
    expect(await code(t("int_sync_runs_list_v1", U.pB, { p_job_id: j.id }, B))).toBe("P0404");
  });
  it("the sweep ends expired credentials (suspending the connection), keeps the audit log, and removes old counters", async () => {
    const c = await liveConn({ kind: "http_api" });
    await db.query(`update public.int_credentials set expires_at = now() - interval '1 minute' where connection_id = '${c.id}' and kind = 'api_key'`);
    expect((await svc("int_sweep_v1")).credentials_expired).toBeGreaterThanOrEqual(1);
    expect((await t("int_conn_get_v1", PRIN, { p_connection_id: c.id })).status).toBe("suspended");
    expect(await q(`select 1 from public.int_events where connection_id = '${c.id}' and action = 'credential.expired'`)).toHaveLength(1);
    await db.query(`insert into public.int_usage (tenant_id, connection_id, period, bucket, calls) values ('${A}', '${c.id}', 'm', now() - interval '5 days', 1)`);
    expect((await svc("int_sweep_v1")).usage_rows_purged).toBeGreaterThanOrEqual(1);
  });
  it("clients cannot read or write any integration table or run any integration function", async () => {
    const tables = ["int_connections", "int_credentials", "int_webhook_endpoints", "int_inbound_events", "int_subscriptions", "int_deliveries", "int_mappings", "int_sync_jobs", "int_sync_runs", "int_usage", "int_incidents", "int_events", "int_event_cursor"];
    for (const role of ["anon", "authenticated"] as const) {
      for (const tb of tables) expect(await as(db, { role, userId: PRIN }, () => denied(db.query(`select 1 from public.${tb} limit 1`)))).toBeTruthy();
      for (const fn of [`public.int_delivery_claim_v1('x', 5)`, `public.int_ingest_events_v1(5)`, `public.int_sweep_v1()`, `public.int_conn_list_v1('${A}', '${PRIN}', '{}')`, `public.int_credential_runtime_v1('${A}', '${PRIN}')`])
        expect(await as(db, { role, userId: PRIN }, () => denied(db.query(`select ${fn}`)))).toBeTruthy();
    }
    expect(MEM.pA).toBeTruthy();
  });
});
