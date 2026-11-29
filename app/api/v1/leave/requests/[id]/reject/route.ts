import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createLeaveService } from "@/lib/modules/leave/service";

export const POST = tenantRoute<{ id: string }>("hr:office", "core.hr", async ({ req, ctx, params }) => {
  const { id } = params;
  const body = req.headers.get("content-length") === "0" ? {} : await readJson(req).catch(() => ({}));
  const svc = createLeaveService(createAdminClient());
  return json(
    await svc.rejectRequest(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
      body,
      extractAndHashClientIp(req),
    ),
  );
  
});
