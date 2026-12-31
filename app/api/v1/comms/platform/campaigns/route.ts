import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";

export const GET = tenantRoute("comms:manage", "core.messaging", async ({ ctx }) => json({ items: await platform().listCampaigns(ctxOf(ctx)) }));
export const POST = tenantRoute("comms:manage", "core.messaging", async ({ req, ctx }) => json(await platform().createCampaign(ctxOf(ctx), await readJson(req)), 201));
