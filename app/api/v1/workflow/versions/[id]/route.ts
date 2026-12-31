import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN, actorOf, workflowFor } from "@/lib/modules/workflow/http";

export const GET = tenantRoute<{ id: string }>(ADMIN_PERM, PLUGIN, async ({ ctx, params }) => json(await workflowFor().version(actorOf(ctx), params.id)));
export const PATCH = tenantRoute<{ id: string }>(ADMIN_PERM, PLUGIN, async ({ req, ctx, params }) => json(await workflowFor().updateVersion(actorOf(ctx), params.id, await readJson(req))));
