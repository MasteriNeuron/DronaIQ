import { cronAuthorized } from "@/lib/security/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteAnalyticsService } from "@/lib/modules/site-analytics/service";

export const dynamic = "force-dynamic";

/** Daily: erases counters past each school's retention window and visitor hashes older than two days. */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try { return Response.json(await createSiteAnalyticsService(createAdminClient() as unknown as Rpc).purge(), { headers: { "Cache-Control": "no-store" } }); }
  catch { return Response.json({ error: "failed" }, { status: 500 }); }
}
