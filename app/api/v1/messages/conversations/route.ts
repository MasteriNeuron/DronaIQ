import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom, readJson } from "@/lib/api/errors";

export const GET = tenantRoute(["messaging:participate", "messaging:moderate"], "core.messaging", async ({ url, ctx, svc }) => json(await svc.messaging.list(ctx, pageFrom(url))));

/** Parents and teachers only. The teacher must teach the student's section; office roles moderate read-only. */
export const POST = tenantRoute("messaging:participate", "core.messaging", async ({ req, ctx, svc }) => json(await svc.messaging.startConversation(ctx, await readJson(req)), 201));
