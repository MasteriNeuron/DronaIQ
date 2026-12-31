import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { IT_PERM, PLUGIN, actorOf, itFor, queryOf } from "@/lib/modules/it-assets/http";

export const GET = tenantRoute(IT_PERM, PLUGIN, async ({ req, ctx }) => json(await itFor().documents(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute(IT_PERM, PLUGIN, async ({ req, ctx }) => json(await itFor().linkDocument(actorOf(ctx), await readJson(req))));
