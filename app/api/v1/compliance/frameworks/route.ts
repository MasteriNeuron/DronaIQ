import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { CMP_PERM, PLUGIN, actorOf, cmpFor } from "@/lib/modules/compliance/http";

export const GET = tenantRoute(CMP_PERM, PLUGIN, async ({ ctx }) => json(await cmpFor().frameworks(actorOf(ctx))));
export const POST = tenantRoute(CMP_PERM, PLUGIN, async ({ req, ctx }) => json(await cmpFor().createFramework(actorOf(ctx), await readJson(req))));
