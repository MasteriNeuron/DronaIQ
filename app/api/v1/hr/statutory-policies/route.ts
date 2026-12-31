import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHrService } from "@/lib/modules/hr/service";

export const GET = tenantRoute("hr:office", "core.hr", async ({ ctx }) => {
  const svc = createHrService(createAdminClient());
  return json({ items: await svc.listStatutoryPolicies(ctx.tenantId) });
});

export const POST = tenantRoute("hr:approve", "core.hr", async ({ req, ctx }) => {
  const svc = createHrService(createAdminClient());
  const policy = await svc.createStatutoryPolicy(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json(policy, 201);
});
