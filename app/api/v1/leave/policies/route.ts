import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createLeaveService } from "@/lib/modules/leave/service";

export const GET = tenantRoute("hr:staff", "core.hr", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createLeaveService(createAdminClient());
  const items = await svc.listPolicies(
    ctx.tenantId,
    url.searchParams.get("academic_session_id") ?? undefined,
  );
  return json({ items });
  
});

export const POST = tenantRoute("hr:office", "core.hr", async ({ req, ctx }) => {
  const svc = createLeaveService(createAdminClient());
  const created = await svc.upsertPolicy(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(created, 201);
  
});
