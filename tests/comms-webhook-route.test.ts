import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const T = "00000000-0000-4000-8000-0000001800a1";
const SECRET = "test-webhook-secret-not-real";
const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
let claimState = "new"; let failUpdate = false;
const svc = { tenantForWhatsAppPhone: vi.fn(), webhookSecret: vi.fn(), updateWebhookStatus: vi.fn(), stopOptOut: vi.fn() };

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ async rpc(fn: string, args: Record<string, unknown> = {}) {
  rpcCalls.push({ fn, args });
  if (fn === "comms_webhook_claim_v1") return { data: { event_id: "ev-1", state: claimState }, error: null };
  if (fn === "comms_outbox_delivery_update_v1" && failUpdate) return { data: null, error: { code: "XX000", message: "db down" } };
  return { data: true, error: null };
} }) }));
vi.mock("@/lib/modules/comms/service", async () => {
  const actual = await vi.importActual<typeof import("@/lib/modules/comms/service")>("@/lib/modules/comms/service");
  return { ...actual, createCommsService: () => svc };
});

import { POST } from "@/app/api/v1/comms/webhooks/[provider]/route";

const sign = (raw: string, secret = SECRET) => `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
const send = (provider: string, body: unknown, headers: Record<string, string | undefined> = {}) => {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  return POST(new Request(`http://localhost/api/v1/comms/webhooks/${provider}`, { method: "POST", body: raw, headers: headers as Record<string, string> }), { params: Promise.resolve({ provider }) });
};
const dlt = (events: unknown[]) => ({ tenant_id: T, events });
const fnCalls = (fn: string) => rpcCalls.filter((c) => c.fn === fn);

beforeEach(() => {
  rpcCalls.length = 0; claimState = "new"; failUpdate = false; vi.clearAllMocks();
  svc.webhookSecret.mockResolvedValue(SECRET); svc.tenantForWhatsAppPhone.mockResolvedValue(T);
});

describe("provider webhook: authenticity", () => {
  it("rejects a missing, wrong or malformed signature before touching the database", async () => {
    const body = dlt([{ provider_message_id: "p1", status: "delivered" }]); const raw = JSON.stringify(body);
    for (const headers of [{}, { "x-comms-signature": "sha256=" + "0".repeat(64) }, { "x-comms-signature": sign(raw, "another-secret") }, { "x-comms-signature": "garbage" }]) {
      expect((await send("msg91", raw, headers)).status).toBe(401);
    }
    expect(rpcCalls).toEqual([]); expect(svc.updateWebhookStatus).not.toHaveBeenCalled();
  });
  it("is 404 for an unknown school and 503 when the school has no webhook secret (fail closed), 400 for junk, 413 for an oversized body", async () => {
    expect((await send("msg91", { events: [] })).status).toBe(404);
    svc.webhookSecret.mockResolvedValue(null); const raw = JSON.stringify(dlt([]));
    expect((await send("msg91", raw, { "x-comms-signature": sign(raw) })).status).toBe(503);
    expect((await send("msg91", "{not json")).status).toBe(400);
    expect((await send("msg91", JSON.stringify({ pad: "x".repeat(600_000) }))).status).toBe(413);
    expect((await send("unknown_provider", dlt([]))).status).toBe(404);
  });
});

describe("provider webhook: replay protection and outbox updates", () => {
  const delivered = dlt([{ provider_message_id: "prov-1", status: "delivered" }]);
  it("a signed delivery receipt updates the legacy log and the outbox, and is marked processed", async () => {
    const raw = JSON.stringify(delivered);
    const res = await send("msg91", raw, { "x-comms-signature": sign(raw) });
    expect(res.status).toBe(200); expect(await res.json()).toEqual({ processed: 1 });
    expect(fnCalls("comms_outbox_delivery_update_v1")[0]!.args).toMatchObject({ p_tenant_id: T, p_provider: "msg91", p_provider_message_id: "prov-1", p_status: "delivered" });
    expect(fnCalls("webhook_mark")[0]!.args).toMatchObject({ p_status: "processed", p_event_id: "ev-1" });
    expect(fnCalls("comms_webhook_claim_v1")[0]!.args.p_body_hash).toMatch(/^[a-f0-9]{64}$/);
  });
  it("an exact replay of a processed body is acknowledged without processing anything again", async () => {
    claimState = "replay"; const raw = JSON.stringify(delivered);
    const res = await send("msg91", raw, { "x-comms-signature": sign(raw) });
    expect(res.status).toBe(200); expect(await res.json()).toEqual({ processed: 0, replay: true });
    expect(svc.updateWebhookStatus).not.toHaveBeenCalled(); expect(fnCalls("comms_outbox_delivery_update_v1")).toHaveLength(0);
    claimState = "in_progress";
    expect(await (await send("msg91", raw, { "x-comms-signature": sign(raw) })).json()).toEqual({ processed: 0, replay: true });
  });
  it("a failed processing attempt answers 500 so the provider retries, and is recorded as failed (not processed)", async () => {
    failUpdate = true; const raw = JSON.stringify(delivered);
    const res = await send("msg91", raw, { "x-comms-signature": sign(raw) });
    expect(res.status).toBe(500);
    expect(fnCalls("webhook_mark")[0]!.args).toMatchObject({ p_status: "failed" });
    expect(fnCalls("webhook_mark").some((c) => c.args.p_status === "processed")).toBe(false);
  });
  it("'sent' receipts are not treated as delivery, and a STOP reply withdraws consent on the new platform as well as the legacy one", async () => {
    const raw = JSON.stringify(dlt([{ provider_message_id: "p2", status: "sent" }, { type: "stop", phone: "9800000002" }]));
    await send("msg91", raw, { "x-comms-signature": sign(raw) });
    expect(fnCalls("comms_outbox_delivery_update_v1")).toHaveLength(0);
    expect(svc.stopOptOut).toHaveBeenCalledWith(T, "sms_dlt", expect.stringMatching(/9800000002$/));
    expect(fnCalls("comms_provider_stop_v1")[0]!.args).toMatchObject({ p_tenant_id: T, p_channel: "sms" });
  });
  it("WhatsApp (Meta) is verified with its own header and maps statuses and STOP the same way", async () => {
    const body = { entry: [{ changes: [{ value: { metadata: { phone_number_id: "pn-1" }, statuses: [{ id: "wamid-1", status: "read" }], messages: [{ from: "919800000002", text: { body: " STOP " } }] } }] }] };
    const raw = JSON.stringify(body);
    expect((await send("meta_cloud", raw, { "x-comms-signature": sign(raw) })).status).toBe(401);   // wrong header name
    const res = await send("meta_cloud", raw, { "x-hub-signature-256": sign(raw) });
    expect(await res.json()).toEqual({ processed: 2 });
    expect(fnCalls("comms_outbox_delivery_update_v1")[0]!.args).toMatchObject({ p_provider: "meta_cloud", p_provider_message_id: "wamid-1", p_status: "read" });
    expect(fnCalls("comms_provider_stop_v1")[0]!.args).toMatchObject({ p_channel: "whatsapp" });
  });
});
