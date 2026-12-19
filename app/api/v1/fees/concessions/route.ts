import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFeesService } from "@/lib/modules/fees/service";

export const GET = tenantRoute("fees:read", "core.fees", async ({ ctx }) => {
  const items = await createFeesService(createAdminClient()).listConcessionPolicies(ctx.tenantId);
  return json({ items });
});

export const POST = tenantRoute("fees:approve", "core.fees", async ({ req, ctx }) => {
  const policy = await createFeesService(createAdminClient()).createConcessionPolicy(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json({ policy }, 201);
});
