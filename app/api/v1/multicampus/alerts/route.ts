import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

export const GET = tenantRoute("campus:read", "core.multicampus", async ({ ctx, svc }) => json({ items: await svc.multicampus.alerts(ctx) }));
