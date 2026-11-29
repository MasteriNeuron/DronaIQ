import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

export const POST = tenantRoute("notifications:read", "core.messaging", async ({ ctx, svc }) => json({ updated: await svc.messaging.notifications.markAllRead(ctx) }));
