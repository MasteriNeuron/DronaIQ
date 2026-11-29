import { describe, expect, it, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { verifyMetaSignature, verifySubscribeChallenge } from "@/modules/integrations/whatsapp/webhook";
import { genericHmacAdapter } from "@/modules/fee-recovery/gateway";
import { buildUpiUri, paiseToRupeeString } from "@/modules/fee-recovery/upi";
import { cronAuthorized } from "@/lib/security/cron";
import { messageCost, rateCardFromEnv } from "@/modules/integrations/whatsapp/rates";

const sign = (body: string, secret: string) => createHmac("sha256", secret).update(body).digest("hex");
const hdr = (v: string | null) => ({ get: () => v });

describe("Meta webhook signature", () => {
  const body = '{"entry":[]}';
  it("accepts a correct signature over the raw body", () => {
    expect(verifyMetaSignature(body, `sha256=${sign(body, "s3cret")}`, "s3cret")).toBe(true);
  });
  it("rejects tampered body, wrong secret, missing header, missing secret, malformed header", () => {
    const good = `sha256=${sign(body, "s3cret")}`;
    expect(verifyMetaSignature(body + " ", good, "s3cret")).toBe(false);
    expect(verifyMetaSignature(body, good, "other")).toBe(false);
    expect(verifyMetaSignature(body, null, "s3cret")).toBe(false);
    expect(verifyMetaSignature(body, good, undefined)).toBe(false);
    expect(verifyMetaSignature(body, "sha256=zz", "s3cret")).toBe(false);
    expect(verifyMetaSignature(body, sign(body, "s3cret"), "s3cret")).toBe(false);
  });
  it("subscribe handshake echoes the challenge only with the right token", () => {
    const p = (t: string) => new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": t, "hub.challenge": "1234" });
    expect(verifySubscribeChallenge(p("tok"), "tok")).toBe("1234");
    expect(verifySubscribeChallenge(p("bad"), "tok")).toBeNull();
    expect(verifySubscribeChallenge(p("tok"), undefined)).toBeNull();
  });
});

describe("generic payment gateway adapter (pluggable)", () => {
  const a = genericHmacAdapter("pay-secret", "acme");
  const body = JSON.stringify({ type: "payment.captured", id: "e1", reference: "REF12345678", txn_id: "t1", amount_paise: 5000 });
  it("verifies HMAC-SHA256 of the raw body from x-signature", () => {
    expect(a.verify(body, hdr(sign(body, "pay-secret")))).toBe(true);
    expect(a.verify(body + "x", hdr(sign(body, "pay-secret")))).toBe(false);
    expect(a.verify(body, hdr(sign(body, "nope")))).toBe(false);
    expect(a.verify(body, hdr(null))).toBe(false);
    expect(genericHmacAdapter(undefined).verify(body, hdr(sign(body, "")))).toBe(false);
  });
  it("parses to provider-neutral events and rejects junk or non-positive/fractional amounts", () => {
    expect(a.parse(body)).toEqual({ kind: "payment", provider: "acme", eventId: "e1", reference: "REF12345678", txnId: "t1", amountPaise: 5000 });
    expect(a.parse("not json")).toBeNull();
    expect(a.parse(JSON.stringify({ type: "payment.captured", id: "e", reference: "r", txn_id: "t", amount_paise: 12.5 }))).toBeNull();
    expect(a.parse(JSON.stringify({ type: "payment.captured", id: "e", reference: "r", txn_id: "t", amount_paise: -1 }))).toBeNull();
    expect(a.parse(JSON.stringify({ type: "mystery" }))).toBeNull();
  });
});

describe("UPI intent", () => {
  it("formats paise with integer maths", () => {
    expect(paiseToRupeeString(123450)).toBe("1234.50");
    expect(paiseToRupeeString(5)).toBe("0.05");
    expect(() => paiseToRupeeString(0)).toThrow();
    expect(() => paiseToRupeeString(1.5)).toThrow();
  });
  it("builds a Bharat UPI URI carrying our reference, and rejects bad VPAs/references", () => {
    const u = buildUpiUri({ vpa: "school@okhdfc", payeeName: "DPS Test", amountPaise: 150000, reference: "ABCD1234EFGH" });
    expect(u).toMatch(/^upi:\/\/pay\?/);
    expect(u).toContain("am=1500.00");
    expect(u).toContain("tr=ABCD1234EFGH");
    expect(u).toContain("cu=INR");
    expect(() => buildUpiUri({ vpa: "bad vpa", payeeName: "x", amountPaise: 100, reference: "ABCD1234EFGH" })).toThrow();
    expect(() => buildUpiUri({ vpa: "a@b", payeeName: "x", amountPaise: 100, reference: "lower" })).toThrow();
  });
});

describe("cron auth", () => {
  const prev = process.env.CRON_SECRET;
  afterEach(() => { if (prev === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = prev; });
  it("fails closed without a secret and requires an exact bearer", () => {
    delete process.env.CRON_SECRET;
    expect(cronAuthorized("Bearer x")).toBe(false);
    process.env.CRON_SECRET = "abc";
    expect(cronAuthorized("Bearer abc")).toBe(true);
    expect(cronAuthorized("Bearer abd")).toBe(false);
    expect(cronAuthorized("abc")).toBe(false);
    expect(cronAuthorized(null)).toBe(false);
  });
});

describe("WhatsApp rate card", () => {
  it("is configurable from env but can never undercut Meta's cost", () => {
    const ok = rateCardFromEnv(JSON.stringify({ utility: { providerMilliPaise: 13570, chargePaise: 20 } }));
    expect(messageCost("utility", ok).chargePaise).toBe(20);
    expect(() => rateCardFromEnv(JSON.stringify({ marketing: { providerMilliPaise: 101850, chargePaise: 50 } }))).toThrow();
  });
});
