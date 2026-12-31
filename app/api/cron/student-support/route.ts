import { cronAuthorized } from "@/lib/security/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { createStudentSupportService } from "@/lib/modules/student-support/service";

export const dynamic = "force-dynamic";

/**
 * Once a day: lapsed accommodations expire, expired case access ends, overdue safeguarding follow-ups send a generic reminder, and an urgent concern nobody has acknowledged alerts the leads again.
 * Time-based states and generic reminders only; nothing is closed, no case content is read or sent. Safe to run twice at once. No school or person comes from the request.
 */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try {
    const out = await createStudentSupportService(createAdminClient() as never).sweep();
    return Response.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "sweep_failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
