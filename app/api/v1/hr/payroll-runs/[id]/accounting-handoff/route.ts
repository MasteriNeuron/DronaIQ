import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHrService } from "@/lib/modules/hr/service";

export const POST = tenantRoute<{ id: string }>("hr:approve", "core.hr", async ({ ctx, params }) => {
  const svc = createHrService(createAdminClient());
  const res = await svc.emitPayrollAccountingHandoff(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
  );
  return json(res);
});
