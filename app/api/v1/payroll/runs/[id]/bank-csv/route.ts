import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPayrollService } from "@/lib/modules/payroll/service";

export const GET = tenantRoute<{ id: string }>("payroll:manage", "core.hr", async ({ req, ctx, params }) => {
  const { id } = params;
  const svc = createPayrollService(createAdminClient());
  const csv = await svc.exportBankCsv(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    id,
    extractAndHashClientIp(req),
  );
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="neft-payroll-${id}.csv"`,
      "Cache-Control": "no-store",
    },
  });
  
});
