import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createHomeworkService } from "@/lib/modules/homework/service";

export const POST = tenantRoute<{ id: string }>("homework:submit", "core.homework", async ({ req, ctx, params }) => {
    const { id } = params;
    const svc = createHomeworkService(createAdminClient());
    return json(
      await svc.submit({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id, await readJson(req)),
      201,
    );
});
