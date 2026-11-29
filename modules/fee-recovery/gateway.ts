import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/** Provider-neutral events. The fee ledger only ever sees these, so swapping gateways never touches it. */
export type PaymentEvent =
  | { kind: "payment"; provider: string; eventId: string; reference: string; txnId: string; amountPaise: number }
  | { kind: "mandate_debit"; provider: string; eventId: string; mandateId: string; txnId: string; amountPaise: number }
  | { kind: "mandate_status"; provider: string; eventId: string; mandateId: string; status: "pending" | "active" | "paused" | "revoked" };

/** One adapter per gateway (Razorpay, Cashfree, Smart Collect...). It owns signature verification and payload parsing. */
export interface PaymentGatewayAdapter {
  readonly provider: string;
  verify(rawBody: string, headers: { get(name: string): string | null }): boolean;
  parse(rawBody: string): PaymentEvent | null;
}

const Generic = z.discriminatedUnion("type", [
  z.object({ type: z.literal("payment.captured"), id: z.string().min(1), reference: z.string().min(1), txn_id: z.string().min(1), amount_paise: z.number().int().positive() }),
  z.object({ type: z.literal("mandate.debited"), id: z.string().min(1), mandate_id: z.string().min(1), txn_id: z.string().min(1), amount_paise: z.number().int().positive() }),
  z.object({ type: z.literal("mandate.status"), id: z.string().min(1), mandate_id: z.string().min(1), status: z.enum(["pending", "active", "paused", "revoked"]) }),
]);

/** Generic scheme: hex HMAC-SHA256 of the RAW body in `x-signature`, compared in constant time. */
export function genericHmacAdapter(secret: string | undefined, provider = "gateway"): PaymentGatewayAdapter {
  return {
    provider,
    verify(raw, headers) {
      const sig = headers.get("x-signature");
      if (!secret || !sig || !/^[0-9a-f]{64}$/i.test(sig)) return false;
      const expected = createHmac("sha256", secret).update(raw).digest();
      return timingSafeEqual(Buffer.from(sig, "hex"), expected);
    },
    parse(raw) {
      let json: unknown;
      try { json = JSON.parse(raw); } catch { return null; }
      const r = Generic.safeParse(json);
      if (!r.success) return null;
      const d = r.data;
      if (d.type === "payment.captured") return { kind: "payment", provider, eventId: d.id, reference: d.reference, txnId: d.txn_id, amountPaise: d.amount_paise };
      if (d.type === "mandate.debited") return { kind: "mandate_debit", provider, eventId: d.id, mandateId: d.mandate_id, txnId: d.txn_id, amountPaise: d.amount_paise };
      return { kind: "mandate_status", provider, eventId: d.id, mandateId: d.mandate_id, status: d.status };
    },
  };
}
