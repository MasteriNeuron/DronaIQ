import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { deskCtx, deskFor } from "@/lib/modules/library/desk-http";

/** Who the signed-in person can borrow and reserve for: themself, or the children the school has verified for a guardian. */
export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => json(await deskFor(req).me(deskCtx(ctx))));
