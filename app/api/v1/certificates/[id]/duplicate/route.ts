import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createCertificatesService } from "@/lib/modules/certificates/service";

export const POST = tenantRoute<{ id: string }>("certificates:approve", "core.certificates", async ({ ctx, params }) => {
    const { id } = params;
    const svc = createCertificatesService(createAdminClient());
    return json(await svc.duplicate({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id), 201);
});
