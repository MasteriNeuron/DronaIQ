import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";
import { bulkIssue } from "@/lib/modules/documents/bulk";
import { bulkIssueSchema } from "@/lib/modules/documents/schemas";
import { registerCertificateQuietly } from "@/lib/modules/documents/server";

/** Issues up to 100 approved requests (principal only), then makes each certificate's file appear in the vault. */
export const POST = tenantRoute("certificates:approve", "core.certificates", async ({ req, ctx }) => {
  const body = bulkIssueSchema.parse(await readJson(req));
  const actor = { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role };
  const svc = createCertificateLifecycleService(createAdminClient());
  return json(await bulkIssue(svc, actor, body, (certId) => registerCertificateQuietly({ tenantId: ctx.tenantId, userId: ctx.userId }, certId)));
});
