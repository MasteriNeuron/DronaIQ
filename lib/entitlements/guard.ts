import type { PluginKey } from "@/lib/plugins/keys";
import { isEntitlementActive } from "@/lib/tenant/resolver";
import type { EntitlementRecord, TenantStore } from "@/lib/tenant/types";

export type EntitlementDenial = "tenant_not_found" | "tenant_suspended" | "plugin_not_entitled" | "plugin_expired";

export class EntitlementError extends Error {
  readonly status = 403;
  constructor(readonly reason: EntitlementDenial, readonly pluginKey: string) {
    super(`Forbidden: ${reason} (${pluginKey})`);
    this.name = "EntitlementError";
  }
}

export interface GuardOptions {
  store: TenantStore;
  now?: () => Date;
  ttlMs?: number;
}

/**
 * Server-side plugin gate. `tenantId` MUST come from resolveTenant()/the session,
 * never from a request body, query string or cookie the client controls.
 * The entitlement row is read from the database (short TTL cache), and expiry
 * is evaluated at call time, so a lapsed plugin is denied immediately.
 */
export function createEntitlementGuard(opts: GuardOptions) {
  const ttl = opts.ttlMs ?? 5_000;
  const nowDate = opts.now ?? (() => new Date());
  const cache = new Map<string, { at: number; tenantStatus: string | null; rows: EntitlementRecord[] }>();
  // requests that arrive together for the same school share one lookup instead of each starting their own
  const inflight = new Map<string, Promise<{ at: number; tenantStatus: string | null; rows: EntitlementRecord[] }>>();

  async function snapshot(tenantId: string) {
    const t = nowDate().getTime();
    const hit = cache.get(tenantId);
    if (hit && t - hit.at < ttl) return hit;
    const pending = inflight.get(tenantId);
    if (pending) return pending;
    const load = (async () => {
      // the school and its entitlements are independent reads, so they run together
      const [tenant, rows] = await Promise.all([opts.store.findTenantById(tenantId), opts.store.listEntitlements(tenantId)]);
      const entry = { at: t, tenantStatus: tenant?.status ?? null, rows: tenant ? rows : [] };
      cache.set(tenantId, entry);
      return entry;
    })();
    inflight.set(tenantId, load);
    try { return await load; } finally { inflight.delete(tenantId); }
  }

  return {
    async requirePlugin(tenantId: string, pluginKey: PluginKey): Promise<EntitlementRecord> {
      const snap = await snapshot(tenantId);
      if (snap.tenantStatus === null) throw new EntitlementError("tenant_not_found", pluginKey);
      if (snap.tenantStatus === "suspended") throw new EntitlementError("tenant_suspended", pluginKey);
      const row = snap.rows.find((r) => r.pluginKey === pluginKey);
      if (!row || !row.enabled) throw new EntitlementError("plugin_not_entitled", pluginKey);
      if (!isEntitlementActive(row, nowDate())) throw new EntitlementError("plugin_expired", pluginKey);
      return row;
    },
    invalidate(tenantId?: string) {
      if (tenantId) { cache.delete(tenantId); inflight.delete(tenantId); }
      else { cache.clear(); inflight.clear(); }
    },
  };
}

/** Uniform 403 for route handlers; deliberately does not reveal why. */
export function entitlementErrorResponse(err: unknown): Response | null {
  if (!(err instanceof EntitlementError)) return null;
  return Response.json({ error: "forbidden" }, { status: 403, headers: { "Cache-Control": "no-store" } });
}
