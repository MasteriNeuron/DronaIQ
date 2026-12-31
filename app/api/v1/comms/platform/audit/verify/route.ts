import { json } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";

export const GET = tenantRoute("comms:emergency_approve", "core.messaging", async ({ ctx }) => json(await platform().verifyAudit(ctxOf(ctx))));
