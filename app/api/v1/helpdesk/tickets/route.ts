import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { HDK_PERM, PLUGIN, actorOf, hdkFor, queryOf } from "@/lib/modules/helpdesk/http";

export const GET = tenantRoute(HDK_PERM, PLUGIN, async ({ req, ctx }) => json(await hdkFor().tickets(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute(HDK_PERM, PLUGIN, async ({ req, ctx }) => json(await hdkFor().createTicket(actorOf(ctx), await readJson(req))));
