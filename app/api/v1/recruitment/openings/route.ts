import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createRecruitmentService } from "@/lib/modules/recruitment/service";

export const GET = tenantRoute("hr:office", "core.hr", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createRecruitmentService(createAdminClient());
  const items = await svc.listOpenings(ctx.tenantId, {
    status: url.searchParams.get("status") ?? undefined,
  });
  return json({ items });
  
});

export const POST = tenantRoute("hr:office", "core.hr", async ({ req, ctx }) => {
  const svc = createRecruitmentService(createAdminClient());
  const created = await svc.createOpening(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(created, 201);
  
});
