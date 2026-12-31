import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, json, readJson } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createSitePublishingService } from "@/lib/modules/site-publishing/service";

/** `id` is the disclosure id. approve (principal only): publish this exact content; any later edit needs a new approval. withdraw: take it down. */
export const POST = tenantRoute<{ id: string; action: string }>("console:website.manage", "core.rbac", async ({ req, ctx, params }) => {
  const id = z.string().uuid().parse(params.id);
  const svc = createSitePublishingService(createAdminClient() as unknown as Rpc);
  const who = { tenantId: ctx.tenantId, userId: ctx.userId };
  const body = (await readJson(req).catch(() => ({}))) as Record<string, unknown>;
  if (params.action === "approve") { await svc.approveDisclosure(who, id, z.boolean().optional().parse(body.document_public) ?? false); return json({ ok: true }); }
  if (params.action === "withdraw") { await svc.withdrawDisclosure(who, id, z.string().trim().min(3).max(300).parse(body.reason)); return json({ ok: true }); }
  throw new ApiError(404, "not_found");
});
