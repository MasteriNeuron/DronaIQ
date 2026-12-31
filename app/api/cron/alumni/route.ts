import { cronAuthorized } from "@/lib/security/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAlumniAdvancementService } from "@/lib/modules/alumni/advancement/service";

export const dynamic = "force-dynamic";

/**
 * Once a day: published campaigns past their end date are closed, mentorship requests nobody answered in 30 days expire, past volunteering opportunities close and
 * past alumni events are marked completed. Time-based states only; nothing is sent and no money is touched. Safe to run twice at once. No school or person comes from the request.
 */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try {
    const out = await createAlumniAdvancementService(createAdminClient() as never).sweep();
    return Response.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "sweep_failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
