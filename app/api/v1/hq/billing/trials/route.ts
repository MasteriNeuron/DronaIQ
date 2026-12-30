import { z } from "zod";
import { ApiError, errorResponse, json, readJson, isSameOriginWrite } from "@/lib/api/errors";
import { requireHqPermissionApi } from "@/lib/hq/server";
import { call } from "@/lib/db/rpc";
import { createAdminClient } from "@/lib/supabase/admin";

const trialInput = z.object({
  tenant_id: z.string().uuid(),
  plan_key: z.string().regex(/^[a-z0-9_]{2,40}$/),
}).strict();

export async function POST(req: Request): Promise<Response> {
  try {
    const actor = await requireHqPermissionApi("hq:billing.manage");
    if (!isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
    const input = trialInput.parse(await readJson(req));
    const trial = await call(createAdminClient(), "billing_create_trial", {
      p_actor: actor.id,
      p_tenant_id: input.tenant_id,
      p_plan_key: input.plan_key,
      p_now: new Date().toISOString(),
    });
    return json(trial, 201);
  } catch (e) { return errorResponse(e); }
}
