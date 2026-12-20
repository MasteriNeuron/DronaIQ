import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";

/** The school's own versions, and the platform defaults it falls back to when it has no approved version of a message. */
export const GET = tenantRoute("comms:manage", "core.messaging", async ({ ctx }) => {
  const c = await platform().templateCatalog(ctxOf(ctx));
  return json({ items: c.versions, defaults: c.defaults });
});
export const POST = tenantRoute("comms:manage", "core.messaging", async ({ req, ctx }) => json(await platform().createTemplateVersion(ctxOf(ctx), await readJson(req)), 201));
