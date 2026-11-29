import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { opsService } from "@/lib/modules/ops-intelligence/server";

export const GET = tenantRoute("ops:read", "core.ops_intelligence", async ({ url, ctx }) => json(await opsService().alerts(ctx, Object.fromEntries(url.searchParams))));
