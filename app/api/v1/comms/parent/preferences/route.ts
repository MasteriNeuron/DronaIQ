import { ApiError, json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";

function assertParent(role: string) {
  if (role !== "parent") throw new ApiError(403, "forbidden");
}

export const GET = tenantRoute("messaging:participate", "core.messaging", async ({ ctx, svc }) => {
  assertParent(ctx.role);
  return json({ preferences: await svc.comms.parentPreferences(ctx) });
});

export const PUT = tenantRoute("messaging:participate", "core.messaging", async ({ req, ctx, svc }) => {
  assertParent(ctx.role);
  return json(await svc.comms.updateParentPreference(ctx, await readJson(req)));
});
