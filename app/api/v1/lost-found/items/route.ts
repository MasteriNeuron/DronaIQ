import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createLostFoundService } from "@/lib/modules/lost-found/service";

export const GET = tenantRoute("lost_found:report", "core.campus_ops", async ({ url, ctx }) => {
  const g = (k: string) => url.searchParams.get(k) ?? undefined;
  const items = await createLostFoundService(createAdminClient()).list({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, { kind: g("kind") as never, status: g("status"), category: g("category") as never, limit: Number(g("limit")) || undefined, offset: Number(g("offset")) || undefined });
  return json({ items });
});

export const POST = tenantRoute("lost_found:report", "core.campus_ops", async ({ req, ctx }) =>
  json(await createLostFoundService(createAdminClient()).report({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, await readJson(req), extractAndHashClientIp(req)), 201));
