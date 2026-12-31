import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { CMP_PERM, PLUGIN, actorOf, cmpFor } from "@/lib/modules/compliance/http";

export const POST = tenantRoute<{ id: string }>(CMP_PERM, PLUGIN, async ({ ctx, params }) => json(await cmpFor().retireTemplate(actorOf(ctx), params.id)));
