import { cronAuthorized } from "@/lib/security/cron";
import { adminDb } from "@/lib/modules/integrations/http";
import { runIntegrationCron } from "@/lib/modules/integrations/worker";

export const dynamic = "force-dynamic";

/**
 * Every minute: reads new school events for subscriptions, delivers what is due (signed, with back-off), runs due sync jobs and
 * does the housekeeping (expired credentials, old counters). Safe to run twice at once: the database claims work with row locks and
 * leases. Each stage is independent. No school or person comes from the request.
 */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  const out = await runIntegrationCron(adminDb());
  return Response.json(out, { status: out.failed.length === 4 ? 500 : 200, headers: { "Cache-Control": "no-store" } });
}
