import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createCertificatesService } from "@/lib/modules/certificates/service";

export const GET = tenantRoute<{ id: string }>("certificates:manage", "core.certificates", async ({ ctx, params }) => {
    const { id } = params;
    const svc = createCertificatesService(createAdminClient());
    return json({ items: await svc.getVerificationLogs({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id) });
});
