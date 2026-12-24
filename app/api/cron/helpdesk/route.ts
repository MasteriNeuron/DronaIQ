import { cronAuthorized } from "@/lib/security/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHelpdeskService } from "@/lib/modules/helpdesk/service";

export const dynamic = "force-dynamic";

/**
 * Every 15 minutes (SLA states move with the clock): first-response and resolution breaches and at-risk marks are recorded once, escalations go out once per stage as generic in-app notices (queued, not
 * delivered, by M18), resolved tickets nobody reopened for a week are closed, a waiting requester gets one reminder, and finished tickets are archived after a year. Time-based states only: nothing is
 * assigned, resolved, approved or cancelled on a person's behalf. No ticket text is in a notice or an event. Safe to run twice at once.
 */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try {
    const out = await createHelpdeskService(createAdminClient() as never).sweep();
    return Response.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "sweep_failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
