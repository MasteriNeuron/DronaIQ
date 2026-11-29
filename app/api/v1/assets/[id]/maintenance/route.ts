import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createAssetsService } from "@/lib/modules/assets/service";

export const GET = tenantRoute<{ id: string }>("campus_ops:read", "core.campus_ops", async ({ ctx, params }) => {
  const { id } = params;
  const svc = createAssetsService(createAdminClient());
  return json({ items: await svc.listMaintenance(ctx.tenantId, id) });
  
});

export const POST = tenantRoute<{ id: string }>("campus_ops:write", "core.campus_ops", async ({ req, ctx, params }) => {
  const { id } = params;
  const svc = createAssetsService(createAdminClient());
  const created = await svc.createMaintenance(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    id,
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(created, 201);
  
});
