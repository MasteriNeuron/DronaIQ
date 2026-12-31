import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { actorOf, iamFor } from "@/lib/modules/iam/http";

export const GET = tenantRoute(["notifications:read", "portal:read"], "core.rbac", async ({ ctx }) => json(await iamFor().me(actorOf(ctx))), { skipMfa: true });
