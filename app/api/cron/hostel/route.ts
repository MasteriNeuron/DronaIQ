import { cronAuthorized } from "@/lib/security/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHostelService } from "@/lib/modules/hostel/service";

export const dynamic = "force-dynamic";

/**
 * Every 10 minutes: expires offers nobody answered, marks boarders who are late back from leave overdue and then missing (telling the warden and the
 * guardians once each), and expires visits that never happened. Safe to run twice at once: rows are claimed with locks. No school or person comes from the request.
 */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try {
    const out = await createHostelService(createAdminClient() as never).sweep();
    return Response.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "sweep_failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
