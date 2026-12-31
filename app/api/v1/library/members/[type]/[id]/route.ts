import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { deskCtx, deskFor } from "@/lib/modules/library/desk-http";

export const GET = tenantRoute<{ type: string; id: string }>("campus_life:manage", "core.campus_life", async ({ req, ctx, params }) =>
  json(await deskFor(req).member(deskCtx(ctx), params.type, params.id)));
