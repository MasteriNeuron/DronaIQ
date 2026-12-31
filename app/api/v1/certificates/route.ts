import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createCertificatesService } from "@/lib/modules/certificates/service";

export const GET = tenantRoute("certificates:manage", "core.certificates", async ({ req, ctx }) => {
    const url = new URL(req.url);
    const svc = createCertificatesService(createAdminClient());
    const limitParam = Number(url.searchParams.get("limit") ?? 50);
    const items = await svc.list({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, {
      status: url.searchParams.get("status") ?? undefined,
      certificate_type: url.searchParams.get("certificate_type") ?? undefined,
      limit: Number.isFinite(limitParam) ? limitParam : 50,
    });
    return json({ items });
});

export const POST = tenantRoute("certificates:manage", "core.certificates", async ({ req, ctx }) => {
    const svc = createCertificatesService(createAdminClient());
    const created = await svc.create(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      await readJson(req),
    );
    return json(created, 201);
});
