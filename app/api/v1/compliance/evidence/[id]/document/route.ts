import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { CMP_PERM, PLUGIN, actorOf, cmpFor, queryOf } from "@/lib/modules/compliance/http";

export const GET = tenantRoute<{ id: string }>(CMP_PERM, PLUGIN, async ({ req, ctx, params }) => json(await cmpFor().evidenceDocument(actorOf(ctx), params.id, queryOf(req))));
