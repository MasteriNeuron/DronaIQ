import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { IT_PERM, PLUGIN, actorOf, itFor, queryOf } from "@/lib/modules/it-assets/http";

export const GET = tenantRoute(IT_PERM, PLUGIN, async ({ req, ctx }) => json(await itFor().tickets(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute(IT_PERM, PLUGIN, async ({ req, ctx }) => json(await itFor().createTicket(actorOf(ctx), await readJson(req))));
