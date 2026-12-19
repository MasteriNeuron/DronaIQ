import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFeesService } from "@/lib/modules/fees/service";

export const POST = tenantRoute("fees:manage", "core.fees", async ({ req, ctx }) => {
  const assignment = await createFeesService(createAdminClient()).createAssignment(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json({ assignment }, 201);
});
