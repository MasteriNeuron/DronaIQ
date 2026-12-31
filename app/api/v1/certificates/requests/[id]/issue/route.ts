import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";
import { registerCertificateQuietly } from "@/lib/modules/documents/server";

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
  // Best effort: the certificate is already issued either way; the vault entry is created again by the sync route if this fails.
  const certId = (result as { certificate?: { id?: string } }).certificate?.id;
  if (certId) await registerCertificateQuietly({ tenantId: ctx.tenantId, userId: ctx.userId }, certId);
  return json(result, result.replayed ? 200 : 201);
});
