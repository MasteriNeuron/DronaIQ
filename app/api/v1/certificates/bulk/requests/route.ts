import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";
import { bulkCreateRequests } from "@/lib/modules/documents/bulk";
import { bulkRequestSchema } from "@/lib/modules/documents/schemas";

/** Creates and submits one request per student (up to 200). Per-student results; a failure for one never stops the others. */
export const POST = tenantRoute("certificates:manage", "core.certificates", async ({ req, ctx }) => {
  const body = bulkRequestSchema.parse(await readJson(req));
  const svc = createCertificateLifecycleService(createAdminClient());
  return json(await bulkCreateRequests(svc, { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, body));
});
