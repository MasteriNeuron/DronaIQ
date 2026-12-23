import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { IT_PERM, PLUGIN, actorOf, itFor } from "@/lib/modules/it-assets/http";

export const GET = tenantRoute(IT_PERM, PLUGIN, async ({ ctx }) => json(await itFor().settings(actorOf(ctx))));
export const PUT = tenantRoute(IT_PERM, PLUGIN, async ({ req, ctx }) => json(await itFor().saveSettings(actorOf(ctx), await readJson(req))));
