import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createPayrollService } from "@/lib/modules/payroll/service";

export const GET = tenantRoute("hr:staff", "core.hr", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createPayrollService(createAdminClient());
  const items = await svc.listStructures(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    {
      staff_id: url.searchParams.get("staff_id") ?? undefined,
      active_only: url.searchParams.get("active_only") === "true",
    },
  );
  return json({ items });
  
});

export const POST = tenantRoute("payroll:manage", "core.hr", async ({ req, ctx }) => {
  const svc = createPayrollService(createAdminClient());
  const created = await svc.upsertStructure(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(created, 201);
  
});
