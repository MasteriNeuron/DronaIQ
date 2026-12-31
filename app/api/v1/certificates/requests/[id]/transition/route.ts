import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";

export const POST = tenantRoute<{ id: string }>(
  ["certificates:manage", "certificates:approve", "certificates:request"],
  "core.certificates",
  async ({ req, ctx, params }) => {
    const svc = createCertificateLifecycleService(createAdminClient());
    return json(
      await svc.transitionRequest(
        { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
        params.id,
        await readJson(req),
      ),
    );
  },
);
