import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { PLUGIN, SELF_PERMS, actorOf, queryOf, workflowFor } from "@/lib/modules/workflow/http";

export const GET = tenantRoute(SELF_PERMS, PLUGIN, async ({ req, ctx }) => json(await workflowFor().approvals(actorOf(ctx), queryOf(req))));
