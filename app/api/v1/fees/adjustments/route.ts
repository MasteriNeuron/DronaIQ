import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFeesService } from "@/lib/modules/fees/service";
import { assertCampusScope } from "@/lib/modules/campus-scope";

export const POST = tenantRoute("fees:manage", "core.fees", async ({ req, ctx }) => {
  const body = await readJson(req);
  await assertCampusScope(createAdminClient(), ctx, "student", (body as { student_id?: unknown } | null)?.student_id);
  const result = await createFeesService(createAdminClient()).requestAdjustment(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    body,
  );
  return json(result, result.replayed ? 200 : 201);
});
