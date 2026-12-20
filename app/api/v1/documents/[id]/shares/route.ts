import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { documentsService } from "@/lib/modules/documents/server";
import { shareSchema } from "@/lib/modules/documents/schemas";

export const POST = tenantRoute<{ id: string }>("documents:write", "core.certificates", async ({ req, ctx, params }) => {
  const b = shareSchema.parse(await readJson(req));
  return json(await documentsService().share({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id, b), 201);
});
