import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, TB, U, seedLib, type Exec } from "./lib-fixture";

/**
 * Module 30 on real PostgreSQL with separate connections: the whole migration chain replays, every integration table is locked down,
 * and racing callers end in one consistent state: the rate limit and quota never let one call too many through, a delivery is
 * claimed by exactly one worker, an event is recorded once however many times it is replayed at once, a connection decision happens
 * once, and a credential rotation leaves exactly one active version. Synthetic data only; a local disposable server only.
 * No provider is contacted; ciphertexts here are placeholders in the required shape.
 */
const PRIN = U.principal, PRIN2 = U.principal2;
const ok = (r: PromiseSettledResult<unknown>) => r.status === "fulfilled";
const TABLES = ["int_connections", "int_credentials", "int_webhook_endpoints", "int_inbound_events", "int_subscriptions", "int_deliveries", "int_mappings", "int_sync_jobs", "int_sync_runs", "int_usage", "int_incidents", "int_events", "int_event_cursor"];
let seq = 0;
const ct = () => `v2.k1.iv${++seq}.tag${seq}.ct${seq}`;

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); await seedLib(first);
  const conns = await Promise.all(Array.from({ length: 8 }, mk));
  const one = async <T = Record<string, unknown>>(x: Exec, sql: string, p: unknown[] = []) => (await x.q<T>(sql, p))[0]!;
  const j = async (x: Exec, sql: string, p: unknown[] = []) => (await one<{ r: Record<string, any> }>(x, sql, p)).r; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** A sandbox connection with a credential and a good test, active. */
  const live = async (o: { rate?: number; quota?: number; provider?: string; kind?: string } = {}) => {
    const c = await j(first, `select public.int_conn_create_v1($1, $2, $3, $4, 'M30', 'sandbox', 'Race connection', null, 'https://sandbox.example.test', '{}'::jsonb, $5, $6) r`, [TA, PRIN, o.provider ?? `race_${++seq}`, o.kind ?? "http_api", o.rate ?? 60, o.quota ?? 10000]);
    await first.q(`select public.int_cred_set_v1($1, $2, $3, 'api_key', $4, '1234')`, [TA, PRIN, c.id, ct()]);
    await first.q(`select public.int_test_record_v1($1, $2, $3, true, 20, 'ok')`, [TA, PRIN, c.id]);
    await first.q(`select public.int_conn_status_v1($1, $2, $3, 'activate', null)`, [TA, PRIN, c.id]);
    return c.id as string;
  };
  return { real, first, conns, one, j, live };
}

describe.skipIf(!pgEnabled)("Module 30 integrations (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  afterAll(async () => { await w?.real.drop(); });

  it("replays the whole migration chain; every integration table is locked down; the audit log is append-only", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname = any($1)`, [TABLES]);
    expect(rows.length).toBe(TABLES.length);
    for (const r of rows) { expect(r.relrowsecurity, r.relname).toBe(true); expect(r.relforcerowsecurity, r.relname).toBe(true); }
    for (const t of TABLES) for (const role of ["anon", "authenticated"]) expect((await w.one<{ p: boolean }>(w.first, `select has_table_privilege('${role}', 'public.${t}', 'select') p`)).p, `${role} ${t}`).toBe(false);
    const fns = await w.first.q<{ proname: string; anon: boolean; auth: boolean; svc: boolean }>(`select proname, has_function_privilege('anon', oid, 'execute') anon, has_function_privilege('authenticated', oid, 'execute') auth, has_function_privilege('service_role', oid, 'execute') svc from pg_proc where pronamespace = 'public'::regnamespace and proname like 'int\\_%' escape '\\'`);
    expect(fns.length).toBeGreaterThanOrEqual(44);
    for (const f of fns) { expect(f.anon, f.proname).toBe(false); expect(f.auth, f.proname).toBe(false); expect(f.svc, f.proname).toBe(true); }
    const id = await w.live();
    await expect(w.first.q(`update public.int_events set action = 'x.y.z' where connection_id = '${id}'`)).rejects.toThrow();
    await expect(w.first.q(`delete from public.int_events where connection_id = '${id}'`)).rejects.toThrow();
    await expect(w.first.q(`truncate public.int_events`)).rejects.toThrow();
  }, 600_000);

  it("racing consumers never get more than the per-minute rate or the daily quota", async () => {
    const id = await w.live({ rate: 10, quota: 25 });
    await w.first.q(`delete from public.int_usage where connection_id = '${id}'`);
    const rate = await Promise.all(Array.from({ length: 40 }, (_, i) => w.j(w.conns[i % 8]!, `select public.int_consume_v1($1, $2, 1, false) r`, [TA, id])));
    expect(rate.filter((r) => r.allowed).length).toBe(10);
    expect(rate.filter((r) => !r.allowed && r.reason === "rate_limited").length).toBe(30);
    expect((await w.one<{ calls: number }>(w.first, `select calls from public.int_usage where connection_id = '${id}' and period = 'm'`)).calls).toBe(10);
    await w.first.q(`delete from public.int_usage where connection_id = '${id}' and period = 'm'`);
    const more = await Promise.all(Array.from({ length: 20 }, (_, i) => w.j(w.conns[i % 8]!, `select public.int_consume_v1($1, $2, 1, false) r`, [TA, id])));
    expect(more.filter((r) => r.allowed).length).toBe(10); // 10 + 10 = 20 of 25 used, rate allows 10 per minute
    await w.first.q(`delete from public.int_usage where connection_id = '${id}' and period = 'm'`);
    const last = await Promise.all(Array.from({ length: 12 }, (_, i) => w.j(w.conns[i % 8]!, `select public.int_consume_v1($1, $2, 1, false) r`, [TA, id])));
    expect(last.filter((r) => r.allowed).length).toBe(5);
    expect(last.filter((r) => r.reason === "daily_quota_exceeded").length).toBe(7);
    expect((await w.one<{ calls: number }>(w.first, `select calls from public.int_usage where connection_id = '${id}' and period = 'd'`)).calls).toBe(25);
  }, 120_000);

  it("a delivery is claimed by exactly one of many racing workers; ingest never duplicates; completion is idempotent", async () => {
    const id = await w.live({ provider: `hook_${++seq}`, kind: "webhook_out" });
    await w.first.q(`select public.int_cred_set_v1($1, $2, $3, 'webhook_secret', $4, 'wh12')`, [TA, PRIN, id, ct()]);
    const sub = await w.j(w.first, `select public.int_sub_create_v1($1, $2, $3, 'Race subscription', 'https://hooks.example.test/in', array['race.claim'], array['n'], null) r`, [TA, PRIN, id]);
    for (let i = 0; i < 24; i++) await w.first.q(`select public.emit_domain_event($1, 'race.claim', $2::jsonb, $3)`, [TA, JSON.stringify({ n: i }), `race-${seq}-${i}`]);
    await Promise.all(Array.from({ length: 4 }, (_, i) => w.j(w.conns[i]!, `select public.int_ingest_events_v1(500) r`)));
    expect((await w.one<{ n: number }>(w.first, `select count(*)::int n from public.int_deliveries where subscription_id = '${sub.id}'`)).n).toBe(24);
    const claims = await Promise.all(Array.from({ length: 8 }, (_, i) => w.j(w.conns[i]!, `select public.int_delivery_claim_v1($1, 10, 60) r`, [`worker-${i}`])));
    const ids = claims.flat().map((d: Record<string, string>) => d.id!);
    expect(ids.length).toBe(24); expect(new Set(ids).size).toBe(24);
    const d = claims.flat()[0] as { id: string; tenant_id: string };
    const done = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => w.j(w.conns[i]!, `select public.int_delivery_complete_v1($1, $2, $3, true, 200) r`, [d.tenant_id, d.id, claims.findIndex((c) => c.some((x: { id: string }) => x.id === d.id)) >= 0 ? `worker-${claims.findIndex((c) => c.some((x: { id: string }) => x.id === d.id))}` : "w"])));
    expect(done.filter((r) => r.status === "fulfilled" && (r.value as { status?: string; stale?: boolean }).status === "delivered" && !(r.value as { stale?: boolean }).stale).length).toBe(1);
    expect(done.filter((r) => r.status === "fulfilled" && (r.value as { stale?: boolean }).stale).length).toBe(5);
    expect((await w.one<{ n: number }>(w.first, `select count(*)::int n from public.int_deliveries where id = '${d.id}' and status = 'delivered'`)).n).toBe(1);
  }, 120_000);

  it("the same provider event arriving many times at once is stored once, counted as duplicates, and announced once", async () => {
    const id = await w.live({ provider: `in_${++seq}`, kind: "http_api" });
    await w.first.q(`select public.int_cred_set_v1($1, $2, $3, 'webhook_secret', $4, 'wh34')`, [TA, PRIN, id, ct()]);
    const e = await w.j(w.first, `select public.int_endpoint_create_v1($1, $2, $3, 'hmac_sha256', '{}'::text[], 300) r`, [TA, PRIN, id]);
    const res = await Promise.all(Array.from({ length: 16 }, (_, i) => w.j(w.conns[i % 8]!, `select public.int_inbound_record_v1($1, $2, 'evt_same', 'student.synced', '{"n":1}'::jsonb) r`, [TA, e.id])));
    expect(res.filter((r) => r.duplicate === false).length).toBe(1);
    expect(res.filter((r) => r.duplicate === true).length).toBe(15);
    const row = await w.one<{ n: number; duplicates: number }>(w.first, `select count(*)::int n, max(duplicates)::int duplicates from public.int_inbound_events where endpoint_id = '${e.id}'`);
    expect(row).toEqual({ n: 1, duplicates: 15 });
    expect((await w.one<{ n: number }>(w.first, `select count(*)::int n from public.domain_events where tenant_id = '${TA}' and event_type = 'integration.inbound.received' and payload->>'endpoint_id' = '${e.id}'`)).n).toBe(1);
  }, 120_000);

  it("a production activation is decided once even when two administrators race; nobody approves their own", async () => {
    const c = await w.j(w.first, `select public.int_conn_create_v1($1, $2, $3, 'http_api', 'M30', 'production', 'Production race', null, 'https://prod.example.test', '{}'::jsonb, 60, 1000) r`, [TA, PRIN, `prod_${++seq}`]);
    await w.first.q(`select public.int_cred_set_v1($1, $2, $3, 'api_key', $4, '5678')`, [TA, PRIN, c.id, ct()]);
    await w.first.q(`select public.int_test_record_v1($1, $2, $3, true, 20, 'ok')`, [TA, PRIN, c.id]);
    expect((await w.j(w.first, `select public.int_conn_status_v1($1, $2, $3, 'activate', null) r`, [TA, PRIN, c.id])).status).toBe("pending_approval");
    expect((await w.j(w.first, `select public.int_conn_decide_v1($1, $2, $3, true, null) r`, [TA, PRIN, c.id])).denied).toBe("self_approval");
    const racers = await Promise.allSettled([0, 1, 2, 3].map((i) => w.j(w.conns[i]!, `select public.int_conn_decide_v1($1, $2, $3, $4::boolean, $5) r`, [TA, PRIN2, c.id, i % 2 === 0, "race decision"])));
    expect(racers.filter(ok).length).toBe(1);
    expect(["active", "draft"]).toContain((await w.one<{ status: string }>(w.first, `select status from public.int_connections where id = '${c.id}'`)).status);
    expect((await w.one<{ n: number }>(w.first, `select count(*)::int n from public.int_events where connection_id = '${c.id}' and action in ('connection.approved', 'connection.rejected')`)).n).toBe(1);
  }, 120_000);

  it("racing credential rotations leave exactly one active version and no stored ciphertext besides it", async () => {
    const c = await w.j(w.first, `select public.int_conn_create_v1($1, $2, $3, 'http_api', 'M30', 'sandbox', 'Rotation race', null, null, '{}'::jsonb, 60, 1000) r`, [TA, PRIN, `rot_${++seq}`]);
    const res = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => w.j(w.conns[i]!, `select public.int_cred_set_v1($1, $2, $3, 'api_key', $4, $5) r`, [TA, PRIN, c.id, ct(), `r${i}`])));
    expect(res.filter(ok).length).toBeGreaterThanOrEqual(1);
    const rows = await w.first.q<{ status: string; ciphertext: string }>(`select status, ciphertext from public.int_credentials where connection_id = '${c.id}'`);
    expect(rows.filter((r) => r.status === "active").length).toBe(1);
    expect(rows.filter((r) => r.status !== "active").every((r) => r.ciphertext === "redacted")).toBe(true);
    expect(new Set((await w.first.q<{ version: number }>(`select version from public.int_credentials where connection_id = '${c.id}'`)).map((r) => r.version)).size).toBe(rows.length);
  }, 120_000);

  it("racing failures open one incident, and a recovery closes it once", async () => {
    const id = await w.live({ provider: `inc_${++seq}`, kind: "http_api" });
    await Promise.all(Array.from({ length: 8 }, (_, i) => w.j(w.conns[i]!, `select public.int_health_record_v1($1, $2, false, 50, 'down') r`, [TA, id])));
    expect((await w.one<{ n: number }>(w.first, `select count(*)::int n from public.int_incidents where connection_id = '${id}' and status = 'open'`)).n).toBe(1);
    await Promise.all(Array.from({ length: 4 }, (_, i) => w.j(w.conns[i]!, `select public.int_health_record_v1($1, $2, true, 30, 'up') r`, [TA, id])));
    expect(await w.first.q(`select 1 from public.int_incidents where connection_id = '${id}' and status = 'open'`)).toHaveLength(0);
    expect((await w.one<{ n: number }>(w.first, `select count(*)::int n from public.domain_events where event_type = 'integration.health.recovered' and payload->>'connection_id' = '${id}'`)).n).toBe(1);
  }, 120_000);

  it("another school can neither see nor change this school's integrations, even by id", async () => {
    const id = await w.live({ provider: `iso_${++seq}`, kind: "http_api" });
    for (const sql of [`select public.int_conn_get_v1($1, $2, $3) r`, `select public.int_cred_list_v1($1, $2, $3) r`, `select public.int_conn_status_v1($1, $2, $3, 'deactivate', 'not yours') r`]) await expect(w.first.q(sql, [TB, U.principalB ?? U.principal, id])).rejects.toThrow();
    expect((await w.one<{ status: string }>(w.first, `select status from public.int_connections where id = '${id}'`)).status).toBe("active");
  }, 120_000);
});
