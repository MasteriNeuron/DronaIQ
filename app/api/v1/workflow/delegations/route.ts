import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { PLUGIN, SELF_PERMS, actorOf, queryOf, workflowFor } from "@/lib/modules/workflow/http";

export const GET = tenantRoute(SELF_PERMS, PLUGIN, async ({ req, ctx }) => json(await workflowFor().delegations(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute(SELF_PERMS, PLUGIN, async ({ req, ctx }) => json(await workflowFor().createDelegation(actorOf(ctx), await readJson(req))));
