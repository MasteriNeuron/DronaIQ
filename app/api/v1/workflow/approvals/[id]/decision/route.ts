import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { PLUGIN, SELF_PERMS, actorOf, workflowFor } from "@/lib/modules/workflow/http";

export const POST = tenantRoute<{ id: string }>(SELF_PERMS, PLUGIN, async ({ req, ctx, params }) => json(await workflowFor().decideApproval(actorOf(ctx), params.id, await readJson(req))));
