import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";
import { z } from "zod";

const body = z.object({ approve: z.boolean(), note: z.string().max(500).optional() }).strict();
export const POST = tenantRoute<{ id: string }>("comms:emergency_approve", "core.messaging", async ({ req, ctx, params }) => {
  const b = body.parse(await readJson(req));
  return json(await platform().decideEmergency(ctxOf(ctx), params.id, b.approve, b.note));
});
