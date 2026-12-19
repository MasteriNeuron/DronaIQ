import { cronAuthorized } from "@/lib/security/cron";
import { requirePlugin } from "@/lib/entitlements";
import { call } from "@/lib/db/rpc";
import { adminDb, getDispatcher, getVaultService } from "@/core/wiring";
import { runPrincipalPulse } from "@/modules/principal-pulse/job";

export const dynamic = "force-dynamic";

const istToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

/** Daily (early morning IST): late fees + fee.overdue events, DPDP age-18 alerts and erasure scheduling, then the Principal Pulse digests. */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  const db = adminDb(), day = istToday();
  try {
    const fees = await call(db, "fee_run_daily", { p_as_of: day });
    const vault = getVaultService();
    const dpdp = { tenants: 0, age18Alerts: 0, erasuresScheduled: 0 };
    for (const t of (await call<string[] | null>(db, "tenants_with_plugin", { p_plugin: "dpdp_vault" })) ?? []) {
      const r = await vault.runDaily(t, day);
      dpdp.tenants++; dpdp.age18Alerts += r.age18Alerts; dpdp.erasuresScheduled += r.erasuresScheduled;
    }
    const transport = await call(db, "transport_run_daily", { p_as_of: day });
    // Backstop for the hourly /api/cron/transport-gps-prune job: expired live-location pings must not outlive their retention.
    const gpsPrune = await call(db, "transport_prune_gps_events", { p_batch: 5000, p_max_batches: 20 });
    const billing = await call(db, "billing_lifecycle_run", { p_now: new Date().toISOString() });
    const pulse = await runPrincipalPulse({ db, requirePlugin, notify: getDispatcher().notify }, day);
    return Response.json({ day, fees, dpdp, transport, gpsPrune, billing, pulse }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "failed" }, { status: 500 }); }
}
