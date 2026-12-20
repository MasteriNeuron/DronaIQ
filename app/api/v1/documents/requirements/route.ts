import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { documentsService } from "@/lib/modules/documents/server";
import { requirementSchema } from "@/lib/modules/documents/schemas";

export const POST = tenantRoute("documents:admin", "core.certificates", async ({ req, ctx }) =>
  json(await documentsService().setRequirement({ tenantId: ctx.tenantId, userId: ctx.userId }, requirementSchema.parse(await readJson(req)))));
