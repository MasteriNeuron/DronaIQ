import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { CATALOGUE, hostsFor, providerOf, publicProvider, type Provider } from "./catalogue";
import { decryptCredential, encryptCredential, last4Of, loadKeyring, type Keyring } from "./crypto";
import { ProviderTimeoutError, ResponseTooLargeError, safeFetch, UnsafeUrlError, type Resolver } from "./ssrf";
import { applyMapping, MappingError } from "./mapping";
import * as s from "./schemas";

/**
 * Module 30 over the database functions. The database is the authority for who may configure (super admin or principal; admin staff
 * and the accountant only look), campus cover, the second-administrator rule for production, rate and quota, and immutability.
 * This layer: validates shapes, takes school and person from the session, checks the catalogue and allowed hosts, encrypts
 * credentials (the only place a secret exists in plaintext, for the length of one call), runs connection tests through the address
 * guard, and turns a refused decision into HTTP 403. Nothing here returns ciphertext or a secret.
 */
export interface IntegrationActor { tenantId: string; userId: string }
export interface Deps { fetchImpl?: typeof fetch; resolve?: Resolver; ring?: () => Keyring; timeoutMs?: number }
type J = Record<string, unknown>;
const parse = <T>(schema: { parse(v: unknown): T }, v: unknown): T => schema.parse(v ?? {});
const allowed = <T>(r: T): T => { if (r && typeof r === "object" && "denied" in (r as J) && (r as J).denied) throw new ApiError(403, "forbidden", String((r as J).denied)); return r; };

export function authHeaders(auth: string, creds: Array<{ kind: string; secret: string }>, config: J): Record<string, string> {
  const by = (k: string) => creds.find((c) => c.kind === k)?.secret;
  const hdr = typeof config.api_key_header === "string" && /^[A-Za-z][A-Za-z0-9-]{1,40}$/.test(config.api_key_header) ? config.api_key_header : null;
  if (auth === "api_key" && by("api_key")) return hdr ? { [hdr]: by("api_key")! } : { authorization: `Bearer ${by("api_key")}` };
  if (auth === "oauth_token" && by("oauth_token")) return { authorization: `Bearer ${by("oauth_token")}` };
  if (auth === "basic" && by("basic")) return { authorization: `Basic ${Buffer.from(by("basic")!).toString("base64")}` };
  if (auth === "client_secret" && by("client_secret") && typeof config.client_id === "string") return { "x-client-id": config.client_id, "x-client-secret": by("client_secret")! };
  return {};
}

export function createIntegrationsService(db: Rpc, deps: Deps = {}) {
  const ring = () => (deps.ring ? deps.ring() : loadKeyring());
  const a = (x: IntegrationActor) => ({ p_tenant_id: x.tenantId, p_actor_id: x.userId });
  // The database functions return JSON documents whose shape the routes pass straight through; callers that need fields narrow them.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = <T = any>(fn: string, args: Record<string, unknown>) => call<T>(db, fn, args);
  const providerFor = (key: string): Provider | undefined => providerOf(key);
  const hostsOk = (p: Provider | undefined, env: "sandbox" | "production", baseUrl: string | null | undefined) => {
    if (!baseUrl) return;
    let host: string; try { host = new URL(baseUrl).hostname.toLowerCase(); } catch { throw new ApiError(422, "invalid_value", "the address is not valid"); }
    const list = p ? hostsFor(p, env) : null;
    if (list && !list.some((h) => (h.startsWith("*.") ? host.endsWith(h.slice(1)) : host === h))) throw new ApiError(422, "host_not_allowed", "this host is not allowed for this provider and environment");
    // a sandbox connection may never point at another provider environment's production host
    if (p && env === "sandbox" && p.hosts.production && p.hosts.sandbox && p.hosts.production.includes(host) && !p.hosts.sandbox.includes(host)) throw new ApiError(422, "host_not_allowed", "a sandbox connection cannot use a production host");
  };

  const api = {
    catalogue: () => ({ providers: CATALOGUE.map(publicProvider) }),
    provider: (key: string) => { const p = providerOf(key); if (!p) throw new ApiError(404, "not_found"); return publicProvider(p); },

    // ---- connections
    async createConnection(x: IntegrationActor, b: unknown) {
      const v = parse(s.connectionCreate, b), p = providerFor(v.provider_key);
      if (p?.status === "managed_by_owner") throw new ApiError(409, "managed_by_owner", `${p.name} is managed by ${p.owner} and configured there`);
      const kind = p ? p.kind : v.kind; if (!kind) throw new ApiError(422, "invalid_value", "a custom provider needs a kind (http_api or webhook_out)");
      hostsOk(p, v.environment, v.base_url);
      return r("int_conn_create_v1", { ...a(x), p_provider_key: v.provider_key, p_kind: kind, p_owner_module: p?.owner ?? "M30", p_environment: v.environment, p_label: v.label, p_campus_id: v.campus_id ?? null, p_base_url: v.base_url ?? null, p_config: v.config, p_rate_per_minute: v.rate_per_minute ?? 60, p_daily_quota: v.daily_quota ?? 10000 });
    },
    connections: (x: IntegrationActor, q: unknown) => r("int_conn_list_v1", { ...a(x), p: parse(s.connectionQuery, q) }),
    connection: (x: IntegrationActor, id: string) => r("int_conn_get_v1", { ...a(x), p_connection_id: id }),
    async updateConnection(x: IntegrationActor, id: string, b: unknown) {
      const v = parse(s.connectionUpdate, b);
      if (v.base_url) { const c = await r<J>("int_conn_get_v1", { ...a(x), p_connection_id: id }); hostsOk(providerFor(String(c.provider_key)), c.environment as "sandbox" | "production", v.base_url); }
      return r("int_conn_update_v1", { ...a(x), p_connection_id: id, p_label: v.label ?? null, p_base_url: v.base_url ?? null, p_config: v.config ?? null, p_rate_per_minute: v.rate_per_minute ?? null, p_daily_quota: v.daily_quota ?? null, p_expected_updated_at: v.expected_updated_at ?? null });
    },
    setStatus: (x: IntegrationActor, id: string, b: unknown) => { const v = parse(s.connectionStatus, b); return r("int_conn_status_v1", { ...a(x), p_connection_id: id, p_action: v.action, p_reason: v.reason ?? null }); },
    decide: async (x: IntegrationActor, id: string, b: unknown) => { const v = parse(s.connectionDecision, b); return allowed(await r("int_conn_decide_v1", { ...a(x), p_connection_id: id, p_approve: v.approve, p_note: v.note ?? null })); },

    // ---- credentials (the secret is encrypted here and never comes back)
    async setCredential(x: IntegrationActor, id: string, b: unknown) {
      const v = parse(s.credentialSet, b);
      await r("int_conn_get_v1", { ...a(x), p_connection_id: id }); // the database refuses a connection this person may not configure, before anything is encrypted
      const ct = encryptCredential(v.secret, x.tenantId, id, v.kind, ring());
      return r("int_cred_set_v1", { ...a(x), p_connection_id: id, p_kind: v.kind, p_ciphertext: ct, p_last4: last4Of(v.secret), p_expires_at: v.expires_at ?? null });
    },
    revokeCredential: (x: IntegrationActor, id: string, b: unknown) => { const v = parse(s.credentialRevoke, b); return r("int_cred_revoke_v1", { ...a(x), p_connection_id: id, p_kind: v.kind, p_reason: v.reason }); },
    credentials: (x: IntegrationActor, id: string) => r("int_cred_list_v1", { ...a(x), p_connection_id: id }),

    // ---- connection test: one authenticated or reachability request through the address guard; a mock in tests, never a real vendor in development
    async testConnection(x: IntegrationActor, id: string) {
      const c = await r<J>("int_conn_get_v1", { ...a(x), p_connection_id: id });
      await r("int_can_configure_v1", { ...a(x), p_connection_id: id }); // refuses (403) anyone who may only view, before any quota, credential or network use
      const p = providerFor(String(c.provider_key)), env = c.environment as "sandbox" | "production";
      if (p?.status === "managed_by_owner") throw new ApiError(409, "managed_by_owner");
      const mode = p?.test.mode ?? "reachability";
      if (mode === "none" || !c.base_url) throw new ApiError(409, "no_test_operation", "this provider has no test operation or no address");
      const gate = await r<J>("int_consume_v1", { p_tenant_id: x.tenantId, p_connection_id: id, p_cost: 1, p_testing: true });
      if (!gate.allowed) throw new ApiError(429, "rate_limited", `try again in ${gate.retry_after_seconds ?? 60} seconds`);
      const runtime = await r<J | null>("int_credential_runtime_v1", { p_tenant_id: x.tenantId, p_connection_id: id, p_testing: true });
      let creds: Array<{ kind: string; secret: string }> = [];
      try { creds = ((runtime?.credentials as Array<{ kind: string; ciphertext: string }>) ?? []).filter((k) => k.kind !== "webhook_secret").map((k) => ({ kind: k.kind, secret: decryptCredential(k.ciphertext, x.tenantId, id, k.kind, ring()) })); }
      catch { return record(false, null, "a stored credential could not be read; set it again", null); }
      const auth = p?.auth[0] ?? "api_key", cfg = (c.config ?? {}) as J;
      if (creds.length === 0 && cfg.auth !== "none" && !(p?.auth ?? []).includes("none")) return record(false, null, "no credential is set", null);
      const started = Date.now();
      try {
        const base = String(c.base_url).replace(/\/+$/, "");
        const res = await safeFetch(`${base}${mode === "probe" ? (p?.test.path ?? "/health") : ""}`, { method: "GET", headers: { accept: "application/json", "user-agent": "DronaIQ-Integrations/1", ...authHeaders(auth, creds, cfg) }, allowedHosts: p ? hostsFor(p, env) ?? undefined : undefined, resolve: deps.resolve, fetchImpl: deps.fetchImpl, timeoutMs: deps.timeoutMs ?? 10_000 });
        const ms = Date.now() - started;
        const ok = mode === "probe" ? res.status >= 200 && res.status < 300 : res.status < 500;
        return record(ok, ms, `${mode === "probe" ? "probe" : "reachability only (credentials not verified)"}: HTTP ${res.status}`, res.status);
      } catch (e) {
        const ms = Date.now() - started;
        if (e instanceof UnsafeUrlError) return record(false, null, e.message, null);
        if (e instanceof ProviderTimeoutError) return record(false, ms, "timed out", null);
        if (e instanceof ResponseTooLargeError) return record(false, ms, "reply too large", null);
        return record(false, ms, "the provider could not be reached", null);
      }
      async function record(ok: boolean, ms: number | null, note: string, status: number | null) {
        await r("int_test_record_v1", { ...a(x), p_connection_id: id, p_ok: ok, p_latency_ms: ms, p_note: note.slice(0, 280) });
        return { ok, latency_ms: ms, http_status: status, note, mocked: false };
      }
    },

    // ---- inbound endpoints
    createEndpoint: (x: IntegrationActor, id: string, b: unknown) => { const v = parse(s.endpointCreate, b); return r("int_endpoint_create_v1", { ...a(x), p_connection_id: id, p_scheme: v.scheme, p_event_types: v.event_types, p_tolerance_seconds: v.tolerance_seconds }); },
    endpoints: (x: IntegrationActor, connectionId?: string) => r("int_endpoint_list_v1", { ...a(x), p_connection_id: connectionId ?? null }),
    setEndpointStatus: (x: IntegrationActor, id: string, b: unknown) => r("int_endpoint_status_v1", { ...a(x), p_endpoint_id: id, p_action: parse(s.endpointStatus, b).action }),
    inbound: (x: IntegrationActor, q: unknown) => r("int_inbound_list_v1", { ...a(x), p: parse(s.inboundQuery, q) }),

    // ---- outbound subscriptions and deliveries
    createSubscription: (x: IntegrationActor, id: string, b: unknown) => { const v = parse(s.subscriptionCreate, b); return r("int_sub_create_v1", { ...a(x), p_connection_id: id, p_name: v.name, p_target_url: v.target_url, p_event_types: v.event_types, p_payload_fields: v.payload_fields, p_campus_id: v.campus_id ?? null }); },
    subscriptions: (x: IntegrationActor, connectionId?: string) => r("int_sub_list_v1", { ...a(x), p_connection_id: connectionId ?? null }),
    setSubscriptionStatus: (x: IntegrationActor, id: string, b: unknown) => r("int_sub_status_v1", { ...a(x), p_subscription_id: id, p_action: parse(s.subscriptionStatus, b).action }),
    deliveries: (x: IntegrationActor, q: unknown) => r("int_delivery_list_v1", { ...a(x), p: parse(s.deliveryQuery, q) }),
    requeueDelivery: (x: IntegrationActor, id: string, b: unknown) => r("int_delivery_requeue_v1", { ...a(x), p_delivery_id: id, p_reason: parse(s.reasonBody, b).reason }),
    discardDelivery: (x: IntegrationActor, id: string, b: unknown) => r("int_delivery_discard_v1", { ...a(x), p_delivery_id: id, p_reason: parse(s.reasonBody, b).reason }),

    // ---- mappings and sync jobs
    setMapping: (x: IntegrationActor, id: string, b: unknown) => { const v = parse(s.mappingSet, b); return r("int_mapping_set_v1", { ...a(x), p_connection_id: id, p_name: v.name, p_direction: v.direction, p_rules: v.rules }); },
    mappings: (x: IntegrationActor, id: string) => r("int_mapping_list_v1", { ...a(x), p_connection_id: id }),
    /** Dry run of a mapping on a sample record; nothing is stored or sent. */
    previewMapping(b: unknown) { const v = parse(s.mappingPreview, b); try { return { ok: true, result: applyMapping(v.rules, v.sample) }; } catch (e) { if (e instanceof MappingError) return { ok: false, field: e.field, error: e.message }; throw e; } },
    setSync: (x: IntegrationActor, id: string, b: unknown) => { const v = parse(s.syncSet, b); return r("int_sync_set_v1", { ...a(x), p_connection_id: id, p_name: v.name, p_resource: v.resource, p_direction: v.direction, p_schedule_minutes: v.schedule_minutes ?? null, p_mapping_name: v.mapping_name ?? null, p_status: v.status }); },
    syncJobs: (x: IntegrationActor, connectionId?: string) => r("int_sync_list_v1", { ...a(x), p_connection_id: connectionId ?? null }),
    runSyncNow: (x: IntegrationActor, jobId: string) => r("int_sync_run_now_v1", { ...a(x), p_job_id: jobId }),
    syncRuns: (x: IntegrationActor, jobId: string) => r("int_sync_runs_list_v1", { ...a(x), p_job_id: jobId, p_limit: 30 }),

    // ---- health, incidents, usage, audit
    health: (x: IntegrationActor) => r("int_health_v1", a(x)),
    incidents: (x: IntegrationActor, q: unknown) => r("int_incident_list_v1", { ...a(x), p: parse(s.incidentQuery, q) }),
    usage: (x: IntegrationActor, q: unknown) => r("int_usage_v1", { ...a(x), p_days: parse(s.usageQuery, q).days }),
    events: (x: IntegrationActor, q: unknown) => r("int_events_list_v1", { ...a(x), p: parse(s.eventsQuery, q) }),
  };
  return api;
}
export type IntegrationsService = ReturnType<typeof createIntegrationsService>;
export { RpcError };
