import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom } from "@/lib/api/errors";

export const GET = tenantRoute("notifications:read", "core.messaging", async ({ url, ctx, svc }) =>
  json(await svc.messaging.notifications.list(ctx, { unread_only: url.searchParams.get("unread") === "1", ...pageFrom(url) })));
