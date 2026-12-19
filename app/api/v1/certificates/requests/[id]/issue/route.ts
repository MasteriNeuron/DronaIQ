import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";

const issueBody = z.object({
  require_signature: z.boolean().default(false),
}).strict().default({ require_signature: false });

export const POST = tenantRoute<{ id: string }>("certificates:approve", "core.certificates", async ({ req, ctx, params }) => {
  const raw = await readJson(req).catch(() => ({}));
  const parsed = issueBody.parse(raw);
  const svc = createCertificateLifecycleService(createAdminClient());
  const result = await svc.issueFromRequest(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
    { requireSignature: parsed.require_signature },
  );
  return json(result, result.replayed ? 200 : 201);
});
