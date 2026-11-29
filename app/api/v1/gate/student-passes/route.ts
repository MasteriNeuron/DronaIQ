import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createGateService } from "@/lib/modules/gate/service";

export const GET = tenantRoute("campus_ops:self_service", "core.campus_ops", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createGateService(createAdminClient());
  const items = await svc.listStudentPasses(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    {
      student_id: url.searchParams.get("student_id") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
    },
  );
  return json({ items });
  
});

export const POST = tenantRoute("campus_ops:read", "core.campus_ops", async ({ req, ctx }) => {
  const svc = createGateService(createAdminClient());
  const created = await svc.createStudentPass(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(created, 201);
  
});
