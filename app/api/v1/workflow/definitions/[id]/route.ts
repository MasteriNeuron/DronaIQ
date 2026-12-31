import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN, actorOf, workflowFor } from "@/lib/modules/workflow/http";

export const GET = tenantRoute<{ id: string }>(ADMIN_PERM, PLUGIN, async ({ ctx, params }) => json(await workflowFor().definition(actorOf(ctx), params.id)));
