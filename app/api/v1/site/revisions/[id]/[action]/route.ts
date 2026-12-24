import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, json, readJson } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createSitePublishingService } from "@/lib/modules/site-publishing/service";
import { decisionInput, emergencyInput, scheduleInput } from "@/lib/modules/site-publishing/schemas";
import { z } from "zod";

/** Workflow transitions: submit, claim, approve, reject, changes, publish, emergency-publish, schedule, cancel-schedule. */
export const POST = tenantRoute<{ id: string; action: string }>("console:website.manage", "core.rbac", async ({ req, ctx, params }) => {
  const id = z.string().uuid().parse(params.id);
  const svc = createSitePublishingService(createAdminClient() as unknown as Rpc);
  const who = { tenantId: ctx.tenantId, userId: ctx.userId };
  const body = async () => readJson(req).catch(() => ({}));
  switch (params.action) {
    case "submit": await svc.submit(who, id); break;
    case "claim": await svc.claim(who, id); break;
    case "approve": await svc.decide(who, id, "approve", decisionInput.parse(await body()).note); break;
    case "reject": await svc.decide(who, id, "reject", decisionInput.parse(await body()).note); break;
    case "changes": await svc.decide(who, id, "changes", decisionInput.parse(await body()).note); break;
    case "publish": await svc.publish(who, id); break;
    case "emergency-publish": await svc.emergencyPublish(who, id, emergencyInput.parse(await body()).reason); break;
    case "schedule": await svc.schedule(who, id, scheduleInput.parse(await body())); break;
    case "cancel-schedule": await svc.cancelSchedule(who, id); break;
    default: throw new ApiError(404, "not_found");
  }
  return json({ ok: true });
});
