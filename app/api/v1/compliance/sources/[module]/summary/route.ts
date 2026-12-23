import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { CMP_PERM, PLUGIN, actorOf, cmpFor, queryOf } from "@/lib/modules/compliance/http";

export const GET = tenantRoute<{ module: string }>(CMP_PERM, PLUGIN, async ({ req, ctx, params }) => json(await cmpFor().sourceSummary(actorOf(ctx), params.module, queryOf(req))));
