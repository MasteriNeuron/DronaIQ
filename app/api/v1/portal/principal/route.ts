import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

export const GET = tenantRoute("portal:read", "core.portals", async ({ ctx, svc }) => json(await svc.portals.open(ctx, "principal")));
