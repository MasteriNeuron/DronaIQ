import { ApiError, errorResponse, json } from "@/lib/api/errors";
import { requireHqPermissionApi } from "@/lib/hq/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(): Promise<Response> {
  try {
    await requireHqPermissionApi("hq:billing.read");
    const db = createAdminClient();
    const plans = await db.from("platform_plans")
      .select("id,plan_key,name,description,tier,is_active,sort_order")
      .order("sort_order", { ascending: true });
    if (plans.error) throw new ApiError(500, "server_error");
    const ids = (plans.data ?? []).map((p) => p.id);
    const prices = ids.length
      ? await db.from("platform_plan_prices").select("plan_id,billing_interval,amount_paise,is_active").in("plan_id", ids)
      : { data: [], error: null };
    if (prices.error) throw new ApiError(500, "server_error");
    const byPlan = new Map<string, typeof prices.data>();
    for (const price of prices.data ?? []) {
      if (!price.is_active) continue;
      const current = byPlan.get(price.plan_id) ?? [];
      current.push(price);
      byPlan.set(price.plan_id, current);
    }
    return json({ plans: (plans.data ?? []).map((p) => ({ ...p, prices: p.is_active ? byPlan.get(p.id) ?? [] : [] })) });
  } catch (e) { return errorResponse(e); }
}
