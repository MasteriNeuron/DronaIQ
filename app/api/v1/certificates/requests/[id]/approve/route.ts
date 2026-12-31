import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";

const approveBody = z.object({
  reason: z.string().trim().max(500).optional(),
  override_reason: z.string().trim().min(3).max(500).optional(),
}).strict().default({});

export const POST = tenantRoute<{ id: string }>("certificates:approve", "core.certificates", async ({ req, ctx, params }) => {
  const raw = await readJson(req).catch(() => ({}));
  const parsed = approveBody.parse(raw);
  const svc = createCertificateLifecycleService(createAdminClient());
  return json(
    await svc.approveRequest(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      params.id,
      { reason: parsed.reason, overrideReason: parsed.override_reason },
    ),
  );
});
