import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDispatcher } from "@/core/wiring";
import { createBusAlertsService } from "@/lib/modules/transport-operations/bus-alerts";
import { createPushSender, vapidFromEnv } from "@/lib/modules/push/send";

/**
 * POST { stop_id }: the driver or conductor reached a stop. Records the progress (same as PATCH action "progress"),
 * then messages parents of children at this stop and the next. Safe to repeat: parents are never messaged twice.
 */
export const POST = tenantRoute<{ id: string }>("transport:manage", "transport_compliance", async ({ req, ctx, params, svc }) => {
  const body = await readJson(req);
  await svc.transport.progressTrip(ctx, params.id, body);
  const db = createAdminClient();
  const sender = createPushSender(db, { vapid: vapidFromEnv() });
  const alerts = createBusAlertsService(db, {
    push: sender.enabled ? (tenantId, userIds, payload) => sender.sendToUsers(tenantId, userIds, payload) : undefined,
    // Built per call and never fatal: a school without WhatsApp set up (or a server missing its key) still records the stop and falls back to app push.
    notify: async (input) => { try { return await getDispatcher().notify(input); } catch { return []; } },
    schoolName: async (tenantId) => ((await db.from("tenants").select("name").eq("id", tenantId).maybeSingle()).data?.name as string | undefined) ?? "School",
  });
  return json(await alerts.onStopReached(ctx.tenantId, params.id, body));
});
