import { json } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";

export const POST = tenantRoute<{ id: string }>("notifications:read", "core.messaging", async ({ ctx, params }) => json(await platform().revokeContact(ctxOf(ctx), params.id)));
