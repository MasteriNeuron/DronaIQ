import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { HDK_PERM, PLUGIN, actorOf, hdkFor } from "@/lib/modules/helpdesk/http";

export const GET = tenantRoute(HDK_PERM, PLUGIN, async ({ ctx }) => json(await hdkFor().slaPolicies(actorOf(ctx))));
export const POST = tenantRoute(HDK_PERM, PLUGIN, async ({ req, ctx }) => json(await hdkFor().createSlaPolicy(actorOf(ctx), await readJson(req))));
