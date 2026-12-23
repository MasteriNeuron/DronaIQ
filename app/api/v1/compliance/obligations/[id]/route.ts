import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { CMP_PERM, PLUGIN, actorOf, cmpFor } from "@/lib/modules/compliance/http";

export const GET = tenantRoute<{ id: string }>(CMP_PERM, PLUGIN, async ({ ctx, params }) => json(await cmpFor().obligation(actorOf(ctx), params.id)));
export const PATCH = tenantRoute<{ id: string }>(CMP_PERM, PLUGIN, async ({ req, ctx, params }) => json(await cmpFor().updateObligation(actorOf(ctx), params.id, await readJson(req))));
