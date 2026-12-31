import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { deskCtx, deskFor } from "@/lib/modules/library/desk-http";

export const GET = tenantRoute<{ id: string }>("campus_life:read", "core.campus_life", async ({ req, ctx, params }) => json(await deskFor(req).bookDetail(deskCtx(ctx), params.id)));
