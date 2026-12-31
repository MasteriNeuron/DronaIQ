import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { documentsService } from "@/lib/modules/documents/server";
import { statusChangeSchema } from "@/lib/modules/documents/schemas";

/** Archive, restore or delete (a soft delete: the record, its versions and its log stay). */
export const POST = tenantRoute<{ id: string }>("documents:write", "core.certificates", async ({ req, ctx, params }) => {
  const b = statusChangeSchema.parse(await readJson(req));
  return json(await documentsService().setStatus({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id, b.to, b.reason));
});
