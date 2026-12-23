import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { CMP_PERM, PLUGIN, actorOf, cmpFor } from "@/lib/modules/compliance/http";

export const DELETE = tenantRoute<{ id: string }>(CMP_PERM, PLUGIN, async ({ ctx, params }) => json(await cmpFor().unlinkEvidence(actorOf(ctx), params.id)));
