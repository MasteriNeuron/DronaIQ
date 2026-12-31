import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { documentsService } from "@/lib/modules/documents/server";
import { confirmUploadSchema } from "@/lib/modules/documents/schemas";

/** Finishes an upload: the server reads the stored object back and the version goes live only if it matches what was declared. */
export const POST = tenantRoute<{ id: string }>("documents:write", "core.certificates", async ({ req, ctx }) => {
  const b = confirmUploadSchema.parse(await readJson(req));
  return json(await documentsService().confirmUpload({ tenantId: ctx.tenantId, userId: ctx.userId }, b.version_id));
});
