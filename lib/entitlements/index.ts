import "server-only";
import type { PluginKey } from "@/lib/plugins/keys";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { createEntitlementGuard, entitlementErrorResponse } from "./guard";

const guard = createEntitlementGuard({ store: supabaseTenantStore });

export const requirePlugin = (tenantId: string, pluginKey: PluginKey) => guard.requirePlugin(tenantId, pluginKey);
export const invalidateEntitlements = (tenantId?: string) => guard.invalidate(tenantId);

/** Wraps a route handler: resolves the tenant from Host, enforces the plugin, maps denial to 403. */
export function withPlugin<A extends unknown[]>(
  pluginKey: PluginKey,
  handler: (tenantId: string, ...args: A) => Promise<Response>,
  getTenantId: () => Promise<string | null>,
) {
  return async (...args: A): Promise<Response> => {
    const tenantId = await getTenantId();
    if (!tenantId) return Response.json({ error: "forbidden" }, { status: 403 });
    try {
      await requirePlugin(tenantId, pluginKey);
    } catch (err) {
      const res = entitlementErrorResponse(err);
      if (res) return res;
      throw err;
    }
    return handler(tenantId, ...args);
  };
}
