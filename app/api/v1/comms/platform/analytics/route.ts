import { json } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";

export const GET = tenantRoute("comms:manage", "core.messaging", async ({ url, ctx }) =>
  json(await platform().analytics(ctxOf(ctx), url.searchParams.get("from") ?? undefined, url.searchParams.get("to") ?? undefined)));
