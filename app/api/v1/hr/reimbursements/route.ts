import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHrService } from "@/lib/modules/hr/service";

export const POST = tenantRoute("hr:staff", "core.hr", async ({ req, ctx }) => {
  const svc = createHrService(createAdminClient());
  const res = await svc.submitReimbursement(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json(res, res.replayed ? 200 : 201);
});
