import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createPayrollService } from "@/lib/modules/payroll/service";

export const GET = tenantRoute("hr:staff", "core.hr", async ({ ctx }) => {
  const svc = createPayrollService(createAdminClient());
  const items = await svc.listMySlips({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    role: ctx.role,
  });
  return json({ items });
  
});
