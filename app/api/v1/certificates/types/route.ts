import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";

export const GET = tenantRoute(["certificates:manage", "certificates:request"], "core.certificates", async ({ url, ctx }) => {
  const svc = createCertificateLifecycleService(createAdminClient());
  const items = await svc.listTypes(ctx.tenantId, url.searchParams.get("category") ?? undefined);
  return json({ items });
});

export const POST = tenantRoute("certificates:approve", "core.certificates", async ({ req, url, ctx }) => {
  const svc = createCertificateLifecycleService(createAdminClient());
  const actor = { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role };
  if (url.searchParams.get("seed") === "true") {
    return json(await svc.seedDefaultTypes(actor), 201);
  }
  return json(await svc.upsertType(actor, await readJson(req)), 201);
});
