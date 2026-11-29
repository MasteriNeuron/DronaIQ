import { call, rows, RpcError, SQLSTATE, type Rpc } from "@/lib/db/rpc";
import type { PluginKey } from "@/lib/plugins/keys";
import { authenticateRequest, extractCredential, resolveEntityId } from "@/lib/security/integrationKeys";
import { createRateLimiter, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { GpsBatch, ingestGpsBatch } from "./gps";

export interface PartnerRequest { method: string; tenantSlug: string; url: URL; headers: { get(name: string): string | null }; rawBody: string; ip: string }
export interface JsonResult { status: number; body: unknown; headers?: Record<string, string> }

export interface GpsDeps {
  db: Rpc;
  findTenantBySlug: (slug: string) => Promise<{ id: string; status: string } | null>;
  requirePlugin: (tenantId: string, plugin: PluginKey) => Promise<unknown>;
  masterSecret: string | undefined;
  now?: () => number;
  limits?: { perPartner?: number; perIp?: number; authFailures?: number };
}

const MAX_BODY = 1_500_000;

/** Partner (OEM / ARAI-AIS-140 tracker platform) webhook: bearer token or timestamped HMAC; same 401 for every auth failure. */
export function createGpsHandler(deps: GpsDeps) {
  const now = deps.now ?? Date.now;
  const perPartner = createRateLimiter({ limit: deps.limits?.perPartner ?? 300, windowMs: 60_000, now });
  const perIp = createRateLimiter({ limit: deps.limits?.perIp ?? 600, windowMs: 60_000, now });
  const authFail = createRateLimiter({ limit: deps.limits?.authFailures ?? 20, windowMs: 10 * 60_000, now });
  const json = (status: number, body: unknown, headers: Record<string, string> = {}): JsonResult => ({ status, body, headers: { "Cache-Control": "no-store", ...headers } });

  return async function handle(req: PartnerRequest): Promise<JsonResult> {
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
    const ipRl = perIp.check(`ip:${req.ip}`);
    if (!ipRl.allowed) return json(429, { error: "rate_limited" }, rateLimitHeaders(ipRl));
    if (req.rawBody.length > MAX_BODY) return json(413, { error: "payload_too_large" });
    const deny = () => { const f = authFail.check(`fail:${req.ip}`); return f.allowed ? json(401, { error: "unauthorized" }) : json(429, { error: "rate_limited" }, rateLimitHeaders(f)); };

    const tenant = await deps.findTenantBySlug(req.tenantSlug);
    const partnerId = resolveEntityId(req.headers.get("x-partner-id"), extractCredential(req.headers, req.url));
    if (!tenant || tenant.status === "suspended" || !partnerId) return deny();
    const p = rows<{ tenant_id: string; status: string; key_version: number }>(await call(deps.db, "transport_partner_lookup", { p_partner_id: partnerId }))[0];
    if (!p || p.tenant_id !== tenant.id || p.status !== "active") return deny();
    if (!authenticateRequest({ master: deps.masterSecret, scope: "gps", tenantId: tenant.id, entityId: partnerId, keyVersion: Number(p.key_version), headers: req.headers, url: req.url, rawBody: req.rawBody, nowMs: now() })) return deny();

    const rl = perPartner.check(`partner:${partnerId}`);
    if (!rl.allowed) return json(429, { error: "rate_limited" }, rateLimitHeaders(rl));
    try { await deps.requirePlugin(tenant.id, "transport_compliance"); } catch { return json(403, { error: "forbidden" }); }

    let parsed;
    try { parsed = GpsBatch.safeParse(JSON.parse(req.rawBody)); } catch { return json(400, { error: "invalid_json" }); }
    if (!parsed.success) return json(400, { error: "invalid_payload" });
    try {
      const outcome = await ingestGpsBatch(deps.db, tenant.id, partnerId, parsed.data);
      return json(200, { outcome });
    } catch (e) {
      if (e instanceof RpcError && (e.code === SQLSTATE.notEntitled || e.code === SQLSTATE.notFound)) return json(403, { error: "forbidden" });
      return json(500, { error: "retry" });
    }
  };
}
