import { cronAuthorized } from "@/lib/security/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteFormsService } from "@/lib/modules/site-forms/service";

export const dynamic = "force-dynamic";

/** Every few minutes: receipts are made to agree with the event outbox, and answers past their retention date are erased. State is in the database, so a repeat does nothing new. */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try { return Response.json(await createSiteFormsService(createAdminClient() as unknown as Rpc).runMaintenance(), { headers: { "Cache-Control": "no-store" } }); }
  catch { return Response.json({ error: "failed" }, { status: 500 }); }
}
