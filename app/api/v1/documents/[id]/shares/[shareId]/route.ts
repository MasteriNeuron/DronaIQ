import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { documentsService } from "@/lib/modules/documents/server";

export const DELETE = tenantRoute<{ id: string; shareId: string }>("documents:write", "core.certificates", async ({ ctx, params }) =>
  json(await documentsService().revokeShare({ tenantId: ctx.tenantId, userId: ctx.userId }, params.shareId)));
