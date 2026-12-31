import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHrService } from "@/lib/modules/hr/service";

export const POST = tenantRoute<{ id: string }>("payroll:manage", "core.hr", async ({ req, ctx, params }) => {
  const svc = createHrService(createAdminClient());
  const res = await svc.recordLoanRecovery(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
    await readJson(req),
  );
  return json(res);
});
