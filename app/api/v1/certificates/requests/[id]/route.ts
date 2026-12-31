import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";

export const GET = tenantRoute<{ id: string }>(
  ["certificates:manage", "certificates:request", "certificates:clear_fees"],
  "core.certificates",
  async ({ ctx, params }) => {
    const svc = createCertificateLifecycleService(createAdminClient());
    return json(await svc.getRequestDetail({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id));
  },
);
