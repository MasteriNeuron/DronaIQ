import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createHomeworkService } from "@/lib/modules/homework/service";

export const POST = tenantRoute<{ id: string; submissionId: string }>("homework:manage", "core.homework", async ({ req, ctx, params }) => {
    const { id, submissionId } = params;
    const svc = createHomeworkService(createAdminClient());
    return json(
      await svc.grade(
        { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
        id,
        submissionId,
        await readJson(req),
      ),
    );
});
