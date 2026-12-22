import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { deskCtx, deskFor, queryOf } from "@/lib/modules/library/desk-http";

export const GET = tenantRoute("campus_life:approve", "core.campus_life", async ({ req, ctx }) => json(await deskFor(req).audit(deskCtx(ctx), queryOf(req))));
