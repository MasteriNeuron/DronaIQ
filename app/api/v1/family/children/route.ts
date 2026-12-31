import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, familyFor } from "@/lib/modules/family/http";

/** The children this person may see (a parent's verified links, or a student's own record) and what the school allows for each. */
export const GET = tenantRoute("portal:read", "core.portals", async ({ ctx }) => json(await familyFor().children(ctxOf(ctx))));
