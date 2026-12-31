import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { deskCtx, deskFor } from "@/lib/modules/library/desk-http";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => json(await deskFor(req).campuses(deskCtx(ctx))));
