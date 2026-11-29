import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createCertificatesService } from "@/lib/modules/certificates/service";

export const POST = tenantRoute<{ id: string }>("certificates:approve", "core.certificates", async ({ req, ctx, params }) => {
    const { id } = params;
    const svc = createCertificatesService(createAdminClient());
    return json(
      await svc.reject({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id, await readJson(req)),
    );
});
