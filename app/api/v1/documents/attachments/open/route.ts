import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { documentsService, auditOf } from "@/lib/modules/documents/server";

const body = z.object({ token: z.string().min(20).max(80) });

/** Module 18 contract (recipient): opens an attachment token as the signed-in recipient. Always 200; `ok:false` carries the reason (expired, revoked, used_up, access_withdrawn, not_found). */
export const POST = tenantRoute("documents:read", "core.certificates", async ({ req, ctx }) => {
  const b = body.parse(await readJson(req));
  return json(await documentsService().openAttachment({ tenantId: ctx.tenantId, userId: ctx.userId }, b.token, auditOf(req)));
});
