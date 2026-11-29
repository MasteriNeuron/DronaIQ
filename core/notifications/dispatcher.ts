import { createHmac } from "node:crypto";
import { call, rows, RpcError, SQLSTATE, type Rpc } from "@/lib/db/rpc";
import { DEFAULT_RATE_CARD, messageCost, type RateCard } from "@/modules/integrations/whatsapp/rates";
import type { ChannelProvider, DispatchOutcome, NotifyRequest, SendRequest, Channel, MessageCategory } from "./types";

const PHONE = /^\+91[6-9]\d{9}$/;
export const normalizeIndianPhone = (raw: string): string | null => {
  const d = raw.replace(/[\s-]/g, "").replace(/^(\+91|91|0)/, "");
  return /^[6-9]\d{9}$/.test(d) ? `+91${d}` : null;
};

export interface DispatcherDeps {
  db: Rpc;
  providers: Partial<Record<Channel, ChannelProvider>>;
  /** Keyed hash for recipient numbers in message_logs (DPDP minimisation). */
  hashSecret: string;
  /** App-level plugin gate: MUST be the real requirePlugin(). It throws EntitlementError (status 403) when denied. */
  requirePlugin: (tenantId: string, plugin: "whatsapp_hub") => Promise<unknown>;
  rates?: RateCard;
}

const hashRecipient = (phone: string, secret: string) => createHmac("sha256", secret).update(phone).digest("hex");
const isEntitlement = (e: unknown) => typeof e === "object" && e !== null && (e as { status?: number }).status === 403;

/** Low-level send for ONE channel: entitlement -> atomic prepaid debit -> provider -> settle (refund on failure). */
export function createDispatcher(deps: DispatcherDeps) {
  if (!deps.hashSecret) throw new Error("notification hash secret is required");
  const card = deps.rates ?? DEFAULT_RATE_CARD;

  async function send(req: SendRequest): Promise<DispatchOutcome> {
    if (!PHONE.test(req.recipientPhone)) return { status: "failed" };
    const provider = deps.providers[req.channel];
    if (!provider) return { status: "blocked_no_provider" };

    if (req.channel === "whatsapp") {
      try { await deps.requirePlugin(req.tenantId, "whatsapp_hub"); }
      catch (e) { if (isEntitlement(e)) return { status: "blocked_not_entitled" }; throw e; }
    }

    const cost = req.channel === "whatsapp" ? messageCost(req.category, card) : { providerPaise: 0, chargePaise: 0 };
    let reserved: { log_id: string; status: string; replayed: boolean } | undefined;
    try {
      reserved = rows<{ log_id: string; status: string; replayed: boolean }>(await call(deps.db, "notification_reserve", {
        p_tenant_id: req.tenantId, p_channel: req.channel, p_category: req.category, p_event_type: req.eventType,
        p_template_name: req.templateName, p_recipient_hash: hashRecipient(req.recipientPhone, deps.hashSecret),
        p_recipient_last4: req.recipientPhone.slice(-4), p_idempotency_key: req.idempotencyKey,
        p_cost_paise: cost.chargePaise, p_provider_cost_paise: cost.providerPaise, p_student_id: req.studentId ?? null,
      }))[0];
    } catch (e) {
      if (e instanceof RpcError) {
        if (e.code === SQLSTATE.notEntitled) return { status: "blocked_not_entitled" };
        if (e.code === SQLSTATE.noAccount) return { status: "blocked_no_account" };
        if (e.code === SQLSTATE.noConsent) return { status: "blocked_no_consent" };
      }
      throw e;
    }
    if (!reserved) throw new Error("notification_reserve returned nothing");
    if (reserved.replayed) return { status: "duplicate", logId: reserved.log_id };
    if (reserved.status === "blocked_low_balance") return { status: "blocked_low_balance", logId: reserved.log_id };

    try {
      const { providerMessageId } = await provider.send(req);
      await call(deps.db, "notification_settle", { p_tenant_id: req.tenantId, p_log_id: reserved.log_id, p_ok: true, p_provider_message_id: providerMessageId, p_error_code: null });
      return { status: "sent", logId: reserved.log_id };
    } catch (e) {
      await call(deps.db, "notification_settle", { p_tenant_id: req.tenantId, p_log_id: reserved.log_id, p_ok: false, p_provider_message_id: null, p_error_code: e instanceof Error ? e.name : "send_error" });
      return { status: "failed", logId: reserved.log_id };
    }
  }

  /**
   * The only API business modules use. Looks up the school's Event Notification Preferences and fans out to every enabled
   * channel, so attendance, fee and admission code never imports WhatsApp (or anything channel-specific).
   */
  async function notify(req: NotifyRequest): Promise<DispatchOutcome[]> {
    const routes = rows<{ channel: Channel; template_key: string | null; recipient_phone: string | null; category: MessageCategory | null; template_status: string | null; language: string | null }>(
      await call(deps.db, "notification_routes", { p_tenant_id: req.tenantId, p_event_type: req.eventType, p_audience: req.audience }));
    const out: DispatchOutcome[] = [];
    for (const r of routes) {
      const to = req.audience === "parent" ? normalizeIndianPhone(req.recipientPhone ?? "") : r.recipient_phone;
      if (!to || !r.template_key || !r.category) { out.push({ status: "failed" }); continue; }
      if (r.channel === "whatsapp" && r.template_status !== "approved") { out.push({ status: "failed" }); continue; } // Meta-approved only
      out.push(await send({
        tenantId: req.tenantId, channel: r.channel, category: r.category, eventType: req.eventType, templateName: r.template_key,
        language: r.language ?? "en", recipientPhone: to, variables: req.variables, idempotencyKey: `${req.idempotencyKey}:${r.channel}`, studentId: req.studentId,
      }));
    }
    return out;
  }

  return { send, notify };
}
export type Dispatcher = ReturnType<typeof createDispatcher>;
