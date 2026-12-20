import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { documentsService, auditOf } from "@/lib/modules/documents/server";
import { updateDocumentSchema } from "@/lib/modules/documents/schemas";

export const GET = tenantRoute<{ id: string }>("documents:read", "core.certificates", async ({ req, ctx, params }) =>
  json(await documentsService().getDocument({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id, auditOf(req))));

export const PATCH = tenantRoute<{ id: string }>("documents:write", "core.certificates", async ({ req, ctx, params }) => {
  const patch = updateDocumentSchema.parse(await readJson(req));
  return json(await documentsService().update({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id, patch));
});
