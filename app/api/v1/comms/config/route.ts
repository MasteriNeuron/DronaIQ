import { ApiError, json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";

function assertConfigManager(role: string) {
  if (role !== "principal" && role !== "super_admin") throw new ApiError(403, "forbidden");
}

export const GET = tenantRoute("messaging:moderate", "core.messaging", async ({ ctx, svc }) => {
  assertConfigManager(ctx.role);
  return json({ configs: await svc.comms.listConfig(ctx) });
});

export const PUT = tenantRoute("messaging:moderate", "core.messaging", async ({ req, ctx, svc }) => {
  assertConfigManager(ctx.role);
  return json({ configs: await svc.comms.saveConfig(ctx, await readJson(req)) });
});
