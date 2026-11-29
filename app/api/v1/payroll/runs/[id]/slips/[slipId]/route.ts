import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createPayrollService } from "@/lib/modules/payroll/service";

export const PATCH = tenantRoute<{ id: string; slipId: string }>("payroll:manage", "core.hr", async ({ req, ctx, params }) => {
  const { id, slipId } = params;
  const svc = createPayrollService(createAdminClient());
  return json(
    await svc.updateSlip(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
      slipId,
      await readJson(req),
      extractAndHashClientIp(req),
    ),
  );
  
});
