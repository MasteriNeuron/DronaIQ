import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";

export const GET = tenantRoute(["certificates:manage", "certificates:request", "certificates:clear_fees"], "core.certificates", async ({ url, ctx }) => {
  const svc = createCertificateLifecycleService(createAdminClient());
  const limit = Number(url.searchParams.get("limit") ?? 50);
  const offset = Number(url.searchParams.get("offset") ?? 0);
  return json(
    await svc.listRequests(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      {
        status: url.searchParams.get("status") ?? undefined,
        type_code: url.searchParams.get("type_code") ?? undefined,
        limit: Number.isFinite(limit) ? limit : 50,
        offset: Number.isFinite(offset) ? offset : 0,
      },
    ),
  );
});

export const POST = tenantRoute(["certificates:manage", "certificates:request"], "core.certificates", async ({ req, ctx }) => {
  const svc = createCertificateLifecycleService(createAdminClient());
  const result = await svc.createRequest(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json(result, result.replayed ? 200 : 201);
});
