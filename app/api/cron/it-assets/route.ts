import { cronAuthorized } from "@/lib/security/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { createItAssetsService } from "@/lib/modules/it-assets/service";

export const dynamic = "force-dynamic";

/**
 * Once a day: lapsed warranties and licence terms are marked expired, expired external-technician duties end, and a generic renewal reminder goes to the IT managers (M18 in-app, queued not delivered).
 * Time-based states and generic reminders only; nothing is retired, assigned or disposed, and no device, serial or licence detail is sent. Safe to run twice at once. No school or person comes from the request.
 */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try {
    const out = await createItAssetsService(createAdminClient() as never).sweep();
    return Response.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "sweep_failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
