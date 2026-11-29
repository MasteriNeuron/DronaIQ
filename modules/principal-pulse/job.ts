import { call, RpcError, SQLSTATE, type Rpc } from "@/lib/db/rpc";
import type { PluginKey } from "@/lib/plugins/keys";
import type { NotifyRequest, DispatchOutcome } from "@/core/notifications/types";
import { composeDigest, type PulseSnapshot, type TransportSummary } from "./digest";

export interface PulseDeps {
  db: Rpc;
  requirePlugin: (tenantId: string, plugin: PluginKey) => Promise<unknown>;
  notify: (r: NotifyRequest) => Promise<DispatchOutcome[]>;
}

/** Daily job: one stored digest per school per day, sent once through core/notifications (never straight to WhatsApp). */
export async function runPrincipalPulse(deps: PulseDeps, day: string) {
  const tenants = (await call<string[] | null>(deps.db, "pulse_active_tenants")) ?? [];
  const res = { tenants: tenants.length, generated: 0, errors: 0 };
  for (const tenantId of tenants) {
    try {
      await deps.requirePlugin(tenantId, "principal_pulse");
      const snap = await call<PulseSnapshot>(deps.db, "principal_pulse_snapshot", { p_tenant_id: tenantId, p_as_of: day });
      // The transport compliance file feeds the digest only for schools that run that plugin.
      let transport: TransportSummary | null = null;
      try { transport = await call<TransportSummary>(deps.db, "transport_compliance_summary", { p_tenant_id: tenantId, p_as_of: day }); }
      catch (e) { if (!(e instanceof RpcError && e.code === SQLSTATE.notEntitled)) throw e; }
      const lines = composeDigest(snap, transport);
      const isNew = await call<boolean>(deps.db, "pulse_store_digest", { p_tenant_id: tenantId, p_day: day, p_lines: lines });
      if (!isNew) continue;
      res.generated++;
      await deps.notify({ tenantId, eventType: "pulse.digest.ready", audience: "principal", variables: lines, idempotencyKey: `pulse:${tenantId}:${day}` });
    } catch { res.errors++; }
  }
  return res;
}
