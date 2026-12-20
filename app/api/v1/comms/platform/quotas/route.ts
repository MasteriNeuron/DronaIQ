import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";
import { createAdminClient } from "@/lib/supabase/admin";

const DEFAULTS: Record<string, number> = { in_app: 100000, email: 5000, sms: 2000, whatsapp: 2000, push: 20000 };
/** Each channel's daily limit (the school's own, or the platform default) and what was used today, in India time. */
export const GET = tenantRoute("comms:manage", "core.messaging", async ({ ctx }) => {
  const db = createAdminClient();
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const [q, u] = await Promise.all([
    db.from("comms_quotas").select("channel, daily_limit").eq("tenant_id", ctx.tenantId),
    db.from("comms_usage_daily").select("channel, used").eq("tenant_id", ctx.tenantId).eq("day", today),
  ]);
  if (q.error || u.error) throw new Error("quota list failed");
  const set = new Map((q.data ?? []).map((r) => [r.channel as string, r.daily_limit as number])), used = new Map((u.data ?? []).map((r) => [r.channel as string, r.used as number]));
  return json({ day: today, items: Object.keys(DEFAULTS).map((channel) => ({ channel, daily_limit: set.get(channel) ?? DEFAULTS[channel]!, is_default: !set.has(channel), used: used.get(channel) ?? 0 })) });
});
export const PUT = tenantRoute("comms:emergency_approve", "core.messaging", async ({ req, ctx }) => json(await platform().setQuota(ctxOf(ctx), await readJson(req))));
