import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";

export const POST = tenantRoute("notifications:read", "core.messaging", async ({ req, ctx }) => json(await platform().registerContact(ctxOf(ctx), await readJson(req)), 201));
