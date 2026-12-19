import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFeesService } from "@/lib/modules/fees/service";

export const POST = tenantRoute<{ id: string }>("fees:approve", "core.fees", async ({ req, ctx, params }) => {
  const result = await createFeesService(createAdminClient()).decideAdjustment(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
    await readJson(req),
  );
  return json(result);
});
