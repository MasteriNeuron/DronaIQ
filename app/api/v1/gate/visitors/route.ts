import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createGateService } from "@/lib/modules/gate/service";

export const GET = tenantRoute("campus_ops:read", "core.campus_ops", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createGateService(createAdminClient());
  const items = await svc.listVisitors(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    { status: url.searchParams.get("status") ?? undefined },
  );
  return json({ items });
  
});

export const POST = tenantRoute("campus_ops:gate", "core.campus_ops", async ({ req, ctx }) => {
  const svc = createGateService(createAdminClient());
  const created = await svc.createVisitor(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(created, 201);
  
});
