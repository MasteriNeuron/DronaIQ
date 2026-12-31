import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { HDK_PERM, PLUGIN, actorOf, hdkFor, queryOf } from "@/lib/modules/helpdesk/http";

export const GET = tenantRoute(HDK_PERM, PLUGIN, async ({ req, ctx }) => json(await hdkFor().escalations(actorOf(ctx), queryOf(req))));
