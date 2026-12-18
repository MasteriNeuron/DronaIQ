import { z } from "zod";
import { ApiError, errorResponse, json, readJson, isSameOriginWrite } from "@/lib/api/errors";
import { requireHqPermissionApi } from "@/lib/hq/server";
import { call } from "@/lib/db/rpc";
import { createAdminClient } from "@/lib/supabase/admin";

const price = z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable().optional();
const planInput = z.object({
  is_active: z.boolean().optional(),
  monthly_price_paise: price,
  annual_price_paise: price,
}).strict().refine((value) => Object.keys(value).length > 0, "Provide at least one plan change.");

export async function PATCH(req: Request, next: { params: Promise<{ planKey: string }> }): Promise<Response> {
  try {
    const actor = await requireHqPermissionApi("hq:billing.manage");
    if (!isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
    const { planKey } = await next.params;
    if (!/^[a-z0-9_]{2,40}$/.test(planKey)) throw new ApiError(404, "not_found");
    const input = planInput.parse(await readJson(req));
    const updated = await call(createAdminClient(), "billing_hq_plan_set", {
      p_actor: actor.id, p_plan_key: planKey, p_data: input,
    });
    return json(updated);
  } catch (e) { return errorResponse(e); }
}
