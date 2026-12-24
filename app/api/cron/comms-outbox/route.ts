import { cronAuthorized } from "@/lib/security/cron";
import { adminDb } from "@/core/wiring";
import { getOutboxAdapters } from "@/lib/modules/comms/platform/wiring";
import { runOutbox } from "@/lib/modules/comms/platform/worker";
import { call } from "@/lib/db/rpc";

export const dynamic = "force-dynamic";

/** Every minute: sends due messages on every configured channel, then raises alerts for critical messages that were not delivered. */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try {
    const db = adminDb();
    // M4 guardian contact-change messages are handed to the M18 outbox first, and their outcome is mirrored back after the send.
    const handedOver = await call<Record<string, number>>(db, "fam_contact_outbox_pump_v1", {});
    const result = await runOutbox(db, getOutboxAdapters(db), { limit: 50 });
    const mirrored = await call<Record<string, number>>(db, "fam_contact_outbox_pump_v1", {});
    const alerts = await call<number>(db, "comms_critical_alerts_v1", {});
    return Response.json({ ...result, alerts, family_contact: { handed_over: handedOver.queued ?? 0, sent_or_failed: mirrored.synced ?? 0 } }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "failed" }, { status: 500 }); }
}
