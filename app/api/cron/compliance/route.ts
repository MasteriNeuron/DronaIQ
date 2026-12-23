import { cronAuthorized } from "@/lib/security/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { createComplianceService } from "@/lib/modules/compliance/service";

export const dynamic = "force-dynamic";

/**
 * Once a day: evidence past its validity is marked expired; reminders and escalations go out as generic M18 in-app notices (queued, not delivered); overdue actions and findings escalate;
 * adoptions move to renewal-due or lapsed; scheduled assessments are created as drafts; expired external-assessor duties end. Opaque ids go to domain events for any M29 workflow that listens.
 * Time-based states and generic reminders only. Nothing is approved, signed, closed or submitted to any authority, and no record detail is in a notice. Safe to run twice at once.
 */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try {
    const out = await createComplianceService(createAdminClient() as never).sweep();
    return Response.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "sweep_failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
