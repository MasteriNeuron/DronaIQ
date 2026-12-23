import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { CMP_PERM, PLUGIN, actorOf, cmpFor } from "@/lib/modules/compliance/http";

export const POST = tenantRoute<{ id: string }>(CMP_PERM, PLUGIN, async ({ req, ctx, params }) => json(await cmpFor().addEvidenceVersion(actorOf(ctx), params.id, await readJson(req))));
