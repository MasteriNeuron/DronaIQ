import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createLeaveService } from "@/lib/modules/leave/service";

export const POST = tenantRoute<{ id: string }>("hr:staff", "core.hr", async ({ req, ctx, params }) => {
  const { id } = params;
  const svc = createLeaveService(createAdminClient());
  return json(
    await svc.cancelRequest(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
      extractAndHashClientIp(req),
    ),
  );
  
});
