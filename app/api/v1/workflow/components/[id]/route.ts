import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN, actorOf, workflowFor } from "@/lib/modules/workflow/http";

export const DELETE = tenantRoute<{ id: string }>(ADMIN_PERM, PLUGIN, async ({ ctx, params }) => json(await workflowFor().deleteComponent(actorOf(ctx), params.id)));
