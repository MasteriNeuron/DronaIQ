import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createComplaintsService } from "@/lib/modules/complaints/service";

export const GET = tenantRoute("desk:submit", "core.campus_ops", async ({ url, ctx }) => {
  const items = await createComplaintsService(createAdminClient()).list(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    { status: url.searchParams.get("status") ?? undefined, category: url.searchParams.get("category") ?? undefined, limit: Number(url.searchParams.get("limit")) || undefined, offset: Number(url.searchParams.get("offset")) || undefined },
  );
  return json({ items });
});

export const POST = tenantRoute("desk:submit", "core.campus_ops", async ({ req, ctx }) =>
  json(await createComplaintsService(createAdminClient()).create({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, await readJson(req), extractAndHashClientIp(req)), 201));
