import { cronAuthorized } from "@/lib/security/cron";
import { workflowFor } from "@/lib/modules/workflow/http";

export const dynamic = "force-dynamic";

/**
 * Every minute: picks up new events, runs due steps, then does the timekeeping (schedules, reminders, escalation, SLA, retention).
 * Safe to call from several places at once: the database claims work with row locks, so no step runs twice. Each stage is independent,
 * so one failing does not stop the others. No school or person comes from the request.
 */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  const svc = workflowFor(), out: Record<string, unknown> = {}, failed: string[] = [];
  const worker = `cron-${Date.now().toString(36)}`;
  for (const [name, run] of [["ingest", () => svc.ingest()], ["work", () => svc.work(worker)], ["tick", () => svc.tick()], ["work_after_tick", () => svc.work(worker)]] as const) {
    try { out[name] = await run(); } catch { failed.push(name); }
  }
  return Response.json({ ...out, failed }, { status: failed.length === 4 ? 500 : 200, headers: { "Cache-Control": "no-store" } });
}
