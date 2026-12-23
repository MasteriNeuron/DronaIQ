import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN, SELF_PERMS, actorOf, queryOf, workflowFor } from "@/lib/modules/workflow/http";

export const GET = tenantRoute(SELF_PERMS, PLUGIN, async ({ req, ctx }) => json(await workflowFor().tasks(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute(ADMIN_PERM, PLUGIN, async ({ req, ctx }) => json(await workflowFor().createTask(actorOf(ctx), await readJson(req))));
