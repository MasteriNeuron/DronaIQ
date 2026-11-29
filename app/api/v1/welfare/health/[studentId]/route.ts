import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createWelfareService } from "@/lib/modules/welfare/service";

export const GET = tenantRoute<{ studentId: string }>("campus_life:read", "core.campus_life", async ({ ctx, params }) => {
  const { studentId } = params;
  const svc = createWelfareService(createAdminClient());
  return json(
    await svc.getHealthProfile(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      studentId,
    ),
  );
  
});

export const PUT = tenantRoute<{ studentId: string }>("campus_life:manage", "core.campus_life", async ({ req, ctx, params }) => {
  const { studentId } = params;
  const svc = createWelfareService(createAdminClient());
  return json(
    await svc.upsertHealthProfile(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      studentId,
      await readJson(req),
      extractAndHashClientIp(req),
    ),
  );
  
});
