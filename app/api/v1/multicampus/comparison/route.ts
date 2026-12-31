import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

export const GET = tenantRoute("campus:read", "core.multicampus", async ({ ctx, svc }) => json(await svc.multicampus.comparison(ctx)));
