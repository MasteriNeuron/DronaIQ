import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

/** A parent sees only the children linked to their own guardian record. */
export const GET = tenantRoute("sis:read_own_children", "core.sis", async ({ ctx, svc }) =>
  json({ items: await svc.sis.myChildren(ctx.tenantId, ctx.userId) }));
