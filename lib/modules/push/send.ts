import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** What the phone shows. `url` must be a path on the school's own site; the service worker ignores anything else. */
export interface PushPayload { title: string; body: string; url?: string; tag?: string }
export interface PushSub { endpoint: string; p256dh: string; auth: string }
export interface Vapid { publicKey: string; privateKey: string; subject: string }
export type PushTransport = (sub: PushSub, payload: PushPayload, vapid: Vapid) => Promise<void>;

/** The three keys come from the environment. Missing or half-set means push is simply off. */
export function vapidFromEnv(env: Record<string, string | undefined> = process.env): Vapid | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim(), privateKey = env.VAPID_PRIVATE_KEY?.trim(), subject = env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  if (!/^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(subject)) return null;
  return { publicKey, privateKey, subject };
}

const cleanUrl = (u: string | undefined) => (u && /^\/(?!\/)[\w\-./?=&%#]*$/.test(u) ? u : "/");

/** The real sender. Loaded only when a push is actually sent. */
export const webPushTransport: PushTransport = async (sub, payload, vapid) => {
  const { default: webpush } = await import("web-push");
  await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
    JSON.stringify({ title: payload.title.slice(0, 80), body: payload.body.slice(0, 160), url: cleanUrl(payload.url), tag: payload.tag?.slice(0, 60) }),
    { vapidDetails: vapid, TTL: 300, urgency: "high", timeout: 8000 });
};

/**
 * Sends one short message to every browser the given people have subscribed, for one school.
 * A phone that has gone (404/410) is removed so it is never tried again. One failing phone never stops the rest.
 */
export function createPushSender(db: SupabaseClient, deps: { vapid: Vapid | null; transport?: PushTransport }) {
  const transport = deps.transport ?? webPushTransport;
  return {
    enabled: !!deps.vapid,
    async sendToUsers(tenantId: string, userIds: string[], payload: PushPayload): Promise<{ sent: number; removed: number; failed: number }> {
      const out = { sent: 0, removed: 0, failed: 0 };
      const ids = [...new Set(userIds)].slice(0, 200);
      if (!deps.vapid || !ids.length) return out;
      const { data, error } = await db.from("push_subscriptions").select("endpoint, p256dh, auth").eq("tenant_id", tenantId).in("user_id", ids).limit(500);
      if (error) return out;
      for (const s of (data ?? []) as PushSub[]) {
        try { await transport(s, payload, deps.vapid); out.sent++; }
        catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) {
            await db.from("push_subscriptions").delete().eq("tenant_id", tenantId).eq("endpoint", s.endpoint);
            out.removed++;
          } else out.failed++;
        }
      }
      return out;
    },
  };
}
export type PushSender = ReturnType<typeof createPushSender>;
