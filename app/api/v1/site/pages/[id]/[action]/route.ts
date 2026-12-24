import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, json, readJson } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createSitePublishingService } from "@/lib/modules/site-publishing/service";
import { renameInput, rollbackInput, unpublishInput, locale } from "@/lib/modules/site-publishing/schemas";
import { z } from "zod";

/** Page-level actions: from-live (snapshot the live page into a draft), unpublish, rollback, rename-slug. */
export const POST = tenantRoute<{ id: string; action: string }>("console:website.manage", "core.rbac", async ({ req, ctx, params }) => {
  const id = z.string().uuid().parse(params.id);
  const svc = createSitePublishingService(createAdminClient() as unknown as Rpc);
  const who = { tenantId: ctx.tenantId, userId: ctx.userId };
  const body = async () => readJson(req).catch(() => ({}));
  switch (params.action) {
    case "from-live": return json({ revision_id: await svc.fromLive(who, id, locale.parse((await body() as { locale?: string }).locale)) }, 201);
    case "unpublish": { const i = unpublishInput.parse(await body()); await svc.unpublish(who, id, i.locale, i.reason); return json({ ok: true }); }
    case "rollback": { const i = rollbackInput.parse(await body()); return json({ revision_id: await svc.rollback(who, id, i) }, 201); }
    case "rename-slug": { await svc.renameSlug(who, id, renameInput.parse(await body()).slug); return json({ ok: true }); }
    default: throw new ApiError(404, "not_found");
  }
});
