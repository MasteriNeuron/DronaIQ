import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";

export const PATCH = tenantRoute<{ id: string }>("messaging:moderate", "core.messaging", async ({ req, ctx, params, svc }) => {
  const body = await readJson(req);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "invalid_request" }, 400);
  return json({ templates: await svc.comms.saveTemplate(ctx, { ...body, id: params.id }) });
});
