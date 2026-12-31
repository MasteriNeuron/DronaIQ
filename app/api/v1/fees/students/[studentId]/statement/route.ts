import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createFeesService } from "@/lib/modules/fees/service";
import { assertCampusScope } from "@/lib/modules/campus-scope";

export const GET = tenantRoute<{ studentId: string }>(["fees:read", "fees:read_own"], "core.fees", async ({ url, ctx, params }) => {
  await assertCampusScope(createAdminClient(), ctx, "student", params.studentId);
  const statement = await createFeesService(createAdminClient()).getStudentStatement(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.studentId,
    url.searchParams.get("as_of") ?? undefined,
  );
  return json(statement);
});
