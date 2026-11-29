import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createHomeworkService } from "@/lib/modules/homework/service";

export const GET = tenantRoute<{ id: string }>("homework:manage", "core.homework", async ({ ctx, params }) => {
    const { id } = params;
    const svc = createHomeworkService(createAdminClient());
    return json(await svc.listSubmissions({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id));
});
