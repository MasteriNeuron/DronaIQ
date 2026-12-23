import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { actorOf, iamFor } from "@/lib/modules/iam/http";

export const DELETE = tenantRoute<{ id: string }>(["notifications:read", "portal:read"], "core.rbac", async ({ ctx, params }) => json(await iamFor().cancelRequest(actorOf(ctx), params.id)));
