import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { HDK_PERM, PLUGIN, actorOf, hdkFor } from "@/lib/modules/helpdesk/http";

export const GET = tenantRoute<{ id: string }>(HDK_PERM, PLUGIN, async ({ ctx, params }) => json(await hdkFor().service(actorOf(ctx), params.id)));
export const PATCH = tenantRoute<{ id: string }>(HDK_PERM, PLUGIN, async ({ req, ctx, params }) => json(await hdkFor().updateService(actorOf(ctx), params.id, await readJson(req))));
