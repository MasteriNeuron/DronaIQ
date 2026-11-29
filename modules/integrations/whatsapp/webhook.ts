import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { call, rows, RpcError, SQLSTATE, type Rpc } from "@/lib/db/rpc";

/** X-Hub-Signature-256: "sha256=" + HMAC-SHA256(raw body, app secret). Constant-time compare on the RAW bytes. */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string | undefined): boolean {
  if (!appSecret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  const got = Buffer.from(header.slice(7), "hex");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export function verifySubscribeChallenge(params: URLSearchParams, verifyToken: string | undefined): string | null {
  const t = params.get("hub.verify_token");
  if (params.get("hub.mode") !== "subscribe" || !verifyToken || !t) return null;
  const a = Buffer.from(t), b = Buffer.from(verifyToken);
  return a.length === b.length && timingSafeEqual(a, b) ? params.get("hub.challenge") : null;
}

const Payload = z.object({
  entry: z.array(z.object({
    changes: z.array(z.object({
      value: z.object({
        metadata: z.object({ phone_number_id: z.string() }),
        statuses: z.array(z.object({ id: z.string(), status: z.string() })).optional(),
        messages: z.array(z.object({ id: z.string(), from: z.string() })).optional(),
      }),
    })),
  })),
});

export interface WebhookResult { processed: number; duplicates: number; ignored: number }
type Rec = { event_id: string; is_new: boolean };

/** Idempotent: every status/message is keyed, so Meta's retries change nothing. Unknown phone numbers are ignored. */
export async function handleWhatsAppWebhook(db: Rpc, body: unknown): Promise<WebhookResult> {
  const out: WebhookResult = { processed: 0, duplicates: 0, ignored: 0 };
  const parsed = Payload.safeParse(body);
  if (!parsed.success) return out;
  for (const entry of parsed.data.entry) for (const ch of entry.changes) {
    const v = ch.value;
    const tenantId = await call<string | null>(db, "whatsapp_tenant_for_phone_number", { p_phone_number_id: v.metadata.phone_number_id });
    if (!tenantId) { out.ignored++; continue; }

    for (const s of v.statuses ?? []) {
      const rec = rows<Rec>(await call(db, "webhook_record", { p_tenant_id: tenantId, p_provider: "whatsapp", p_external_id: `status:${s.id}:${s.status}`, p_payload: { kind: "status", status: s.status } }))[0];
      if (!rec?.is_new) { out.duplicates++; continue; }
      const mapped = s.status === "delivered" || s.status === "read" || s.status === "sent" ? s.status : null;
      if (mapped) await call(db, "notification_delivery_update", { p_tenant_id: tenantId, p_provider_message_id: s.id, p_status: mapped });
      await call(db, "webhook_mark", { p_tenant_id: tenantId, p_event_id: rec.event_id, p_status: mapped ? "processed" : "ignored" });
      out.processed++;
    }
    for (const m of v.messages ?? []) {
      const rec = rows<Rec>(await call(db, "webhook_record", { p_tenant_id: tenantId, p_provider: "whatsapp", p_external_id: `msg:${m.id}`, p_payload: { kind: "inbound" } }))[0];
      if (!rec?.is_new) { out.duplicates++; continue; }
      // A parent replying qualifies their open admission enquiry (only if the CRM plugin is active for this school).
      try { await call(db, "crm_whatsapp_qualify", { p_tenant_id: tenantId, p_phone: `+${m.from.replace(/\D/g, "")}` }); }
      catch (e) { if (!(e instanceof RpcError && e.code === SQLSTATE.notEntitled)) throw e; }
      await call(db, "webhook_mark", { p_tenant_id: tenantId, p_event_id: rec.event_id, p_status: "processed" });
      out.processed++;
    }
  }
  return out;
}
