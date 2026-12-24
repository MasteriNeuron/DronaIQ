import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTransportFleetService } from "@/lib/modules/transport-fleet/service";
import { assertCampusScope } from "@/lib/modules/campus-scope";

/** Maker step: propose a clearance for ONE student and ONE session, with evidence. It has no effect until a different authorized person approves it. */
export const POST = tenantRoute("transport:manage", "transport_compliance", async ({ req, ctx }) => {
  const body = await readJson(req);
  await assertCampusScope(createAdminClient(), ctx, "student", (body as { student_id?: unknown } | null)?.student_id);
  const svc = createTransportFleetService(createAdminClient());
  const res = await svc.proposeClearance(ctx, body) as { replayed?: boolean };
  return json(res, res?.replayed ? 200 : 201);
});
