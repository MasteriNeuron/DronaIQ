import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";

export const GET = tenantRoute("messaging:moderate", "core.messaging", async ({ ctx, svc }) =>
  json({ templates: await svc.comms.listTemplates(ctx) }),
);

export const POST = tenantRoute("messaging:moderate", "core.messaging", async ({ req, ctx, svc }) =>
  json({ templates: await svc.comms.saveTemplate(ctx, await readJson(req)) }, 201),
);
