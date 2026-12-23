import { call, type Rpc } from "@/lib/db/rpc";
import { decryptCredential, loadKeyring, type Keyring } from "./crypto";
import { ProviderTimeoutError, ResponseTooLargeError, safeFetch, UnsafeUrlError, type Resolver } from "./ssrf";
import { signedHeaders } from "./webhook";
import { providerOf, hostsFor } from "./catalogue";
import { authHeaders } from "./service";

/**
 * Background work for Module 30, called by the cron route (and by tests with mocked network). Every database function claims its
 * work with row locks and leases, so several workers or an overlapping cron never process the same delivery twice. A stage that
 * fails does not stop the others. M30 does not decide what an event means: it sends what a subscription asked for, signed, and
 * records the outcome.
 */
export interface WorkerDeps { fetchImpl?: typeof fetch; resolve?: Resolver; ring?: () => Keyring; timeoutMs?: number }
type J = Record<string, unknown>;
const ring = (d: WorkerDeps) => (d.ring ? d.ring() : loadKeyring());

/** How the receiver's answer is read: success, try again later, or never try again. A reachable receiver that says no (4xx) is not an outage. */
export function classify(status: number): { ok: boolean; permanent: boolean; reachable: boolean } {
  if (status >= 200 && status < 300) return { ok: true, permanent: false, reachable: true };
  if (status === 408 || status === 429) return { ok: false, permanent: false, reachable: true };
  if (status >= 500) return { ok: false, permanent: false, reachable: false };
  return { ok: false, permanent: true, reachable: true };
}
const retryAfter = (h: Headers | undefined) => { const v = Number(h?.get("retry-after")); return Number.isFinite(v) && v > 0 ? Math.min(Math.floor(v), 6 * 3600) : null; };

export async function deliverDue(db: Rpc, worker: string, d: WorkerDeps = {}, limit = 20) {
  const claimed = (await call<J[]>(db, "int_delivery_claim_v1", { p_worker: worker, p_limit: limit })) ?? [];
  let delivered = 0, retried = 0, dead = 0;
  for (const c of claimed) {
    const base = { p_tenant_id: c.tenant_id, p_delivery_id: c.id, p_worker: worker };
    const finish = async (o: J) => { const res = await call<J>(db, "int_delivery_complete_v1", { ...base, ...o }); if (res.status === "delivered") delivered++; else if (res.status === "dead") dead++; else retried++; };
    const gate = await call<J>(db, "int_consume_v1", { p_tenant_id: c.tenant_id, p_connection_id: c.connection_id, p_cost: 1 });
    if (!gate.allowed) { await finish({ p_ok: false, p_status: 429, p_error: "held back by this connection's rate limit", p_retry_after_seconds: gate.retry_after_seconds ?? 60, p_permanent: false, p_reachable: null }); continue; }
    let secret: string;
    try { secret = decryptCredential(String(c.secret_ciphertext), String(c.tenant_id), String(c.connection_id), "webhook_secret", ring(d)); }
    catch { await finish({ p_ok: false, p_status: null, p_error: "the signing secret could not be read", p_permanent: true, p_reachable: null }); continue; }
    const body = JSON.stringify(c.payload), started = Date.now();
    try {
      const res = await safeFetch(String(c.target_url), { method: "POST", headers: signedHeaders(secret, body, String(c.id)), body, resolve: d.resolve, fetchImpl: d.fetchImpl, timeoutMs: d.timeoutMs ?? 10_000, maxBytes: 16 * 1024 });
      const k = classify(res.status);
      await finish({ p_ok: k.ok, p_status: res.status, p_error: k.ok ? null : `receiver answered ${res.status}`, p_retry_after_seconds: retryAfter(res.headers), p_permanent: k.permanent, p_reachable: k.reachable, p_latency_ms: Date.now() - started });
    } catch (e) {
      if (e instanceof UnsafeUrlError) await finish({ p_ok: false, p_status: null, p_error: e.message, p_permanent: true, p_reachable: null });
      else if (e instanceof ProviderTimeoutError) await finish({ p_ok: false, p_status: null, p_error: "the receiver timed out", p_permanent: false, p_reachable: false, p_latency_ms: Date.now() - started });
      else if (e instanceof ResponseTooLargeError) await finish({ p_ok: false, p_status: null, p_error: "the receiver reply was too large", p_permanent: false, p_reachable: true });
      else await finish({ p_ok: false, p_status: null, p_error: "the receiver could not be reached", p_permanent: false, p_reachable: false, p_latency_ms: Date.now() - started });
    }
  }
  return { claimed: claimed.length, delivered, retried, dead };
}

/** What an owning module supplies for one sync resource. M30 supplies the schedule, lease, cursor, retry and dead-letter handling. */
export interface SyncContext { tenantId: string; connectionId: string; resource: string; direction: string; cursor: unknown; mappingName: string | null; baseUrl: string | null; environment: string;
  /** Calls the provider through the address guard with the connection's own credentials, rate limit and health record. */
  request(path: string, init?: { method?: "GET" | "POST"; body?: unknown }): Promise<{ status: number; json: unknown }> }
export type SyncHandler = (ctx: SyncContext) => Promise<{ items: number; cursor?: unknown }>;
const handlers = new Map<string, SyncHandler>();
export const registerSyncHandler = (resource: string, h: SyncHandler) => { handlers.set(resource, h); };
export const clearSyncHandlers = () => handlers.clear();

export async function runSyncJobs(db: Rpc, worker: string, d: WorkerDeps = {}, limit = 5) {
  const runs = (await call<J[]>(db, "int_sync_claim_v1", { p_worker: worker, p_limit: limit })) ?? [];
  let ok = 0, failed = 0;
  for (const run of runs) {
    const done = async (o: J) => { const r = await call<J>(db, "int_sync_complete_v1", { p_tenant_id: run.tenant_id, p_run_id: run.run_id, p_worker: worker, ...o }); if (o.p_ok) ok++; else failed++; return r; };
    const h = handlers.get(String(run.resource));
    if (!h) { await done({ p_ok: false, p_error: "no handler is registered for this resource" }); continue; }
    try {
      const out = await h({ tenantId: String(run.tenant_id), connectionId: String(run.connection_id), resource: String(run.resource), direction: String(run.direction), cursor: run.cursor, mappingName: (run.mapping_name as string) ?? null, baseUrl: (run.base_url as string) ?? null, environment: String(run.environment),
        request: (path, init) => providerRequest(db, String(run.tenant_id), String(run.connection_id), path, init, d) });
      await done({ p_ok: true, p_items: out.items, p_cursor: out.cursor ?? null });
    } catch (e) { await done({ p_ok: false, p_error: e instanceof ProviderCallError ? e.message : "the sync handler failed" }); }
  }
  return { claimed: runs.length, ok, failed };
}

export class ProviderCallError extends Error { constructor(public code: "not_active" | "rate_limited" | "unsafe" | "timeout" | "unreachable" | "no_credential" | "too_large", msg: string, public retryAfterSeconds?: number) { super(msg); this.name = "ProviderCallError"; } }

/**
 * The one way an owning module calls a provider through M30: rate and quota first, credentials decrypted for this call only, the
 * address guard, a time limit, and the result recorded in the connection's health. The caller gets the status and parsed body,
 * never the credential. Throws ProviderCallError (safe messages) for refusals and network failures; an HTTP error status is returned
 * as data so the owner can decide what it means.
 */
export async function providerRequest(db: Rpc, tenantId: string, connectionId: string, path: string, init: { method?: "GET" | "POST"; body?: unknown } = {}, d: WorkerDeps = {}): Promise<{ status: number; json: unknown }> {
  if (!/^\/[A-Za-z0-9._~!$&'()*+,;=:@%/?-]{0,400}$/.test(path) || path.includes("..") || path.startsWith("//")) throw new ProviderCallError("unsafe", "the path is not allowed");
  const gate = await call<J>(db, "int_consume_v1", { p_tenant_id: tenantId, p_connection_id: connectionId, p_cost: 1 });
  if (!gate.allowed) throw new ProviderCallError(gate.reason === "connection_not_active" ? "not_active" : "rate_limited", String(gate.reason), Number(gate.retry_after_seconds) || undefined);
  const rt = await call<J | null>(db, "int_credential_runtime_v1", { p_tenant_id: tenantId, p_connection_id: connectionId });
  if (!rt || !rt.base_url) throw new ProviderCallError("not_active", "the connection is not active");
  const p = providerOf(String(rt.provider_key)), env = rt.environment as "sandbox" | "production", cfg = (rt.config ?? {}) as J;
  const creds = ((rt.credentials as Array<{ kind: string; ciphertext: string }>) ?? []).filter((k) => k.kind !== "webhook_secret").map((k) => ({ kind: k.kind, secret: decryptCredential(k.ciphertext, tenantId, connectionId, k.kind, ring(d)) }));
  if (creds.length === 0 && cfg.auth !== "none" && !(p?.auth ?? []).includes("none")) throw new ProviderCallError("no_credential", "no credential is set");
  const started = Date.now(), post = init.method === "POST";
  const health = (ok: boolean, note: string) => call(db, "int_health_record_v1", { p_tenant_id: tenantId, p_connection_id: connectionId, p_ok: ok, p_latency_ms: Date.now() - started, p_note: note });
  try {
    const res = await safeFetch(`${String(rt.base_url).replace(/\/+$/, "")}${path}`, { method: post ? "POST" : "GET", headers: { accept: "application/json", ...(post ? { "content-type": "application/json" } : {}), "user-agent": "DronaIQ-Integrations/1", ...authHeaders(p?.auth[0] ?? "api_key", creds, cfg) },
      body: post ? JSON.stringify(init.body ?? {}) : undefined, allowedHosts: p ? hostsFor(p, env) ?? undefined : undefined, resolve: d.resolve, fetchImpl: d.fetchImpl, timeoutMs: d.timeoutMs ?? 10_000 });
    await health(res.status < 500, `HTTP ${res.status}`);
    let json: unknown = null; try { json = res.body ? JSON.parse(res.body) : null; } catch { json = null; }
    return { status: res.status, json };
  } catch (e) {
    if (e instanceof UnsafeUrlError) throw new ProviderCallError("unsafe", e.message);
    if (e instanceof ProviderTimeoutError) { await health(false, "timed out"); throw new ProviderCallError("timeout", "the provider timed out"); }
    if (e instanceof ResponseTooLargeError) throw new ProviderCallError("too_large", "the provider reply is too large");
    await health(false, "unreachable"); throw new ProviderCallError("unreachable", "the provider could not be reached");
  }
}

export async function runIntegrationCron(db: Rpc, d: WorkerDeps = {}) {
  const worker = `cron-${Date.now().toString(36)}`, out: Record<string, unknown> = {}, failed: string[] = [];
  const stages: Array<[string, () => Promise<unknown>]> = [
    ["ingest", () => call(db, "int_ingest_events_v1", {})], ["deliver", () => deliverDue(db, worker, d)], ["sync", () => runSyncJobs(db, worker, d)], ["sweep", () => call(db, "int_sweep_v1", {})],
  ];
  for (const [name, run] of stages) { try { out[name] = await run(); } catch { failed.push(name); } }
  return { ...out, failed };
}
