import { afterEach, describe, expect, it, vi } from "vitest";
import type { Rpc } from "@/lib/db/rpc";
import { renderTemplate, TemplateError } from "@/lib/modules/comms/platform/render";
import { emailAdapterFromEnv, PermanentSendError, pushAdapter, TransientSendError, type ChannelAdapter, type OutboundMessage } from "@/lib/modules/comms/platform/adapters";
import { runOutbox } from "@/lib/modules/comms/platform/worker";
import { buildCommsEventHandlers } from "@/lib/modules/comms/platform/events";

const T = "00000000-0000-4000-8000-0000001800a1", G1 = "30000000-0000-4000-8000-0000001800a1", ROUTE = "40000000-0000-4000-8000-0000001800a1";

describe("renderTemplate", () => {
  const t = { subject: "Hi {{ name }}", body: "Fee {{amount}} due for {{name}}", variable_keys: ["name", "amount"] };
  it("fills declared variables, trims placeholder spacing and accepts numbers", () => {
    expect(renderTemplate(t, { name: "Asha", amount: 1200 })).toEqual({ subject: "Hi Asha", body: "Fee 1200 due for Asha" });
  });
  it("refuses a missing or blank value rather than sending a broken message", () => {
    expect(() => renderTemplate(t, { name: "Asha" })).toThrow(TemplateError);
    expect(() => renderTemplate(t, { name: "  ", amount: 5 })).toThrowError(expect.objectContaining({ code: "missing_variable" }));
    expect(() => renderTemplate(t, { name: { evil: 1 }, amount: 5 })).toThrow(TemplateError);
  });
  it("refuses a placeholder that was never declared, and never evaluates values as templates", () => {
    expect(() => renderTemplate({ subject: null, body: "{{ghost}}", variable_keys: [] }, { ghost: "x" })).toThrowError(expect.objectContaining({ code: "undeclared_variable" }));
    expect(renderTemplate({ subject: null, body: "Hi {{name}}", variable_keys: ["name"] }, { name: "{{amount}}" }).body).toBe("Hi {{amount}}");
  });
  it("caps a value at 1000 characters", () => {
    expect(renderTemplate({ subject: null, body: "{{name}}", variable_keys: ["name"] }, { name: "x".repeat(5000) }).body).toHaveLength(1000);
  });
});

describe("emailAdapterFromEnv", () => {
  const env = { EMAIL_PROVIDER: "resend", EMAIL_API_KEY: "test-key-not-real", EMAIL_FROM: "School <noreply@example.test>" };
  const msg = (o: Partial<OutboundMessage> = {}): OutboundMessage => ({ id: "m-1", tenantId: T, channel: "email", category: "service", address: "parent@example.test", userId: null, templateKey: "t", locale: "en", subject: "S", body: "B", variables: {}, attempt: 1, ...o });
  const res = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

  it("does not exist without configuration (fail closed): nothing can be sent", () => {
    expect(emailAdapterFromEnv({}, vi.fn() as never)).toBeNull();
    expect(emailAdapterFromEnv({ ...env, EMAIL_API_KEY: "" }, vi.fn() as never)).toBeNull();
    expect(emailAdapterFromEnv({ ...env, EMAIL_PROVIDER: "mock" }, vi.fn() as never)).toBeNull();
    expect(emailAdapterFromEnv({ ...env, EMAIL_FROM: "not an address" }, vi.fn() as never)).toBeNull();
  });
  it("returns the provider's id and sends an idempotency key; the API key goes only in the Authorization header", async () => {
    const f = vi.fn().mockResolvedValue(res(200, { id: "re_123" }));
    const r = await emailAdapterFromEnv(env, f as never)!.send(msg());
    expect(r).toEqual({ providerMessageId: "re_123", provider: "resend" });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers["Idempotency-Key"]).toBe("m-1"); expect(init.headers.Authorization).toBe("Bearer test-key-not-real");
    expect(init.body).not.toContain("test-key-not-real");
  });
  it("classifies outcomes: 429/5xx/timeouts retry, 4xx and a bad address do not, a reply without an id is never 'sent'", async () => {
    const run = (f: ReturnType<typeof vi.fn>, m = msg()) => emailAdapterFromEnv(env, f as never)!.send(m);
    await expect(run(vi.fn().mockResolvedValue(res(429)))).rejects.toBeInstanceOf(TransientSendError);
    await expect(run(vi.fn().mockResolvedValue(res(503)))).rejects.toBeInstanceOf(TransientSendError);
    await expect(run(vi.fn().mockRejectedValue(new Error("network")))).rejects.toMatchObject({ code: "provider_timeout" });
    await expect(run(vi.fn().mockResolvedValue(res(422)))).rejects.toBeInstanceOf(PermanentSendError);
    await expect(run(vi.fn().mockResolvedValue(res(200, {})))).rejects.toBeInstanceOf(TransientSendError);
    const never = vi.fn();
    await expect(run(never, msg({ address: "nope" }))).rejects.toBeInstanceOf(PermanentSendError); expect(never).not.toHaveBeenCalled();
  });
});

describe("pushAdapter", () => {
  const sender = (r: { sent: number; failed: number }, enabled = true) => ({ enabled, sendToUsers: vi.fn().mockResolvedValue(r) }) as never;
  const msg = { id: "abcdefghijklmnopqrstuvwxyz", tenantId: T, channel: "push", category: "service", address: null, userId: "u1", templateKey: null, locale: "en", subject: "S", body: "B", variables: {}, attempt: 1 } as OutboundMessage;
  it("has no adapter when push is not configured", () => { expect(pushAdapter(sender({ sent: 0, failed: 0 }, false))).toBeNull(); });
  it("is 'sent' only when the push service accepted it; a missing account or subscription is permanent, a failure transient", async () => {
    expect((await pushAdapter(sender({ sent: 1, failed: 0 }))!.send(msg)).provider).toBe("webpush");
    await expect(pushAdapter(sender({ sent: 0, failed: 1 }))!.send(msg)).rejects.toBeInstanceOf(TransientSendError);
    await expect(pushAdapter(sender({ sent: 0, failed: 0 }))!.send(msg)).rejects.toMatchObject({ code: "no_push_subscription" });
    await expect(pushAdapter(sender({ sent: 1, failed: 0 }))!.send({ ...msg, userId: null })).rejects.toMatchObject({ code: "no_user_account" });
  });
});

describe("runOutbox", () => {
  afterEach(() => { vi.useRealTimers(); });
  type Item = Record<string, unknown>;
  const item = (o: Item = {}): Item => ({ id: "m1", tenant_id: T, claim_token: "tok-1", channel: "sms", category: "service", attempt: 1, address: "+919800000001", user_id: null, payload: { name: "Asha" }, locale: "en", emergency: null,
    template: { key: "t", version: 1, subject: null, body: "Hi {{name}}", variable_keys: ["name"] }, ...o });
  function fakeDb(items: Item[], opts: { failReport?: (args: Record<string, unknown>) => boolean } = {}) {
    const reports: Array<Record<string, unknown>> = []; const claims: Array<Record<string, unknown>> = [];
    const db: Rpc = { async rpc(fn, args = {}) {
      if (fn === "comms_outbox_claim_v1") { claims.push(args); return { data: items, error: null }; }
      if (fn === "comms_outbox_report_v1") {
        if (opts.failReport?.(args)) return { data: null, error: { code: "P0409", message: "claim lost" } };
        reports.push(args); return { data: { status: args.p_outcome === "sent" && args.p_rendered ? "delivered" : args.p_outcome }, error: null };
      }
      throw new Error(`unexpected rpc ${fn}`);
    } };
    return { db, reports, claims };
  }
  const adapter = (send: ChannelAdapter["send"], channel: ChannelAdapter["channel"] = "sms"): ChannelAdapter => ({ channel, send });

  it("claims only in-app and channels that have an adapter, so an unconfigured channel waits instead of failing", async () => {
    const { db, claims } = fakeDb([]);
    await runOutbox(db, [adapter(async () => ({ providerMessageId: "x", provider: "p" }))]);
    expect(claims[0]!.p_channels).toEqual(["in_app", "sms"]);
    const none = fakeDb([]); await runOutbox(none.db, []);
    expect(none.claims[0]!.p_channels).toEqual(["in_app"]);
  });
  it("reports 'sent' with the provider's message id and cost, never 'delivered' for an external channel", async () => {
    const { db, reports } = fakeDb([item()]);
    const r = await runOutbox(db, [adapter(async () => ({ providerMessageId: "prov-9", provider: "msg91", costPaise: 18 }))]);
    expect(r).toMatchObject({ claimed: 1, sent: 1, delivered: 0 });
    expect(reports[0]).toMatchObject({ p_outcome: "sent", p_provider: "msg91", p_provider_message_id: "prov-9", p_cost_paise: 18, p_claim_token: "tok-1" });
  });
  it("in-app messages are rendered and delivered in the same step", async () => {
    const { db, reports } = fakeDb([item({ channel: "in_app", address: null, template: { key: "n", version: 1, subject: "For {{name}}", body: "Hello {{name}}", variable_keys: ["name"] } })]);
    const r = await runOutbox(db, []);
    expect(r.delivered).toBe(1); expect(reports[0]!.p_rendered).toMatchObject({ title: "For Asha", body: "Hello Asha" });
  });
  it("a permanent error is failed at once; transient and unknown errors are retried; a template error fails without calling the provider", async () => {
    const send = vi.fn();
    for (const [err, outcome, code] of [[new PermanentSendError("invalid_address"), "failed", "invalid_address"], [new TransientSendError("provider_503"), "retry", "provider_503"], [new Error("boom"), "retry", "provider_error"]] as const) {
      const { db, reports } = fakeDb([item()]);
      await runOutbox(db, [adapter(async () => { throw err; })]);
      expect(reports[0]).toMatchObject({ p_outcome: outcome, p_error_code: code });
    }
    const { db, reports } = fakeDb([item({ payload: {} })]);
    const r = await runOutbox(db, [adapter(send)]);
    expect(send).not.toHaveBeenCalled(); expect(r.failed).toBe(1); expect(reports[0]).toMatchObject({ p_outcome: "failed", p_error_code: "missing_variable" });
  });
  it("a provider that never answers is cut off after 15 seconds and retried", async () => {
    vi.useFakeTimers();
    const { db, reports } = fakeDb([item()]);
    const run = runOutbox(db, [adapter(() => new Promise(() => {}))]);
    await vi.advanceTimersByTimeAsync(15_100);
    const r = await run;
    expect(r.retried).toBe(1); expect(reports[0]).toMatchObject({ p_outcome: "retry", p_error_code: "provider_timeout" });
  });
  it("partial delivery: one failing message does not stop the rest, and each is reported on its own claim", async () => {
    const { db, reports } = fakeDb([item({ id: "a", claim_token: "ta" }), item({ id: "b", claim_token: "tb" }), item({ id: "c", claim_token: "tc" })]);
    const r = await runOutbox(db, [adapter(async (m) => { if (m.id === "b") throw new PermanentSendError("invalid_address"); return { providerMessageId: `p-${m.id}`, provider: "msg91" }; })]);
    expect(r).toMatchObject({ claimed: 3, sent: 2, failed: 1 });
    expect(reports.map((x) => `${x.p_id}:${x.p_outcome}:${x.p_claim_token}`)).toEqual(["a:sent:ta", "b:failed:tb", "c:sent:tc"]);
  });
  it("a lost lease is counted and does not crash the run; an emergency is sent with its own text", async () => {
    const { db, reports } = fakeDb([item({ id: "a" }), item({ id: "e", emergency: { title: "Closed", body: "School is closed today", severity: "critical" }, template: null })], { failReport: (a) => a.p_id === "a" });
    const seen: OutboundMessage[] = [];
    const r = await runOutbox(db, [adapter(async (m) => { seen.push(m); return { providerMessageId: `p-${m.id}`, provider: "msg91" }; })]);
    expect(r.lostClaim).toBe(1);
    expect(seen[1]).toMatchObject({ subject: "Closed", body: "School is closed today" }); expect(reports).toHaveLength(1);
  });
});

describe("event handlers", () => {
  const handlers = (calls: Array<{ fn: string; args: Record<string, unknown> }>) => buildCommsEventHandlers({ async rpc(fn, args = {}) { calls.push({ fn, args }); return { data: { status: "queued" }, error: null }; } });
  const ev = (type: string, payload: unknown, id = "e-1") => ({ id, tenant_id: T, event_type: type, payload: payload as Record<string, unknown>, attempts: 0 });

  it("comms.notify.requested enqueues one message per recipient and channel with a dedupe key derived from the event", async () => {
    const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    await handlers(calls)["comms.notify.requested"]!(ev("comms.notify.requested", { schema_version: 1, template_key: "fee.reminder", category: "transactional", channels: ["in_app", "sms"], recipients: [{ kind: "guardian", id: G1 }], variables: { name: "Asha" } }));
    expect(calls.map((c) => c.args.p_dedupe_key)).toEqual([`event:e-1:in_app:guardian:${G1}`, `event:e-1:sms:guardian:${G1}`]);
    expect(calls[0]!.args).toMatchObject({ p_template_key: "fee.reminder", p_category: "transactional", p_source_event_id: "e-1", p_locale: "en" });
  });
  it("delivering the same event twice produces the same keys, so the outbox absorbs the duplicate", async () => {
    const a: Array<{ fn: string; args: Record<string, unknown> }> = [], b: typeof a = [];
    const payload = { schema_version: 1, template_key: "t.one", category: "service", channels: ["in_app"], recipients: [{ kind: "guardian", id: G1 }] };
    await handlers(a)["comms.notify.requested"]!(ev("comms.notify.requested", payload)); await handlers(b)["comms.notify.requested"]!(ev("comms.notify.requested", payload));
    expect(a.map((c) => c.args.p_dedupe_key)).toEqual(b.map((c) => c.args.p_dedupe_key));
  });
  it("rejects an unknown schema version, unknown fields, an invalid category and an emergency category (those need approval)", async () => {
    const h = handlers([])["comms.notify.requested"]!;
    const ok = { schema_version: 1, template_key: "t.one", category: "service", channels: ["in_app"], recipients: [{ kind: "guardian", id: G1 }] };
    await expect(h(ev("comms.notify.requested", { ...ok, schema_version: 2 }))).rejects.toThrow();
    await expect(h(ev("comms.notify.requested", { ...ok, extra: true }))).rejects.toThrow();
    await expect(h(ev("comms.notify.requested", { ...ok, category: "emergency" }))).rejects.toThrow();
    await expect(h(ev("comms.notify.requested", { ...ok, recipients: [{ kind: "guardian", id: "not-a-uuid" }] }))).rejects.toThrow();
  });
  it("transport.emergency.raised creates a system emergency that waits for approval, keyed by incident", async () => {
    const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    await handlers(calls)["transport.emergency.raised"]!(ev("transport.emergency.raised", { schema_version: 1, incident_id: "inc-77", route_id: ROUTE, title: "Bus 3 breakdown", body: "Route 3 is delayed." }));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ fn: "comms_emergency_create_system_v1", args: { p_source_type: "transport_incident", p_source_ref: "inc-77", p_audience_type: "transport_route", p_filter: { route_id: ROUTE }, p_severity: "critical" } });
    expect(calls.some((c) => c.fn === "comms_emergency_release_v1" || c.fn === "comms_emergency_decide_v1")).toBe(false);
  });
});
