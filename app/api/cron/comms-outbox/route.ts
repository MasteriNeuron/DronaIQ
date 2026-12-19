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
    const result = await runOutbox(db, getOutboxAdapters(db), { limit: 50 });
    const alerts = await call<number>(db, "comms_critical_alerts_v1", {});
    return Response.json({ ...result, alerts }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "failed" }, { status: 500 }); }
}
