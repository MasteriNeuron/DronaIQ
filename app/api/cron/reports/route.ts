import { cronAuthorized } from "@/lib/security/cron";
import { call } from "@/lib/db/rpc";
import { adminDb } from "@/core/wiring";
import { reportingFor } from "@/lib/modules/reporting/http";

export const dynamic = "force-dynamic";

/** Hourly: runs every scheduled report that is due, school by school, as the schedule's owner, and removes snapshots past their 30 days. A school that fails does not stop the others. */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  const svc = reportingFor(), out = { schools: 0, ran: 0, failed: 0, schoolsFailed: 0 };
  try {
    for (const tenantId of (await call<string[] | null>(adminDb(), "tenants_with_plugin", { p_plugin: "core.mis_reports" })) ?? []) {
      try { const r = await svc.runDue(tenantId); out.schools++; out.ran += r.ran; out.failed += r.failed; }
      catch { out.schoolsFailed++; }
    }
    return Response.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "failed" }, { status: 500 }); }
}
