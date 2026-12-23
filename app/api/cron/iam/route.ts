import { cronAuthorized } from "@/lib/security/cron";
import { call } from "@/lib/db/rpc";
import { adminDb } from "@/core/wiring";
import { iamFor } from "@/lib/modules/iam/http";

export const dynamic = "force-dynamic";

/** Hourly: ends access requests, grants and extra roles that ran out, school by school. A school that fails does not stop the others. */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  const svc = iamFor(), out = { schools: 0, schoolsFailed: 0 };
  try {
    for (const tenantId of (await call<string[] | null>(adminDb(), "tenants_with_plugin", { p_plugin: "core.rbac" })) ?? []) {
      try { await svc.sweep(tenantId); out.schools++; } catch { out.schoolsFailed++; }
    }
    return Response.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "failed" }, { status: 500 }); }
}
