import { createHmac, timingSafeEqual } from "node:crypto";
import { verifyCashfreeSignature, verifyRazorpaySignature } from "@/lib/modules/payments-refunds/gateway";
import { verifyMetaSignature } from "@/modules/integrations/whatsapp/webhook";

/**
 * Signature checks for inbound provider webhooks and the signer for outbound ones. The payment and WhatsApp schemes reuse the
 * functions the owning modules already use, so there is one definition of each provider's rule. The generic scheme is:
 *   X-DronaIQ-Timestamp: <unix seconds>   X-DronaIQ-Signature: v1=<hex hmac-sha256 of "<timestamp>.<raw body>">
 * with a time window, so a captured request cannot be replayed later (and the database refuses a repeated event id as well).
 */
export type Scheme = "hmac_sha256" | "razorpay" | "cashfree" | "meta";
const eq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export const signBody = (secret: string, timestamp: number, rawBody: string) => createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
export function signedHeaders(secret: string, rawBody: string, eventId: string, now = Date.now()): Record<string, string> {
  const ts = Math.floor(now / 1000);
  return { "content-type": "application/json", "x-droniq-event-id": eventId, "x-droniq-timestamp": String(ts), "x-droniq-signature": `v1=${signBody(secret, ts, rawBody)}`, "user-agent": "DronaIQ-Webhooks/1" };
}
export type Verdict = { ok: true } | { ok: false; reason: "bad_signature" | "stale_timestamp" | "missing_signature" };
export function verifyInbound(scheme: Scheme, o: { rawBody: string; headers: { get(n: string): string | null }; secret: string; toleranceSeconds: number; now?: number }): Verdict {
  const h = o.headers, now = o.now ?? Date.now();
  switch (scheme) {
    case "hmac_sha256": {
      const sig = h.get("x-droniq-signature"), ts = Number(h.get("x-droniq-timestamp"));
      if (!sig || !Number.isFinite(ts)) return { ok: false, reason: "missing_signature" };
      if (Math.abs(now / 1000 - ts) > o.toleranceSeconds) return { ok: false, reason: "stale_timestamp" };
      const v = sig.startsWith("v1=") ? sig.slice(3) : "";
      return v && eq(v, signBody(o.secret, ts, o.rawBody)) ? { ok: true } : { ok: false, reason: "bad_signature" };
    }
    case "razorpay": { const s = h.get("x-razorpay-signature"); return !s ? { ok: false, reason: "missing_signature" } : verifyRazorpaySignature(o.rawBody, s, o.secret) ? { ok: true } : { ok: false, reason: "bad_signature" }; }
    case "cashfree": {
      const s = h.get("x-webhook-signature"), ts = h.get("x-webhook-timestamp");
      if (!s || !ts) return { ok: false, reason: "missing_signature" };
      return verifyCashfreeSignature(o.rawBody, s, ts, o.secret, new Date(now), o.toleranceSeconds * 1000) ? { ok: true } : { ok: false, reason: "bad_signature" };
    }
    case "meta": { const s = h.get("x-hub-signature-256"); return !s ? { ok: false, reason: "missing_signature" } : verifyMetaSignature(o.rawBody, s, o.secret) ? { ok: true } : { ok: false, reason: "bad_signature" }; }
  }
}
/** Pulls the provider's own event id and type out of a verified body; the id is what makes a replay harmless. */
export function describeEvent(scheme: Scheme, body: Record<string, unknown>, headers: { get(n: string): string | null }): { id: string; type: string } | null {
  const s = (v: unknown) => (typeof v === "string" && v.length > 0 && v.length <= 200 ? v : null);
  if (scheme === "razorpay") { const id = s(headers.get("x-razorpay-event-id")) ?? s(body.id), type = s(body.event); return id && type ? { id, type } : null; }
  if (scheme === "cashfree") { const ts = s(headers.get("x-webhook-timestamp")), type = s(body.type); const d = (body.data ?? {}) as Record<string, Record<string, unknown>>; const ref = s(d.payment?.cf_payment_id) ?? s(d.order?.order_id) ?? s(body.event_time); return ts && type ? { id: `${type}:${ref ?? ts}`, type } : null; }
  if (scheme === "meta") { const e = (body.entry as Array<Record<string, unknown>> | undefined)?.[0]; const id = s(e?.id) && s(e?.time as unknown as string) ? `${e!.id}:${e!.time}` : s(e?.id) ? `${e!.id}:${JSON.stringify(body).length}` : null; return id ? { id, type: s(body.object) ?? "event" } : null; }
  // the event id must come from the SIGNED body: a header is not covered by the signature, so changing it would defeat replay protection
  const id = s(body.id), type = s(body.type); return id && type ? { id, type } : null;
}
