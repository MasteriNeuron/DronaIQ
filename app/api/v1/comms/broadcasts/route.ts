import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";

export const GET = tenantRoute("messaging:moderate", "core.messaging", async ({ ctx, svc }) => {
  const [audiences, broadcasts] = await Promise.all([svc.comms.audiences(ctx), svc.comms.broadcasts(ctx)]);
  return json({ audiences, broadcasts });
});

export const POST = tenantRoute("messaging:moderate", "core.messaging", async ({ req, ctx, svc }) =>
  json(await svc.comms.createBroadcast(ctx, await readJson(req)), 201),
);
