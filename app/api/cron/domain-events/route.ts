import { cronAuthorized } from "@/lib/security/cron";
import { adminDb, getEventHandlers } from "@/core/wiring";
import { processEvents } from "@/core/events/processor";

export const dynamic = "force-dynamic";

/** Every few minutes: drains the outbox (lead capture, fee reminders, compliance alerts). */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try {
    return Response.json(await processEvents(adminDb(), getEventHandlers(), 100), { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "failed" }, { status: 500 }); }
}
