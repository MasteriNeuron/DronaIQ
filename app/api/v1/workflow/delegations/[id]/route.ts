import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { PLUGIN, SELF_PERMS, actorOf, workflowFor } from "@/lib/modules/workflow/http";

export const DELETE = tenantRoute<{ id: string }>(SELF_PERMS, PLUGIN, async ({ ctx, params }) => json(await workflowFor().revokeDelegation(actorOf(ctx), params.id)));
