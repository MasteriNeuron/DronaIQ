import { cronAuthorized } from "@/lib/security/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSitePublishingService } from "@/lib/modules/site-publishing/service";

export const dynamic = "force-dynamic";

/** Every minute or two: publishes due scheduled revisions and expires finished ones. State lives in the database, so a restart loses nothing and a repeat run does nothing. */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try {
    const svc = createSitePublishingService(createAdminClient() as unknown as Rpc);
    return Response.json({ ...(await svc.runScheduled(50)), ...(await svc.runPublicationExpiry(100)) }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "failed" }, { status: 500 }); }
}
