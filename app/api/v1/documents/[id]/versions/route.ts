import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { documentsService } from "@/lib/modules/documents/server";
import { beginUploadSchema } from "@/lib/modules/documents/schemas";

/** Starts an upload: records the expected size and SHA-256 and returns a one-time signed upload URL. The new version is not live yet. */
export const POST = tenantRoute<{ id: string }>("documents:write", "core.certificates", async ({ req, ctx, params }) => {
  const b = beginUploadSchema.parse(await readJson(req));
  return json(await documentsService().beginUpload({ tenantId: ctx.tenantId, userId: ctx.userId }, params.id, b), 201);
});
