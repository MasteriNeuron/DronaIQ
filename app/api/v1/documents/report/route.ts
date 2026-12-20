import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { documentsService } from "@/lib/modules/documents/server";

export const GET = tenantRoute("documents:admin", "core.certificates", async ({ ctx }) => json(await documentsService().report({ tenantId: ctx.tenantId, userId: ctx.userId })));
