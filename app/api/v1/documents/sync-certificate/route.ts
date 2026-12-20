import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { documentsService } from "@/lib/modules/documents/server";

const body = z.object({ certificate_id: z.string().uuid() });

/** Makes a certificate's generated or signed file appear in the vault. Idempotent. */
export const POST = tenantRoute("documents:admin", "core.certificates", async ({ req, ctx }) => {
  const b = body.parse(await readJson(req));
  return json(await documentsService().registerCertificate({ tenantId: ctx.tenantId, userId: ctx.userId }, b.certificate_id));
});
