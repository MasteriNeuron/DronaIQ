import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";

export const GET = tenantRoute("certificates:manage", "core.certificates", async ({ url, ctx }) => {
  const svc = createCertificateLifecycleService(createAdminClient());
  const view = url.searchParams.get("view");
  if (view === "ledger") {
    const limit = Number(url.searchParams.get("limit") ?? 100);
    return json({ items: await svc.listSerialLedger(ctx.tenantId, url.searchParams.get("type_code") ?? undefined, Number.isFinite(limit) ? limit : 100) });
  }
  return json({ items: await svc.listSerialPolicies(ctx.tenantId) });
});

export const POST = tenantRoute("certificates:approve", "core.certificates", async ({ req, ctx }) => {
  const svc = createCertificateLifecycleService(createAdminClient());
  return json(await svc.upsertSerialPolicy({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, await readJson(req)), 201);
});
