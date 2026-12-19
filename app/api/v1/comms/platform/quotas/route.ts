import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";

export const PUT = tenantRoute("comms:emergency_approve", "core.messaging", async ({ req, ctx }) => json(await platform().setQuota(ctxOf(ctx), await readJson(req))));
