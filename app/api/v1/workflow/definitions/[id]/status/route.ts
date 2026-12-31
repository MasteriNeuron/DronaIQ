import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN, actorOf, workflowFor } from "@/lib/modules/workflow/http";

export const POST = tenantRoute<{ id: string }>(ADMIN_PERM, PLUGIN, async ({ req, ctx, params }) => json(await workflowFor().setDefinitionStatus(actorOf(ctx), params.id, await readJson(req))));
