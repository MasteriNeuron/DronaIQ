import { cronAuthorized } from "@/lib/security/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCafeteriaService } from "@/lib/modules/cafeteria/service";

export const dynamic = "force-dynamic";

/**
 * Once a day: meal plans past their end date become expired and the family is told once. Eligibility is also checked live at every meal, so a late run never lets an
 * expired plan eat. Safe to run twice at once. No school or person comes from the request.
 */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try {
    const out = await createCafeteriaService(createAdminClient() as never).sweep();
    return Response.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "sweep_failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
