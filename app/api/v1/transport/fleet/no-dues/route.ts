import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTransportFleetService } from "@/lib/modules/transport-fleet/service";

/** Maker step: propose a clearance for ONE student and ONE session, with evidence. It has no effect until a different authorized person approves it. */
export const POST = tenantRoute("transport:manage", "transport_compliance", async ({ req, ctx }) => {
  const svc = createTransportFleetService(createAdminClient());
  const res = await svc.proposeClearance(ctx, await readJson(req)) as { replayed?: boolean };
  return json(res, res?.replayed ? 200 : 201);
});
