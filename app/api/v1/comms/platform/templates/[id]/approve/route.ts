import { json } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";

export const POST = tenantRoute<{ id: string }>("comms:emergency_approve", "core.messaging", async ({ ctx, params }) => json(await platform().approveTemplateVersion(ctxOf(ctx), params.id)));
