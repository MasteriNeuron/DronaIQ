import { cronAuthorized } from "@/lib/security/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createAdmissionsWorkers } from "@/lib/modules/admissions-crm/workers";
import { runtimePorts } from "@/lib/modules/admissions-crm/runtime";

export const dynamic = "force-dynamic";

/** Every few minutes: expire unanswered offers (and promote the waitlist), push queued hand-offs and parent messages through their ports, and erase data past its retention date. All state lives in the database, so a repeat does nothing new. */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try { return Response.json(await createAdmissionsWorkers(createAdminClient() as unknown as Rpc, runtimePorts()).runAll(), { headers: { "Cache-Control": "no-store" } }); }
  catch { return Response.json({ error: "failed" }, { status: 500 }); }
}
