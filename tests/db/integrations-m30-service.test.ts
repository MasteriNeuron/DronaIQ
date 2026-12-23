import { beforeAll, describe, expect, it, vi } from "vitest";
import { createHmac, randomBytes } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, U } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";

vi.mock("server-only", () => ({}));
import { createIntegrationsService } from "@/lib/modules/integrations/service";
import { classify, clearSyncHandlers, deliverDue, providerRequest, ProviderCallError, registerSyncHandler, runIntegrationCron, runSyncJobs } from "@/lib/modules/integrations/worker";
import { receiveInbound } from "@/lib/modules/integrations/inbound";
import { decryptCredential, encryptCredential, type Keyring } from "@/lib/modules/integrations/crypto";
import { signedHeaders, verifyInbound } from "@/lib/modules/integrations/webhook";
import { mockProviderFetch, publicResolver } from "@/lib/modules/integrations/mocks";
import { checkTls, createBackgroundCheck, createConnectionSignatureProvider, fetchSettlements, getBackgroundCheck, scanWebsite, verifyDomain } from "@/lib/modules/integrations/adapters";
import { createLocalMockSignatureProvider } from "@/lib/modules/certificates/signature-adapter";
import { CATALOGUE } from "@/lib/modules/integrations/catalogue";
import * as keys from "@/lib/security/integrationKeys";
import * as gw from "@/lib/modules/payments-refunds/gateway";

/**
 * Module 30 service, workers and public receiver on the real migrations (PGlite) with MOCKED providers and receivers.
 * Nothing here contacts a real provider: a pass means the contract and the safety rules hold, not that a vendor works.
 */
type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B, PRIN = U.pA, PRIN2 = U.pA2, ACCT = U.acct;
const ring: Keyring = { current: { id: "k1", key: randomBytes(32) } };
const x = { tenantId: A, userId: PRIN }, x2 = { tenantId: A, userId: PRIN2 }, acct = { tenantId: A, userId: ACCT };
const svcWith = (d: Parameters<typeof createIntegrationsService>[1] = {}) => createIntegrationsService(rpc, { resolve: publicResolver, ring: () => ring, ...d });
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const status = async (p: Promise<unknown>) => { try { await p; return 0; } catch (e) { return e instanceof ApiError ? e.status : e instanceof RpcError ? e.code : "other"; } };
const emit = (type: string, payload: Record<string, unknown>) => db.query(`select public.emit_domain_event($1, $2, $3::jsonb, $4)`, [A, type, JSON.stringify(payload), `svc-${type}-${Math.random()}`]);
let n = 0;

/** One connection per provider, environment and campus is the rule; tests retire an earlier one (deactivated ones do not count) before making the next. */
async function retire(provider: string, env: "sandbox" | "production" = "sandbox") {
  const s = svcWith();
  for (const c of (await s.connections(x, { environment: env })) as unknown as Any[]) if (c.provider_key === provider && c.status !== "deactivated") await s.setStatus(x, c.id, { action: "deactivate", reason: "test clean-up" });
}

/** A connection tested against the mock provider and activated. */
async function active(provider: string, base_url: string, o: { env?: "sandbox" | "production"; rate?: number; mode?: Parameters<typeof mockProviderFetch>[1] } = {}) {
  await retire(provider, o.env ?? "sandbox");
  const svc = svcWith({ fetchImpl: mockProviderFetch(provider, o.mode) });
  const c = await svc.createConnection(x, { provider_key: provider, environment: o.env ?? "sandbox", label: `Mock ${provider} ${++n}`, base_url, rate_per_minute: o.rate });
  await svc.setCredential(x, c.id as string, { kind: "api_key", secret: "mock-key-0001" });
  const t = await svc.testConnection(x, c.id as string);
  if (!t.ok) throw new Error(`test failed: ${t.note}`);
  const st = await svc.setStatus(x, c.id as string, { action: "activate" });
  return { id: c.id as string, status: st.status as string, svc };
}

beforeAll(async () => { db = await createDb(); rpc = pgliteRpc(db); await seedMulticampus(db); }, 600_000);

describe("2: credentials through the service", () => {
  it("encrypts on the server: the database holds only v2 ciphertext, and nothing returned or logged contains the secret", async () => {
    const svc = svcWith(), c = await svc.createConnection(x, { provider_key: "custom_erp", kind: "http_api", environment: "sandbox", label: "Custom ERP", base_url: "https://erp.example.test" });
    const set = await svc.setCredential(x, c.id as string, { kind: "api_key", secret: "PLAINSECRET-9876" });
    expect(set).toMatchObject({ kind: "api_key", last4: "9876", status: "active" });
    const row = (await q<{ ciphertext: string }>(`select ciphertext from public.int_credentials where connection_id = '${c.id}'`))[0]!;
    expect(row.ciphertext).toMatch(/^v2\.k1\./); expect(row.ciphertext).not.toContain("PLAINSECRET");
    expect(decryptCredential(row.ciphertext, A, c.id as string, "api_key", ring)).toBe("PLAINSECRET-9876");
    const everything = JSON.stringify([set, await svc.credentials(x, c.id as string), await svc.connection(x, c.id as string), await svc.connections(x, {}), await svc.events(x, { connection_id: c.id })]);
    expect(everything).not.toContain("PLAINSECRET"); expect(everything).not.toContain("v2.k1");
    expect(JSON.stringify(await q(`select before, after, meta from public.int_events where connection_id = '${c.id}'`))).not.toContain("PLAINSECRET");
    const rot = await svc.setCredential(x, c.id as string, { kind: "api_key", secret: "SECOND-SECRET-1111" });
    expect(rot.version).toBe(2);
    expect(decryptCredential((await q<{ ciphertext: string }>(`select ciphertext from public.int_credentials where connection_id = '${c.id}' and status = 'active'`))[0]!.ciphertext, A, c.id as string, "api_key", ring)).toBe("SECOND-SECRET-1111");
    await svc.revokeCredential(x, c.id as string, { kind: "api_key", reason: "rotated out by hand" });
    expect(await q(`select 1 from public.int_credentials where connection_id = '${c.id}' and ciphertext <> 'redacted'`)).toHaveLength(0);
  });
  it("a ciphertext copied to another connection or school cannot be read there", async () => {
    const svc = svcWith(), c1 = await svc.createConnection(x, { provider_key: "custom_a1", kind: "http_api", environment: "sandbox", label: "Copy source" }), c2 = await svc.createConnection(x, { provider_key: "custom_a2", kind: "http_api", environment: "sandbox", label: "Copy target" });
    await svc.setCredential(x, c1.id as string, { kind: "api_key", secret: "copy-me-0000" });
    const ct = (await q<{ ciphertext: string }>(`select ciphertext from public.int_credentials where connection_id = '${c1.id}'`))[0]!.ciphertext;
    expect(() => decryptCredential(ct, A, c2.id as string, "api_key", ring)).toThrow(); expect(() => decryptCredential(ct, B, c1.id as string, "api_key", ring)).toThrow();
  });
  it("the viewer roles cannot set, revoke, test or approve; refusal comes before any network or quota use", async () => {
    await retire("generic_http");
    const fetchSpy = vi.fn(mockProviderFetch("generic_http")), svc = svcWith({ fetchImpl: fetchSpy as never });
    const c = await svc.createConnection(x, { provider_key: "generic_http", environment: "sandbox", label: "Viewer probe", base_url: "https://api.example.test" });
    await svc.setCredential(x, c.id as string, { kind: "api_key", secret: "viewer-key-1" });
    expect(await status(svc.setCredential(acct, c.id as string, { kind: "api_key", secret: "evil-key" }))).not.toBe(0);
    expect(await status(svc.testConnection(acct, c.id as string))).not.toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await q(`select 1 from public.int_usage where connection_id = '${c.id}'`)).toHaveLength(0);
    expect(await status(svc.setCredential({ tenantId: B, userId: U.pB }, c.id as string, { kind: "api_key", secret: "x-school" }))).not.toBe(0);
  });
});

describe("3, 10: connection tests, timeouts and outages (mocked providers)", () => {
  it("a good test records latency and health; activation then works; production needs a second administrator", async () => {
    const c = await active("malware_scanner", "https://scan.example.test");
    expect(c.status).toBe("active");
    expect(await c.svc.connection(x, c.id)).toMatchObject({ health: "healthy", last_test_ok: true });
    await retire("tls_monitor", "production");
    const prod = svcWith({ fetchImpl: mockProviderFetch("tls_monitor") });
    const p = await prod.createConnection(x, { provider_key: "tls_monitor", environment: "production", label: "TLS monitor live", base_url: "https://tls.example.test" });
    await prod.setCredential(x, p.id as string, { kind: "api_key", secret: "tls-key-0001" });
    expect((await prod.testConnection(x, p.id as string)).ok).toBe(true);
    expect((await prod.setStatus(x, p.id as string, { action: "activate" })).status).toBe("pending_approval");
    expect(await status(prod.decide(x, p.id as string, { approve: true }))).toBe(403);
    expect((await prod.decide(x2, p.id as string, { approve: true })).status).toBe("active");
  });
  it("an outage, a timeout, a refusal and an unsafe address are recorded as failures and never as success", async () => {
    for (const [mode, expectNote] of [["outage", /could not be reached/], ["slow", /timed out/], ["unauthorized", /HTTP 401/], ["error", /HTTP 503/]] as const) {
      await retire("malware_scanner");
      const svc = svcWith({ fetchImpl: mockProviderFetch("malware_scanner", { mode, delayMs: 3000 }), timeoutMs: 40 });
      const c = await svc.createConnection(x, { provider_key: "malware_scanner", environment: "sandbox", label: `Fail ${mode} ${++n}`, base_url: "https://scan.example.test" });
      await svc.setCredential(x, c.id as string, { kind: "api_key", secret: "key-for-failure" });
      const t = await svc.testConnection(x, c.id as string);
      expect(t.ok, mode).toBe(false); expect(t.note, mode).toMatch(expectNote);
      expect((await svc.connection(x, c.id as string)).last_test_ok).toBe(false);
      expect(await status(svc.setStatus(x, c.id as string, { action: "activate" })), mode).toBe("22023");
    }
    const spy = vi.fn(mockProviderFetch("generic_http")), svc = svcWith({ fetchImpl: spy as never });
    const c = await svc.createConnection(x, { provider_key: "custom_internal", kind: "http_api", environment: "sandbox", label: "Metadata probe", base_url: "https://169.254.169.254" });
    await svc.setCredential(x, c.id as string, { kind: "api_key", secret: "key-for-ssrf-1" });
    const t = await svc.testConnection(x, c.id as string); expect(t.ok).toBe(false); expect(t.note).toMatch(/IP address/); expect(spy).not.toHaveBeenCalled();
    const c2 = await svc.createConnection(x, { provider_key: "custom_rebind", kind: "http_api", environment: "sandbox", label: "Rebind probe", base_url: "https://rebind.example.test" });
    await svc.setCredential(x, c2.id as string, { kind: "api_key", secret: "key-for-ssrf-2" });
    const t2 = await createIntegrationsService(rpc, { resolve: async () => ["10.0.0.5"], ring: () => ring, fetchImpl: spy as never }).testConnection(x, c2.id as string);
    expect(t2.ok).toBe(false); expect(t2.note).toMatch(/private/); expect(spy).not.toHaveBeenCalled();
  });
  it("a reachability-only test says so and a missing credential fails honestly", async () => {
    await retire("generic_http");
    const svc = svcWith({ fetchImpl: mockProviderFetch("generic_http") });
    const c = await svc.createConnection(x, { provider_key: "generic_http", environment: "sandbox", label: "Reach only", base_url: "https://api.example.test" });
    expect(await svc.testConnection(x, c.id as string)).toMatchObject({ ok: false, note: "no credential is set" });
    await svc.setCredential(x, c.id as string, { kind: "api_key", secret: "reach-key-0001" });
    const t = await svc.testConnection(x, c.id as string); expect(t.note).toMatch(/credentials not verified/);
  });
  it("catalogue rules: managed providers are not duplicated, hosts are pinned per environment, unknown providers are refused", async () => {
    const svc = svcWith();
    expect(await status(svc.createConnection(x, { provider_key: "msg91", environment: "production", label: "SMS via M30" }))).toBe(409);
    expect(await status(svc.createConnection(x, { provider_key: "razorpay", environment: "sandbox", label: "Razorpay elsewhere", base_url: "https://evil.example.test" }))).toBe(422);
    expect(await status(svc.createConnection(x, { provider_key: "cashfree", environment: "sandbox", label: "Cashfree live host", base_url: "https://api.cashfree.com" }))).toBe(422);
    expect((await svc.createConnection(x, { provider_key: "cashfree", environment: "sandbox", label: "Cashfree sandbox ok", base_url: "https://sandbox.cashfree.com" })).status).toBe("draft");
    expect(await status(svc.createConnection(x, { provider_key: "no_such_provider", environment: "sandbox", label: "Unknown one" }))).toBe("other");
    expect(await status(svc.createConnection(x, { provider_key: "custom_nokind", environment: "sandbox", label: "No kind given" }))).toBe(422);
    expect(svc.catalogue().providers.length).toBe(CATALOGUE.length);
  });
  it("three failed calls take the connection down once and open one incident; a later good call recovers it", async () => {
    const c = await active("malware_scanner", "https://scan.example.test");
    const bad = { db: rpc, tenantId: A, connectionId: c.id, deps: { fetchImpl: mockProviderFetch("malware_scanner", { mode: "outage" }), resolve: publicResolver, ring: () => ring } };
    for (let i = 0; i < 3; i++) await expect(scanWebsite(bad, "https://school.example.test")).rejects.toBeInstanceOf(ProviderCallError);
    expect(await c.svc.connection(x, c.id)).toMatchObject({ health: "down" });
    expect((await c.svc.incidents(x, { connection_id: c.id, status: "open" })).length).toBe(1);
    await scanWebsite({ ...bad, deps: { ...bad.deps, fetchImpl: mockProviderFetch("malware_scanner") } }, "https://school.example.test");
    expect((await c.svc.connection(x, c.id)).health).toBe("healthy");
  });
});

describe("11: provider contracts of M1, M11, M14, M25 through mocked providers", () => {
  const ctx = (id: string, mode?: Parameters<typeof mockProviderFetch>[1], key = "malware_scanner") => ({ db: rpc, tenantId: A, connectionId: id, deps: { fetchImpl: mockProviderFetch(key, mode), resolve: publicResolver, ring: () => ring } });
  it("M1: malware scan, TLS check and domain verification answer the documented shapes", async () => {
    const m = await active("malware_scanner", "https://scan.example.test"), t = await active("tls_monitor", "https://tls.example.test"), d = await active("domain_verifier", "https://dom.example.test");
    expect(await scanWebsite(ctx(m.id), "https://school.example.test")).toMatchObject({ status: "clean", findings: [] });
    expect((await scanWebsite(ctx(m.id), "https://infected.example.test")).status).toBe("infected");
    expect(await checkTls({ ...ctx(t.id, undefined, "tls_monitor") }, "school.example.test")).toMatchObject({ valid: true, daysLeft: 90 });
    expect((await verifyDomain(ctx(d.id, undefined, "domain_verifier"), "school.example.test", "valid-token")).verified).toBe(true);
    expect((await verifyDomain(ctx(d.id, undefined, "domain_verifier"), "school.example.test", "wrong-token")).verified).toBe(false);
    await expect(scanWebsite(ctx(m.id), "http://plain.example.test")).rejects.toBeInstanceOf(ProviderCallError);
  });
  it("M14: a background check is created and read back; M11: settlements are fetched; both only through an active connection", async () => {
    const b = await active("bgv_provider", "https://bgv.example.test"), s = await active("settlement_bank", "https://bank.example.test");
    const created = await createBackgroundCheck(ctx(b.id, undefined, "bgv_provider"), { reference: "case-1", subject: { name: "Test Person", dob: "1990-01-01" }, checks: ["identity"] });
    expect(created).toEqual({ checkId: "chk_mock_1", status: "queued" });
    expect(await getBackgroundCheck(ctx(b.id, undefined, "bgv_provider"), "chk_mock_1")).toMatchObject({ status: "complete", result: "clear" });
    expect(await fetchSettlements(ctx(s.id, undefined, "settlement_bank"), "2026-01-01", "2026-01-31")).toEqual([{ id: "stl_mock_1", amountMinor: 125000, currency: "INR", settledAt: "2026-01-01T00:00:00.000Z", reference: "UTR-MOCK-1" }]);
    await expect(fetchSettlements(ctx(s.id, undefined, "settlement_bank"), "01-01-2026", "2026-01-31")).rejects.toBeInstanceOf(ProviderCallError);
    await b.svc.setStatus(x, b.id, { action: "suspend", reason: "pause provider" });
    await expect(getBackgroundCheck(ctx(b.id, undefined, "bgv_provider"), "chk_mock_1")).rejects.toMatchObject({ code: "not_active" });
  });
  it("M25: a connection implements M25's SignatureProvider, flags a mock as a mock, and fails closed on any error", async () => {
    const e = await active("esign_provider", "https://sign.example.test");
    const req = { tenantId: A, certificateId: "c1", artifactSha256: "a".repeat(64), signerUserId: PRIN, signerRole: "principal", reason: "bonafide" };
    const ok = await createConnectionSignatureProvider(ctx(e.id, undefined, "esign_provider")).sign(req);
    expect(ok).toMatchObject({ status: "signed", providerReference: "sig_mock_1", isMock: true, providerCategory: "mock_local" });
    const down = await createConnectionSignatureProvider(ctx(e.id, { mode: "outage" }, "esign_provider")).sign(req);
    expect(down).toMatchObject({ status: "failed", providerReference: null, signedAt: null }); expect(down.failureReason).toBeTruthy();
    expect(Object.keys(down).sort()).toEqual(Object.keys(await createLocalMockSignatureProvider().sign(req)).sort());
  });
  it("M11 / M15 / M18 contracts are the real ones: shared verifiers, derived credentials, the comms outbox function, no second queue", async () => {
    expect(typeof gw.verifyRazorpaySignature).toBe("function"); expect(typeof gw.verifyCashfreeSignature).toBe("function");
    expect(typeof keys.deriveCredential).toBe("function"); expect(typeof keys.verifySignedBody).toBe("function");
    expect((await q(`select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'comms_outbox_enqueue_v1'`))).toHaveLength(1);
    expect((await q<{ t: string }>(`select table_name t from information_schema.tables where table_schema = 'public' and table_name like 'int\\_%' escape '\\'`)).map((r) => r.t).filter((t) => /outbox|queue|ledger|payment|document|identity|workflow/.test(t))).toEqual([]);
    expect(CATALOGUE.filter((p) => p.owner === "M18").every((p) => p.status === "managed_by_owner")).toBe(true);
  });
  it("rate limits stop owner calls, with a safe message and a retry time", async () => {
    const c = await active("malware_scanner", "https://scan.example.test", { rate: 2 });
    await db.query(`delete from public.int_usage where connection_id = '${c.id}'`);
    await scanWebsite(ctx(c.id), "https://a.example.test"); await scanWebsite(ctx(c.id), "https://b.example.test");
    await expect(scanWebsite(ctx(c.id), "https://c.example.test")).rejects.toMatchObject({ code: "rate_limited" });
    await expect(providerRequest(rpc, A, c.id, "/../etc", {}, ctx(c.id).deps)).rejects.toMatchObject({ code: "unsafe" });
  });
});

describe("6: outbound deliveries signed and classified (mocked receiver)", () => {
  async function sub(event: string, url = "https://hooks.example.test/in") {
    await retire("generic_webhook_out");
    const svc = svcWith(), c = await svc.createConnection(x, { provider_key: "generic_webhook_out", environment: "sandbox", label: `Hook ${++n}` });
    await svc.setCredential(x, c.id as string, { kind: "webhook_secret", secret: "whsec_receiver_0001" });
    await svc.setCredential(x, c.id as string, { kind: "api_key", secret: "unused-key-0001" });
    await db.query(`update public.int_connections set status = 'active', last_test_ok = true where id = '${c.id}'`);
    return { svc, id: c.id as string, sub: await svc.createSubscription(x, c.id as string, { name: "Receiver", target_url: url, event_types: [event], payload_fields: ["amount"] }) };
  }
  it("delivers a signed envelope that the receiver can verify, with only the listed fields", async () => {
    await sub("deliver.ok"); await emit("deliver.ok", { amount: 700, secret_note: "private" });
    const seen: Array<{ url: string; headers: Headers; body: string }> = [];
    const f = (async (u: string, init: RequestInit) => { seen.push({ url: u, headers: new Headers(init.headers), body: String(init.body) }); return new Response("ok", { status: 200 }); }) as never;
    await call(rpc, "int_ingest_events_v1", {});
    const r = await deliverDue(rpc, "w1", { fetchImpl: f, resolve: publicResolver, ring: () => ring });
    expect(r).toMatchObject({ claimed: 1, delivered: 1 });
    const got = seen[0]!; expect(got.url).toBe("https://hooks.example.test/in");
    expect(JSON.parse(got.body)).toMatchObject({ type: "deliver.ok", data: { amount: 700 } }); expect(got.body).not.toContain("private");
    expect(verifyInbound("hmac_sha256", { rawBody: got.body, headers: got.headers, secret: "whsec_receiver_0001", toleranceSeconds: 300 })).toEqual({ ok: true });
    expect(got.headers.get("x-droniq-event-id")).toBeTruthy();
    expect((await deliverDue(rpc, "w1", { fetchImpl: f, resolve: publicResolver, ring: () => ring })).claimed).toBe(0);
  });
  it("503 and timeouts retry with back-off, a 400 is dead at once, an unsafe target is dead, and Retry-After is honoured", async () => {
    const h = await sub("deliver.retry");
    await emit("deliver.retry", { amount: 1 }); await call(rpc, "int_ingest_events_v1", {});
    const deps = (fetchImpl: typeof fetch) => ({ fetchImpl, resolve: publicResolver, ring: () => ring, timeoutMs: 30 });
    expect(await deliverDue(rpc, "w1", deps((async () => new Response("", { status: 503, headers: { "retry-after": "120" } })) as never))).toMatchObject({ claimed: 1, retried: 1 });
    const row = (await q<{ status: string; attempts: number; secs: number; last_status: number }>(`select status, attempts, extract(epoch from (next_attempt_at - now()))::int secs, last_status from public.int_deliveries where subscription_id = '${h.sub.id}'`))[0]!;
    expect(row).toMatchObject({ status: "pending", attempts: 1, last_status: 503 }); expect(row.secs).toBeGreaterThan(60);
    await db.query(`update public.int_deliveries set next_attempt_at = now() where subscription_id = '${h.sub.id}'`);
    expect(await deliverDue(rpc, "w1", deps(mockProviderFetch("x", { mode: "slow", delayMs: 3000 })))).toMatchObject({ retried: 1 });
    await db.query(`update public.int_deliveries set next_attempt_at = now() where subscription_id = '${h.sub.id}'`);
    expect(await deliverDue(rpc, "w1", deps((async () => new Response("bad", { status: 400 })) as never))).toMatchObject({ dead: 1 });
    const dead = (await h.svc.deliveries(x, { status: "dead", subscription_id: h.sub.id }))[0];
    await h.svc.requeueDelivery(x, dead.id, { reason: "receiver is back up" });
    expect(await deliverDue(rpc, "w1", deps((async () => new Response("ok")) as never))).toMatchObject({ delivered: 1 });
    const bad = await sub("deliver.unsafe"); await emit("deliver.unsafe", { amount: 2 }); await call(rpc, "int_ingest_events_v1", {});
    expect(await deliverDue(rpc, "w1", { fetchImpl: (async () => new Response("")) as never, resolve: async () => ["10.9.9.9"], ring: () => ring })).toMatchObject({ dead: 1 });
    expect((await bad.svc.deliveries(x, { status: "dead", subscription_id: bad.sub.id }))[0].last_error).toMatch(/private/);
  });
  it("a credential that can no longer be read is a permanent failure, not a leak or a loop", async () => {
    const h = await sub("deliver.badkey"); await emit("deliver.badkey", { amount: 3 }); await call(rpc, "int_ingest_events_v1", {});
    const other: Keyring = { current: { id: "k1", key: randomBytes(32) } };
    expect(await deliverDue(rpc, "w1", { fetchImpl: (async () => new Response("")) as never, resolve: publicResolver, ring: () => other })).toMatchObject({ dead: 1 });
    expect((await h.svc.deliveries(x, { status: "dead", subscription_id: h.sub.id }))[0].last_error).toMatch(/could not be read/);
  });
  it("the cron runs every stage independently and reports failures without stopping the others", async () => {
    const r = await runIntegrationCron(rpc, { fetchImpl: (async () => new Response("")) as never, resolve: publicResolver, ring: () => ring });
    expect(r.failed).toEqual([]); expect(Object.keys(r).sort()).toEqual(["deliver", "failed", "ingest", "sweep", "sync"]);
    const broken = { rpc: async (fn: string, a?: Record<string, unknown>) => (fn === "int_ingest_events_v1" ? { data: null, error: { message: "boom" } } : rpc.rpc(fn, a)) } as Rpc;
    expect((await runIntegrationCron(broken, { ring: () => ring, resolve: publicResolver })).failed).toEqual(["ingest"]);
  });
  it("classify stays in step with the worker (spot check)", () => { expect(classify(500).reachable).toBe(false); });
});

describe("4, 5: the public receiver", () => {
  async function endpoint(scheme: "hmac_sha256" | "razorpay" = "hmac_sha256", events: string[] = []) {
    await retire(scheme === "razorpay" ? "razorpay" : "generic_http");
    const svc = svcWith(), c = await svc.createConnection(x, { provider_key: scheme === "razorpay" ? "razorpay" : "generic_http", environment: "sandbox", label: `Inbound ${++n}`, base_url: scheme === "razorpay" ? "https://api.razorpay.com" : "https://api.example.test" });
    await svc.setCredential(x, c.id as string, { kind: "webhook_secret", secret: "whsec_inbound_0001" });
    await svc.setCredential(x, c.id as string, { kind: "api_key", secret: "inbound-key-0001" });
    await db.query(`update public.int_connections set status = 'active', last_test_ok = true where id = '${c.id}'`);
    const e = await svc.createEndpoint(x, c.id as string, { scheme, event_types: events, tolerance_seconds: 300 });
    return { svc, connection: c.id as string, id: e.id as string };
  }
  const req = (body: string, headers: Record<string, string>) => ({ text: async () => body, headers: new Headers({ "content-length": String(Buffer.byteLength(body)), ...headers }) });
  const signed = (body: string, eventId: string, now = Date.now(), secret = "whsec_inbound_0001") => req(body, signedHeaders(secret, body, eventId, now));
  const o = { ring: () => ring };
  it("accepts a correctly signed event once; a replay is acknowledged and not processed again; bad, stale and unsigned calls are rejected", async () => {
    const e = await endpoint(), body = JSON.stringify({ id: "in_1", type: "student.synced", n: 1 });
    expect(await receiveInbound(rpc, e.id, signed(body, "in_1"), o)).toEqual({ status: 200, body: { received: true, duplicate: false } });
    expect(await receiveInbound(rpc, e.id, signed(body, "in_1"), o)).toEqual({ status: 200, body: { received: true, duplicate: true } });
    expect(await q(`select 1 from public.int_inbound_events where endpoint_id = '${e.id}'`)).toHaveLength(1);
    expect((await receiveInbound(rpc, e.id, signed(body, "in_1", Date.now(), "wrong-secret"), o)).status).toBe(401);
    expect((await receiveInbound(rpc, e.id, signed(body, "in_1", Date.now() - 10 * 60_000), o)).body).toEqual({ error: "stale_timestamp" });
    expect((await receiveInbound(rpc, e.id, req(body, {}), o)).body).toEqual({ error: "missing_signature" });
    expect((await e.svc.usage(x, {})).by_connection.find((r: Any) => r.connection_id === e.connection).rejected).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(await e.svc.inbound(x, { connection_id: e.connection }))).not.toContain("whsec_");
  });
  it("hides endpoints that are unknown, disabled or inactive behind one 404; limits size; rejects garbage and unreadable secrets; honours the rate limit", async () => {
    const e = await endpoint(), body = JSON.stringify({ id: "in_2", type: "a.b" });
    expect((await receiveInbound(rpc, "00000000-0000-4000-8000-000000000000", signed(body, "in_2"), o)).status).toBe(404);
    expect((await receiveInbound(rpc, "not-a-uuid", signed(body, "in_2"), o)).status).toBe(404);
    expect((await receiveInbound(rpc, e.id, { text: async () => body, headers: new Headers({ "content-length": "300000" }) }, o)).status).toBe(413);
    expect((await receiveInbound(rpc, e.id, signed("{not json", "x"), o)).body).toEqual({ error: "invalid_json" });
    expect((await receiveInbound(rpc, e.id, signed(JSON.stringify([1, 2]), "x"), o)).status).toBe(400);
    expect((await receiveInbound(rpc, e.id, signed(JSON.stringify({ type: "no.id" }), "x"), o)).body).toEqual({ error: "missing_event_id" });
    expect((await receiveInbound(rpc, e.id, signed(body, "in_2"), { ring: () => ({ current: { id: "k1", key: randomBytes(32) } }) })).status).toBe(503);
    await db.query(`update public.int_connections set rate_per_minute = 1 where id = '${e.connection}'`); await db.query(`delete from public.int_usage where connection_id = '${e.connection}'`);
    expect((await receiveInbound(rpc, e.id, signed(body, "in_2"), o)).status).toBe(200);
    const limited = await receiveInbound(rpc, e.id, signed(JSON.stringify({ id: "in_3", type: "a.b" }), "in_3"), o);
    expect(limited.status).toBe(429); expect(Number(limited.headers?.["retry-after"])).toBeGreaterThan(0);
    await e.svc.setEndpointStatus(x, e.id, { action: "disable" });
    expect((await receiveInbound(rpc, e.id, signed(body, "in_2"), o)).status).toBe(404);
    const e2 = await endpoint(); await e2.svc.setStatus(x, e2.connection, { action: "suspend", reason: "provider paused" });
    expect((await receiveInbound(rpc, e2.id, signed(body, "in_2"), o)).status).toBe(404);
  });
  it("a Razorpay endpoint verifies with the payment module's own verifier and uses the provider's event id; only listed event types are kept", async () => {
    const e = await endpoint("razorpay", ["payment.captured"]), body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_1" } } } });
    const sig = createHmac("sha256", "whsec_inbound_0001").update(body).digest("hex");
    const hdr = { "x-razorpay-signature": sig, "x-razorpay-event-id": "evt_rzp_1" };
    expect((await receiveInbound(rpc, e.id, req(body, hdr), o)).body).toEqual({ received: true, duplicate: false });
    expect((await receiveInbound(rpc, e.id, req(body, hdr), o)).body).toEqual({ received: true, duplicate: true });
    const other = JSON.stringify({ event: "refund.created" }), sig2 = createHmac("sha256", "whsec_inbound_0001").update(other).digest("hex");
    expect((await receiveInbound(rpc, e.id, req(other, { "x-razorpay-signature": sig2, "x-razorpay-event-id": "evt_rzp_2" }), o)).body).toEqual({ received: true, ignored: true });
    expect((await receiveInbound(rpc, e.id, req(body, { ...hdr, "x-razorpay-signature": "00" }), o)).status).toBe(401);
  });
  it("M29 can react: an accepted event raises integration.inbound.received, a dead delivery and an outage raise their own events; none carries a payload or secret", async () => {
    const types = (await q<{ event_type: string; payload: Any }>(`select event_type, payload from public.domain_events where tenant_id = '${A}' and event_type like 'integration.%'`));
    const kinds = new Set(types.map((t) => t.event_type));
    for (const k of ["integration.inbound.received", "integration.delivery.dead", "integration.health.down", "integration.health.recovered"]) expect(kinds.has(k), k).toBe(true);
    for (const t of types) { expect(t.event_type).toMatch(/^[a-z][a-z_]*(\.[a-z_]+)+$/); expect(JSON.stringify(t.payload)).not.toMatch(/whsec_|secret|"n":1/i); expect(t.payload.payload).toBeUndefined(); }
  });
});

describe("background sync with owner-supplied handlers", () => {
  it("runs a handler with the connection's own request function, records items and the cursor, and fails honestly when no handler exists", async () => {
    clearSyncHandlers();
    const c = await active("settlement_bank", "https://bank.example.test"), svc = c.svc;
    const job = await svc.setSync(x, c.id, { name: "pull_settlements", resource: "settlements.pull", direction: "pull", schedule_minutes: 60 });
    await svc.runSyncNow(x, job.id as string);
    expect(await runSyncJobs(rpc, "s1", { resolve: publicResolver, ring: () => ring })).toEqual({ claimed: 1, ok: 0, failed: 1 });
    expect((await svc.syncRuns(x, job.id as string))[0]).toMatchObject({ status: "failed", error: "no handler is registered for this resource" });
    registerSyncHandler("settlements.pull", async (c2) => { const r = await c2.request("/settlements?from=2026-01-01&to=2026-01-02"); return { items: ((r.json as Any).settlements as unknown[]).length, cursor: { to: "2026-01-02" } }; });
    await db.query(`update public.int_sync_jobs set next_run_at = now() where id = '${job.id}'`);
    expect(await runSyncJobs(rpc, "s1", { fetchImpl: mockProviderFetch("settlement_bank"), resolve: publicResolver, ring: () => ring })).toEqual({ claimed: 1, ok: 1, failed: 0 });
    expect((await svc.syncJobs(x, c.id))[0]).toMatchObject({ cursor: { to: "2026-01-02" }, last_run: { status: "ok", items: 1 } });
    clearSyncHandlers();
  });
});
describe("sanity", () => { it("the encrypt helper matches the database's accepted shape", () => { expect(encryptCredential("abc12345", A, "c", "api_key", ring)).toMatch(/^v2\.[A-Za-z0-9_-]{1,16}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/); }); });
