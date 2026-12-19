import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, json, readJson } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createSitePublishingService } from "@/lib/modules/site-publishing/service";

/** `id` is the announcement id. authorise: make a published, everyone-addressed announcement public (principal only). withdraw: take it down. */
export const POST = tenantRoute<{ id: string; action: string }>("console:website.manage", "core.rbac", async ({ req, ctx, params }) => {
  const id = z.string().uuid().parse(params.id);
  const svc = createSitePublishingService(createAdminClient() as unknown as Rpc);
  const who = { tenantId: ctx.tenantId, userId: ctx.userId };
  const body = (await readJson(req).catch(() => ({}))) as Record<string, unknown>;
  if (params.action === "authorise") return json({ slug: await svc.authoriseCircular(who, id, z.string().datetime().nullish().parse(body.public_until)) });
  if (params.action === "withdraw") { await svc.withdrawCircular(who, id, z.string().trim().min(3).max(300).parse(body.reason)); return json({ ok: true }); }
  throw new ApiError(404, "not_found");
});
