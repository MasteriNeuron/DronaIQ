import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createPayrollService } from "@/lib/modules/payroll/service";

export const GET = tenantRoute("payroll:manage", "core.hr", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const yearParam = url.searchParams.get("pay_year");
  const payYear = yearParam ? Number(yearParam) : undefined;
  const svc = createPayrollService(createAdminClient());
  const items = await svc.listRuns(ctx.tenantId, {
    pay_year: payYear && Number.isInteger(payYear) ? payYear : undefined,
    status: url.searchParams.get("status") ?? undefined,
  });
  return json({ items });
  
});
