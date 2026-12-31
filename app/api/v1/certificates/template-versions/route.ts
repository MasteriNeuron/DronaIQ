import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";

export const GET = tenantRoute("certificates:manage", "core.certificates", async ({ url, ctx }) => {
  const svc = createCertificateLifecycleService(createAdminClient());
  const items = await svc.listTemplateVersions(ctx.tenantId, {
    type_code: url.searchParams.get("type_code") ?? undefined,
    approval_status: url.searchParams.get("approval_status") ?? undefined,
  });
  return json({ items });
});

export const POST = tenantRoute("certificates:manage", "core.certificates", async ({ req, ctx }) => {
  const svc = createCertificateLifecycleService(createAdminClient());
  const created = await svc.createTemplateVersion(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json(created, 201);
});
