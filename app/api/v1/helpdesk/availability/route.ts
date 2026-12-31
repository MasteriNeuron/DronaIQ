import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { HDK_PERM, PLUGIN, actorOf, hdkFor } from "@/lib/modules/helpdesk/http";

export const PUT = tenantRoute(HDK_PERM, PLUGIN, async ({ req, ctx }) => json(await hdkFor().setAvailability(actorOf(ctx), await readJson(req))));
