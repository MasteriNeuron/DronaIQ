import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHrService } from "@/lib/modules/hr/service";

export const POST = tenantRoute("hr:office", "core.hr", async ({ req, ctx }) => {
  const svc = createHrService(createAdminClient());
  const record = await svc.upsertEmployeeRecord(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json(record);
});

export const GET = tenantRoute("hr:office", "core.hr", async ({ ctx }) => {
  const svc = createHrService(createAdminClient());
  return json(await svc.listEmployeeRecords({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }));
});
