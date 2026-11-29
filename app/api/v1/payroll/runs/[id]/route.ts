import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createPayrollService } from "@/lib/modules/payroll/service";

export const GET = tenantRoute<{ id: string }>("payroll:manage", "core.hr", async ({ ctx, params }) => {
  const { id } = params;
  const svc = createPayrollService(createAdminClient());
  return json(await svc.getRunById(ctx.tenantId, id));
  
});
