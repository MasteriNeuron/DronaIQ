import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createPayrollService } from "@/lib/modules/payroll/service";

export const POST = tenantRoute<{ id: string }>("payroll:manage", "core.hr", async ({ req, ctx, params }) => {
  const { id } = params;
  const svc = createPayrollService(createAdminClient());
  return json(
    await svc.transitionRun(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
      "submit",
      extractAndHashClientIp(req),
    ),
  );
  
});
