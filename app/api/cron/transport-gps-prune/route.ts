import { createAdminClient } from "@/lib/supabase/admin";
import { cronAuthorized } from "@/lib/security/cron";

/**
 * Physically deletes expired GPS pings. Authenticated like the other crons (Bearer CRON_SECRET, constant-time compare).
 * Schedule at least hourly; the daily cron also calls the same function as a backstop. Idempotent and batch-bounded.
 */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  const { data, error } = await createAdminClient().rpc("transport_prune_gps_events", { p_batch: 5000, p_max_batches: 20 });
  if (error) return Response.json({ error: "failed" }, { status: 500 });
  return Response.json(data, { headers: { "Cache-Control": "no-store" } });
}
