import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createLostFoundService } from "@/lib/modules/lost-found/service";

export const GET = tenantRoute<{ id: string }>("lost_found:manage", "core.campus_ops", async ({ ctx, params }) =>
  json({ items: await createLostFoundService(createAdminClient()).listClaims({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id) }));

export const POST = tenantRoute<{ id: string }>("lost_found:report", "core.campus_ops", async ({ req, ctx, params }) =>
  json(await createLostFoundService(createAdminClient()).claim({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id, await readJson(req), extractAndHashClientIp(req)), 201));
