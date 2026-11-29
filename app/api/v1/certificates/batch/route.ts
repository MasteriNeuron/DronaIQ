import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createCertificatesService } from "@/lib/modules/certificates/service";

export const POST = tenantRoute("certificates:approve", "core.certificates", async ({ req, ctx }) => {
    const svc = createCertificatesService(createAdminClient());
    const result = await svc.batchIssue(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      await readJson(req),
    );
    return json(result, 201);
});
