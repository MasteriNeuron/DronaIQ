import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createLeaveService } from "@/lib/modules/leave/service";

export const GET = tenantRoute("hr:staff", "core.hr", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createLeaveService(createAdminClient());
  const items = await svc.listBalances(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    {
      academic_session_id: url.searchParams.get("academic_session_id") ?? undefined,
      staff_id: url.searchParams.get("staff_id") ?? undefined,
    },
  );
  return json({ items });
  
});
