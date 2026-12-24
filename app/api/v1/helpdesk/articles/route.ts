import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { HDK_PERM, PLUGIN, actorOf, hdkFor, queryOf } from "@/lib/modules/helpdesk/http";

export const GET = tenantRoute(HDK_PERM, PLUGIN, async ({ req, ctx }) => json(await hdkFor().articles(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute(HDK_PERM, PLUGIN, async ({ req, ctx }) => json(await hdkFor().createArticle(actorOf(ctx), await readJson(req))));
