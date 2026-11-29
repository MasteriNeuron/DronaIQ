import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createCertificatesService } from "@/lib/modules/certificates/service";

export const GET = tenantRoute("certificates:manage", "core.certificates", async ({ req, ctx }) =>
  json({ items: await createCertificatesService(createAdminClient()).listTemplates(ctx.tenantId, new URL(req.url).searchParams.get("certificate_type") ?? undefined) }));

/** Templates become certificate HTML, so creating one is a principal decision and the body is validated (allow-listed tags, no attributes). */
export const POST = tenantRoute("certificates:approve", "core.certificates", async ({ req, ctx }) =>
  json(await createCertificatesService(createAdminClient()).createTemplate({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, await readJson(req)), 201));
