import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";

export const POST = tenantRoute<{ id: string }>("certificates:approve", "core.certificates", async ({ ctx, params }) => {
  const svc = createCertificateLifecycleService(createAdminClient());
  return json(await svc.approveTemplateVersion({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id));
});
