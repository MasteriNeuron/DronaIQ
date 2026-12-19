import { cronAuthorized } from "@/lib/security/cron";
import { domainsService } from "@/lib/modules/site-domains/runtime";

export const dynamic = "force-dynamic";

/** Every few minutes: checks domains that are due (ownership, routing, certificate, renewal window) and lapses unproven claims. State lives in the database, so a repeat is harmless. */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try { return Response.json(await domainsService().runChecks(), { headers: { "Cache-Control": "no-store" } }); }
  catch { return Response.json({ error: "failed" }, { status: 500 }); }
}
