import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createLostFoundService } from "@/lib/modules/lost-found/service";

/** POST { other_id } links this item to its counterpart (lost to found, or found to lost). */
export const POST = tenantRoute<{ id: string }>("lost_found:manage", "core.campus_ops", async ({ req, ctx, params }) => {
  const body = (await readJson(req)) as { other_id?: string; kind?: string };
  if (!body?.other_id) return json({ error: "invalid_request" }, 400);
  const svc = createLostFoundService(createAdminClient());
  const r = body.kind === "found" ? await svc.link({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, body.other_id, params.id, extractAndHashClientIp(req)) : await svc.link({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id, body.other_id, extractAndHashClientIp(req));
  return json(r);
});
