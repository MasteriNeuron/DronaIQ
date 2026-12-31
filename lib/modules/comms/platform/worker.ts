import { call, type Rpc } from "@/lib/db/rpc";
import { PermanentSendError, TransientSendError, type ChannelAdapter, type OutboundMessage, type OutboxChannel } from "./adapters";
import { renderTemplate, TemplateError } from "./render";

interface Claimed {
  id: string; tenant_id: string; claim_token: string; channel: OutboxChannel; category: string; attempt: number; address: string | null; user_id: string | null; payload: Record<string, unknown>;
  locale: string; emergency: { title: string; body: string } | null;
  template: { key: string; version: number; subject: string | null; body: string; variable_keys: string[] } | null;
}
export interface OutboxRunResult { claimed: number; sent: number; delivered: number; retried: number; failed: number; lostClaim: number }

const SEND_TIMEOUT_MS = 15_000;
const withTimeout = <T,>(p: Promise<T>): Promise<T> => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new TransientSendError("provider_timeout")), SEND_TIMEOUT_MS))]);
const strVars = (p: Record<string, unknown>) => Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v === "string" || typeof v === "number").map(([k, v]) => [k, String(v)]));

/**
 * Drains the outbox once. Only channels that have an adapter are claimed, so an unconfigured channel (for example email with no provider key)
 * leaves its messages queued instead of failing or losing them. A message is reported 'sent' only with the provider's message id; 'delivered'
 * and 'read' arrive later from the provider's webhook.
 */
export async function runOutbox(db: Rpc, adapters: readonly ChannelAdapter[], opts: { limit?: number; leaseSeconds?: number; now?: Date } = {}): Promise<OutboxRunResult> {
  const out: OutboxRunResult = { claimed: 0, sent: 0, delivered: 0, retried: 0, failed: 0, lostClaim: 0 };
  const byChannel = new Map<string, ChannelAdapter>(adapters.map((a) => [a.channel, a]));
  const channels = ["in_app", ...byChannel.keys()];
  const items = await call<Claimed[]>(db, "comms_outbox_claim_v1", { p_limit: opts.limit ?? 25, p_lease_seconds: opts.leaseSeconds ?? 120, p_channels: channels, ...(opts.now ? { p_now: opts.now.toISOString() } : {}) });
  out.claimed = items.length;
  for (const it of items) {
    const report = async (outcome: "sent" | "retry" | "failed", extra: Record<string, unknown> = {}) => {
      try { return await call<{ status: string }>(db, "comms_outbox_report_v1", { p_id: it.id, p_claim_token: it.claim_token, p_outcome: outcome, ...extra }); }
      catch { out.lostClaim++; return null; }    // the lease ran out and another worker owns it now
    };
    let text: { subject: string | null; body: string };
    try {
      text = it.emergency ? { subject: it.emergency.title, body: it.emergency.body }
        : it.template ? renderTemplate({ subject: it.template.subject, body: it.template.body, variable_keys: it.template.variable_keys }, it.payload)
        : (() => { throw new TemplateError("missing_variable"); })();
    } catch (e) { out.failed++; await report("failed", { p_error_code: e instanceof TemplateError ? e.code : "render_failed" }); continue; }

    if (it.channel === "in_app") {
      const r = await report("sent", { p_rendered: { title: text.subject ?? "Notification", body: text.body, category: it.payload.inapp_category, url: typeof it.payload.url === "string" ? it.payload.url : null } });
      if (r?.status === "delivered") out.delivered++;
      continue;
    }
    const adapter = byChannel.get(it.channel);
    if (!adapter) { out.retried++; await report("retry", { p_error_code: "adapter_unavailable" }); continue; }
    const msg: OutboundMessage = { id: it.id, tenantId: it.tenant_id, channel: it.channel, category: it.category, address: it.address, userId: it.user_id, templateKey: it.template?.key ?? null,
      locale: it.locale, subject: text.subject, body: text.body, variables: strVars(it.payload), attempt: it.attempt };
    try {
      const r = await withTimeout(adapter.send(msg));
      out.sent++;
      await report("sent", { p_provider: r.provider, p_provider_message_id: r.providerMessageId, p_cost_paise: r.costPaise ?? 0 });
    } catch (e) {
      if (e instanceof PermanentSendError) { out.failed++; await report("failed", { p_error_code: e.code }); }
      else { out.retried++; await report("retry", { p_error_code: e instanceof TransientSendError ? e.code : "provider_error" }); }
    }
  }
  return out;
}
