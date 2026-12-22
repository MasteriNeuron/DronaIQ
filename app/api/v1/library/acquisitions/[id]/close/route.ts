import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { deskCtx, deskFor } from "@/lib/modules/library/desk-http";

export const POST = tenantRoute<{ id: string }>("campus_life:approve", "core.campus_life", async ({ req, ctx, params }) =>
  json(await deskFor(req).acquisitions.close(deskCtx(ctx), params.id, await readJson(req))));
