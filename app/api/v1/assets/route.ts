import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createAssetsService } from "@/lib/modules/assets/service";

export const GET = tenantRoute("campus_ops:read", "core.campus_ops", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createAssetsService(createAdminClient());
  const items = await svc.listAssets(ctx.tenantId, {
    status: url.searchParams.get("status") ?? undefined,
    category: url.searchParams.get("category") ?? undefined,
  });
  return json({ items });
  
});

export const POST = tenantRoute("campus_ops:write", "core.campus_ops", async ({ req, ctx }) => {
  const svc = createAssetsService(createAdminClient());
  const created = await svc.createAsset(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(created, 201);
  
});
