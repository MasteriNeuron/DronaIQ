import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFeesService } from "@/lib/modules/fees/service";
import { assertStudentsInCampusScope } from "@/lib/modules/campus-scope";

export const POST = tenantRoute("fees:manage", "core.fees", async ({ req, ctx }) => {
  const body = await readJson(req);
  await assertStudentsInCampusScope(createAdminClient(), ctx, (body as { student_ids?: unknown } | null)?.student_ids);
  const result = await createFeesService(createAdminClient()).generateDemands(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    body,
  );
  return json(result, 201);
});
