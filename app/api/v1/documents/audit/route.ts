import { tenantRoute } from "@/lib/api/v1";
import { json, filtersFrom, pageFrom } from "@/lib/api/errors";
import { documentsService } from "@/lib/modules/documents/server";

export const GET = tenantRoute("documents:audit", "core.certificates", async ({ url, ctx }) =>
  json(await documentsService().audit({ tenantId: ctx.tenantId, userId: ctx.userId }, { ...filtersFrom(url, ["document_id", "actor_user_id", "action", "outcome"]), limit: pageFrom(url).limit })));
