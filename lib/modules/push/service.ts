import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";

/** Only the big browser push services. Stops the server being used to call arbitrary URLs. */
const PUSH_HOSTS = [/(^|\.)fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)push\.apple\.com$/];
export const subscribeSchema = z.object({
  endpoint: z.string().url().max(600).refine((u) => { try { const h = new URL(u); return h.protocol === "https:" && PUSH_HOSTS.some((r) => r.test(h.hostname)); } catch { return false; } }, "unsupported push service"),
  keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
});
export const unsubscribeSchema = z.object({ endpoint: z.string().url().max(600) });

export function createPushService(db: SupabaseClient) {
  return {
    async subscribe(tenantId: string, userId: string, input: unknown) {
      const v = subscribeSchema.parse(input);
      const { error } = await db.from("push_subscriptions").upsert({ tenant_id: tenantId, user_id: userId, endpoint: v.endpoint, p256dh: v.keys.p256dh, auth: v.keys.auth }, { onConflict: "endpoint" });
      if (error) throw new ApiError(500, "server_error");
      return { ok: true };
    },
    async unsubscribe(tenantId: string, userId: string, input: unknown) {
      const v = unsubscribeSchema.parse(input);
      const { error } = await db.from("push_subscriptions").delete().eq("tenant_id", tenantId).eq("user_id", userId).eq("endpoint", v.endpoint);
      if (error) throw new ApiError(500, "server_error");
      return { ok: true };
    },
  };
}
export type PushService = ReturnType<typeof createPushService>;
