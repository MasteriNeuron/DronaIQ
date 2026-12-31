import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, json, readJson } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createLegacyCutoverService } from "@/lib/modules/site-assets/legacy";

/** `id` is the cutover run. execute: queue the move out of public storage. cancel: drop a planned run. rollback: restore the stored bytes only (never re-publishes). */
export const POST = tenantRoute<{ id: string; action: string }>("console:website.manage", "core.rbac", async ({ req, ctx, params }) => {
  const id = z.string().uuid().parse(params.id);
  const svc = createLegacyCutoverService(createAdminClient() as unknown as Rpc);
  const who = { tenantId: ctx.tenantId, userId: ctx.userId };
  if (params.action === "execute") return json({ queued: await svc.execute(who, id) });
  if (params.action === "cancel") { await svc.cancel(who, id); return json({ ok: true }); }
  if (params.action === "rollback") {
    const body = (await readJson(req).catch(() => ({}))) as Record<string, unknown>;
    await svc.rollback(who, id, z.string().trim().min(3).max(300).parse(body.reason), body.acknowledge_exposure === true);
    return json({ ok: true });
  }
  throw new ApiError(404, "not_found");
});
