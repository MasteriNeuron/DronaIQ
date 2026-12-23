import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN, actorOf, queryOf, workflowFor } from "@/lib/modules/workflow/http";

export const GET = tenantRoute(ADMIN_PERM, PLUGIN, async ({ req, ctx }) => json(await workflowFor().definitions(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute(ADMIN_PERM, PLUGIN, async ({ req, ctx }) => json(await workflowFor().createDefinition(actorOf(ctx), await readJson(req))));
