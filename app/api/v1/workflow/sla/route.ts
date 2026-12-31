import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ADMIN_PERM, PLUGIN, actorOf, workflowFor } from "@/lib/modules/workflow/http";

export const GET = tenantRoute(ADMIN_PERM, PLUGIN, async ({ ctx }) => json(await workflowFor().slaPolicies(actorOf(ctx))));
export const PUT = tenantRoute(ADMIN_PERM, PLUGIN, async ({ req, ctx }) => json(await workflowFor().setSla(actorOf(ctx), await readJson(req))));
