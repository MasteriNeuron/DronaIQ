import type { PushSender } from "@/lib/modules/push/send";

export type OutboxChannel = "in_app" | "email" | "sms" | "whatsapp" | "push";

export interface OutboundMessage {
  id: string; tenantId: string; channel: OutboxChannel; category: string; address: string | null; userId: string | null;
  templateKey: string | null; locale: string; subject: string | null; body: string; variables: Record<string, string>; attempt: number;
}
export interface SendResult { providerMessageId: string; provider: string; costPaise?: number }
export interface ChannelAdapter { channel: Exclude<OutboxChannel, "in_app">; send(msg: OutboundMessage): Promise<SendResult> }

/** The provider rejected the message for good (bad address, unregistered template). Never retried. */
export class PermanentSendError extends Error { constructor(readonly code: string) { super(code); this.name = "PermanentSendError"; } }
/** Worth another attempt: timeout, 429 and 5xx. */
export class TransientSendError extends Error { constructor(readonly code: string) { super(code); this.name = "TransientSendError"; } }

type FetchLike = typeof fetch;

/**
 * Email through a transactional-email HTTP API. Configured only from the environment; with no key the adapter does not exist and email
 * messages wait in the outbox (nothing is dropped and nothing is marked sent).
 */
export function emailAdapterFromEnv(env: Record<string, string | undefined> = process.env, fetchImpl: FetchLike = fetch): ChannelAdapter | null {
  const provider = env.EMAIL_PROVIDER?.trim().toLowerCase(), apiKey = env.EMAIL_API_KEY?.trim(), from = env.EMAIL_FROM?.trim();
  if (provider !== "resend" || !apiKey || !from || !/^[^<>\s]+@[^<>\s]+$|^[^<>]+<[^<>\s]+@[^<>\s]+>$/.test(from)) return null;
  return {
    channel: "email",
    async send(msg) {
      if (!msg.address || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(msg.address)) throw new PermanentSendError("invalid_address");
      let res: Response;
      try {
        res = await fetchImpl("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": msg.id },
          body: JSON.stringify({ from, to: [msg.address], subject: (msg.subject ?? "Notification").slice(0, 200), text: msg.body }),
          signal: AbortSignal.timeout(10_000),
        });
      } catch { throw new TransientSendError("provider_timeout"); }
      if (res.status === 429 || res.status >= 500) throw new TransientSendError(`provider_${res.status}`);
      if (!res.ok) throw new PermanentSendError(`provider_${res.status}`);
      const body = (await res.json().catch(() => ({}))) as { id?: unknown };
      if (typeof body.id !== "string" || !body.id) throw new TransientSendError("provider_no_message_id");
      return { providerMessageId: body.id, provider: "resend" };
    },
  };
}

/** Web push: accepted by the browser's push service. That is "sent"; push gives no delivery receipt, so it never becomes "delivered". */
export function pushAdapter(sender: PushSender): ChannelAdapter | null {
  if (!sender.enabled) return null;
  return {
    channel: "push",
    async send(msg) {
      if (!msg.userId) throw new PermanentSendError("no_user_account");
      const r = await sender.sendToUsers(msg.tenantId, [msg.userId], { title: msg.subject ?? "Notification", body: msg.body, tag: msg.id.slice(0, 20) });
      if (r.sent > 0) return { providerMessageId: `webpush:${msg.id}`, provider: "webpush" };
      if (r.failed > 0) throw new TransientSendError("push_failed");
      throw new PermanentSendError("no_push_subscription");
    },
  };
}
