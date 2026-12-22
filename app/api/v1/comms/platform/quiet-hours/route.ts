import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";

export const PUT = tenantRoute("notifications:read", "core.messaging", async ({ req, ctx }) => json(await platform().setQuietHours(ctxOf(ctx), await readJson(req))));
