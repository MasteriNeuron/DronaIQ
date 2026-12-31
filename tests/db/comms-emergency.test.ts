import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DAY, G, NIGHT, TA, TB, U, commsDb } from "./comms-fixture";

let k: Awaited<ReturnType<typeof commsDb>>;
beforeAll(async () => { k = await commsDb(); }, 180_000);
afterAll(async () => { await k?.db.close(); });
const fail = (sql: string, p: unknown[] = []) => k.x.q(sql, p).then(() => "ok", (e: { code?: string }) => e.code);
const H = (c: string) => c.repeat(64);

const create = (actor: string, o: Partial<{ channels: string[]; title: string; ref: string | null; audience: string }> = {}) =>
  k.R("comms_emergency_create_v1", { p_tenant_id: TA, p_actor_id: actor, p_title: o.title ?? "Early closure", p_body: "School closes at noon today.", p_severity: "critical", p_audience_type: o.audience ?? "all_school", p_filter: {},
    p_channels: o.channels ?? ["in_app", "sms"], p_source_type: o.ref === null ? null : "manual", p_source_ref: o.ref ?? k.key("ref") });
const decide = (actor: string, id: string, approve = true) => k.R("comms_emergency_decide_v1", { p_tenant_id: TA, p_actor_id: actor, p_id: id, p_approve: approve, p_note: "checked" });
const release = (actor: string, id: string, now = NIGHT) => k.R("comms_emergency_release_v1", { p_tenant_id: TA, p_actor_id: actor, p_id: id, p_now: now });

describe("emergency broadcasts: four-eyes, release and immutable history", () => {
  it("only a different principal can approve; the author, staff and other schools cannot; nothing is queued before approval", async () => {
    const e = await create(U.p1);
    expect(e.status).toBe("pending_approval");
    expect(await k.code("comms_emergency_decide_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_id: e.id, p_approve: true, p_note: null })).toBe("42501");   // self-approval
    expect(await k.code("comms_emergency_decide_v1", { p_tenant_id: TA, p_actor_id: U.staff, p_id: e.id, p_approve: true, p_note: null })).toBe("42501");
    expect(await k.code("comms_emergency_decide_v1", { p_tenant_id: TB, p_actor_id: U.pb, p_id: e.id, p_approve: true, p_note: null })).toBe("P0404");
    expect(await k.code("comms_emergency_release_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_id: e.id, p_now: NIGHT })).toBe("P0409");   // not approved yet
    expect((await k.x.q(`select count(*)::int n from public.comms_outbox where emergency_id = $1`, [e.id]))[0]!.n).toBe(0);
    expect(await fail(`update public.comms_emergencies set status = 'approved', decided_by = created_by where id = $1`, [e.id])).toBeDefined();
    expect((await k.x.q(`select status from public.comms_emergencies where id = $1`, [e.id]))[0]!.status).toBe("pending_approval");
  });
  it("an administrator may author, a different principal approves, and the decision replays safely", async () => {
    const e = await create(U.staff);
    const d = await decide(U.p2, e.id);
    expect(d).toMatchObject({ status: "approved", replayed: false }); expect(await decide(U.p2, e.id)).toMatchObject({ replayed: true });
    expect(await k.code("comms_emergency_decide_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_id: e.id, p_approve: false, p_note: null })).toBe("P0409");   // already decided
  });
  it("release fans out once, ignores quiet hours and category choices, never overrides a STOP, and a double release is a no-op", async () => {
    await k.R("comms_pref_set_v1", { p_tenant_id: TA, p_actor_id: U.parent1, p_owner_kind: "guardian", p_owner_id: G.g1, p_channel: "in_app", p_category: "service", p_opted_in: false, p_source: "self" });
    await k.R("comms_provider_stop_v1", { p_tenant_id: TA, p_channel: "sms", p_phone: "+919800000002" });   // guardian two sent STOP on SMS
    const e = await create(U.p1); await decide(U.p2, e.id);
    const rel = await release(U.staff, e.id);
    expect(rel).toMatchObject({ status: "released", replayed: false });
    const msgs = await k.x.q(`select channel, recipient_id, status, suppress_reason, next_attempt_at from public.comms_outbox where emergency_id = $1 order by channel, recipient_id`, [e.id]);
    expect(msgs).toHaveLength(4);
    const by = (ch: string, g: string) => msgs.find((m) => m.channel === ch && m.recipient_id === g)!;
    expect(by("in_app", G.g1).status).toBe("queued");                                  // a service-category opt-out does not stop an emergency
    expect(by("sms", G.g1).status).toBe("queued");
    expect(new Date(by("sms", G.g1).next_attempt_at).toISOString()).toBe(NIGHT.replace(":00Z", ":00.000Z"));   // 23:00 in India: still sent at once
    expect([by("sms", G.g2).status, by("sms", G.g2).suppress_reason]).toEqual(["suppressed", "channel_stopped"]);
    const again = await release(U.p1, e.id);
    expect(again.replayed).toBe(true);
    expect((await k.x.q(`select count(*)::int n from public.comms_outbox where emergency_id = $1`, [e.id]))[0]!.n).toBe(4);
    expect((await k.x.q(`select recipient_count from public.comms_emergencies where id = $1`, [e.id]))[0]!.recipient_count).toBe(4);
  });
  it("an emergency message is delivered with the emergency's own text, not a template, and its address is looked up at claim time", async () => {
    const e = await create(U.p1, { channels: ["in_app"], title: "Heavy rain" }); await decide(U.p2, e.id); await release(U.p1, e.id, DAY);
    const mine = (await k.claim(50, DAY, ["in_app"])).filter((c) => c.emergency_id === e.id);
    expect(mine).toHaveLength(2);
    expect(mine[0]!.emergency).toMatchObject({ title: "Heavy rain", severity: "critical" });
    expect(mine[0]!.payload).toEqual({});
  });
  it("cancelling stops everything still waiting and a rejected emergency can never be released", async () => {
    const e = await create(U.p1, { channels: ["email"] }); await decide(U.p2, e.id); await release(U.p1, e.id, DAY);
    const c = await k.R("comms_emergency_cancel_v1", { p_tenant_id: TA, p_actor_id: U.p2, p_id: e.id });
    expect(c.status).toBe("cancelled");
    expect((await k.x.q(`select count(*)::int n from public.comms_outbox where emergency_id = $1 and status = 'queued'`, [e.id]))[0]!.n).toBe(0);
    const r = await create(U.p1); await decide(U.p2, r.id, false);
    expect(await k.code("comms_emergency_release_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_id: r.id, p_now: DAY })).toBe("P0409");
    expect(await k.code("comms_emergency_cancel_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_id: r.id })).toBe("P0409");
  });
  it("a system-raised emergency (for example transport) is idempotent per source and still needs a principal; invalid input is refused", async () => {
    const args = { p_tenant_id: TA, p_title: "Bus breakdown", p_body: "Route 3 is delayed.", p_severity: "high", p_audience_type: "all_school", p_filter: {}, p_channels: ["in_app"], p_source_type: "transport.emergency.raised", p_source_ref: "evt-1" };
    const a = await k.R("comms_emergency_create_system_v1", args); const b = await k.R("comms_emergency_create_system_v1", args);
    expect([a.replayed, b.replayed, b.id]).toEqual([false, true, a.id]);
    expect(a.status).toBe("pending_approval");
    expect((await decide(U.p1, a.id)).status).toBe("approved");
    expect(await k.code("comms_emergency_create_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_title: "x", p_body: "y", p_severity: "low", p_audience_type: "all_school", p_filter: {}, p_channels: ["in_app"], p_source_type: null, p_source_ref: null })).toBe("22023");
    expect(await k.code("comms_emergency_create_v1", { p_tenant_id: TA, p_actor_id: U.teacher, p_title: "x", p_body: "y", p_severity: "high", p_audience_type: "all_school", p_filter: {}, p_channels: ["in_app"], p_source_type: null, p_source_ref: null })).toBe("42501");
  });
  it("emergency rows cannot be deleted or have their history rewritten", async () => {
    const e = await create(U.p1); await decide(U.p2, e.id);
    expect(await fail(`delete from public.comms_emergencies where id = $1`, [e.id])).toBe("42501");
    expect(await fail(`update public.comms_emergencies set body = 'changed' where id = $1`, [e.id])).toBe("42501");
  });
});

describe("audit history", () => {
  it("is an append-only hash chain per school that verifies, and detects tampering", async () => {
    const v = await k.R("comms_audit_verify_v1", { p_tenant_id: TA, p_actor_id: U.p1 });
    expect(v.intact).toBe(true); expect(v.checked).toBeGreaterThan(5);
    expect(await k.code("comms_audit_verify_v1", { p_tenant_id: TA, p_actor_id: U.staff })).toBe("42501");
    expect(await fail(`update public.comms_audit_events set action = 'x'`)).toBe("42501");
    expect(await fail(`delete from public.comms_audit_events`)).toBe("42501");
    expect(await fail(`truncate public.comms_audit_events`)).toBe("42501");
    // tampering by a superuser who disables the guard is still caught by the chain
    await k.db.exec(`alter table public.comms_audit_events disable trigger user`);
    await k.db.exec(`update public.comms_audit_events set details = '{"forged":true}'::jsonb where id = (select id from public.comms_audit_events where tenant_id = '${TA}' order by seq limit 1 offset 2)`);
    await k.db.exec(`alter table public.comms_audit_events enable trigger user`);
    const broken = await k.R("comms_audit_verify_v1", { p_tenant_id: TA, p_actor_id: U.p1 });
    expect(broken.intact).toBe(false); expect(broken.first_broken_seq).toBe(3);
    expect((await k.R("comms_audit_verify_v1", { p_tenant_id: TB, p_actor_id: U.pb })).intact).toBe(true);   // another school's chain is separate
  });
});

describe("contact verification", () => {
  it("a correct code verifies; five wrong codes burn it; expiry and the hourly request limit are enforced", async () => {
    const c = await k.R("comms_contact_register_v1", { p_tenant_id: TA, p_actor_id: U.parent2, p_owner_kind: "guardian", p_owner_id: G.g2, p_channel: "email", p_value: "Two@Example.test" });
    expect(c.status).toBe("unverified");
    const issue = (hash: string, now = DAY, actor = U.parent2) => k.R("comms_contact_code_issue_v1", { p_tenant_id: TA, p_actor_id: actor, p_contact_id: c.id, p_code_hash: hash, p_ttl_seconds: 600, p_now: now });
    const verify = (hash: string, now = DAY, actor = U.parent2) => k.R("comms_contact_verify_v1", { p_tenant_id: TA, p_actor_id: actor, p_contact_id: c.id, p_code_hash: hash, p_now: now });
    expect(await k.code("comms_contact_code_issue_v1", { p_tenant_id: TA, p_actor_id: U.parent1, p_contact_id: c.id, p_code_hash: H("a"), p_ttl_seconds: 600, p_now: DAY })).toBe("42501");
    expect(await k.code("comms_contact_code_issue_v1", { p_tenant_id: TA, p_actor_id: U.parent2, p_contact_id: c.id, p_code_hash: "short", p_ttl_seconds: 600, p_now: DAY })).toBe("22023");
    await issue(H("a"));
    expect(await verify(H("b"))).toMatchObject({ verified: false, reason: "wrong_code" });
    expect(await verify(H("a"), "2026-12-19T06:50:00Z")).toMatchObject({ verified: false, reason: "code_expired_or_locked" });   // 20 minutes later: expired
    await issue(H("a"));
    for (let i = 0; i < 5; i++) await verify(H("c"));
    expect(await verify(H("a"))).toMatchObject({ verified: false });                                                                // burned: even the right code no longer works
    for (let i = 0; i < 3; i++) await issue(H("d"));
    expect(await k.code("comms_contact_code_issue_v1", { p_tenant_id: TA, p_actor_id: U.parent2, p_contact_id: c.id, p_code_hash: H("e"), p_ttl_seconds: 600, p_now: DAY })).toBe("P0409");   // the sixth request in an hour
    await issue(H("f"), "2026-12-19T08:00:00Z");
    expect(await verify(H("f"), "2026-12-19T08:01:00Z")).toEqual({ verified: true });
    expect((await k.x.q(`select status, code_hash from public.comms_contact_points where id = $1`, [c.id]))[0]).toEqual({ status: "verified", code_hash: null });
    expect(await verify(H("f"), "2026-12-19T08:02:00Z")).toMatchObject({ verified: false });                                       // a code cannot be reused
  });
  it("a revoked contact can no longer be verified, and the same value cannot be registered by two owners in one school", async () => {
    const c = await k.R("comms_contact_register_v1", { p_tenant_id: TA, p_actor_id: U.parent1, p_owner_kind: "guardian", p_owner_id: G.g1, p_channel: "sms", p_value: "+919800000077" });
    await k.R("comms_contact_revoke_v1", { p_tenant_id: TA, p_actor_id: U.parent1, p_contact_id: c.id });
    expect(await k.code("comms_contact_code_issue_v1", { p_tenant_id: TA, p_actor_id: U.parent1, p_contact_id: c.id, p_code_hash: H("a"), p_ttl_seconds: 600, p_now: DAY })).toBe("P0409");
    expect(await k.code("comms_contact_verify_v1", { p_tenant_id: TA, p_actor_id: U.parent1, p_contact_id: c.id, p_code_hash: H("a"), p_now: DAY })).toBe("P0409");
  });
});

describe("analytics, critical alerts and webhook replay", () => {
  it("analytics are aggregates for school staff only, bounded in time, and state their freshness", async () => {
    const args = (actor: string, tenant = TA) => ({ p_tenant_id: tenant, p_actor_id: actor, p_from: new Date(Date.now() - 30 * 864e5).toISOString(), p_to: new Date(Date.now() + 864e5).toISOString() });
    const a = await k.R("comms_analytics_summary_v1", args(U.staff));
    expect(a).toHaveProperty("as_of"); expect(a).toHaveProperty("by_channel"); expect(a).toHaveProperty("failure_trend"); expect(a).toHaveProperty("critical_undelivered");
    expect(a.by_channel.in_app.total).toBeGreaterThan(0);
    expect(JSON.stringify(a)).not.toMatch(/\+91980|@example\.test/);                                       // no contact details or identities
    expect(await k.code("comms_analytics_summary_v1", args(U.teacher))).toBe("42501");
    expect(await k.code("comms_analytics_summary_v1", args(U.parent1))).toBe("42501");
    expect(await k.code("comms_analytics_summary_v1", args(U.pb))).toBe("42501");                          // wrong school
    expect(await k.code("comms_analytics_summary_v1", { ...args(U.staff), p_to: "2027-06-01T00:00:00Z" })).toBe("22023");
    expect((await k.R("comms_analytics_summary_v1", args(U.pb, TB))).by_channel).toEqual({});             // another school sees only its own (nothing)
  });
  it("an undelivered critical message raises one alert for each principal, once", async () => {
    await k.template("c.alert", "in_app", "critical", "Alert {{name}}", ["name"]);
    const m = await k.enqueue({ tpl: "c.alert", category: "critical", id: G.g1, dedupe: k.key("alert") });
    const later = new Date(Date.now() + 20 * 60_000).toISOString();       // created_at is the real clock, so look 20 minutes ahead of it
    expect(await k.R<number>("comms_critical_alerts_v1", { p_now: new Date(Date.now() + 60_000).toISOString() })).toBe(0);   // a fresh message is not alerted yet
    const n = await k.R<number>("comms_critical_alerts_v1", { p_now: later });
    expect(n).toBeGreaterThanOrEqual(1);
    const notified = (await k.x.q(`select count(*)::int n from public.in_app_notifications where tenant_id = $1 and title = 'A critical message was not delivered'`, [TA]))[0]!.n;
    expect(notified).toBeGreaterThanOrEqual(2);                                                             // both principals
    expect(await k.R<number>("comms_critical_alerts_v1", { p_now: later })).toBe(0);                        // only once per message
    expect((await k.x.q(`select count(*)::int n from public.comms_audit_events where action = 'alert.critical_undelivered' and resource_id = $1`, [m.id]))[0]!.n).toBe(1);
  });
  it("a webhook body is processed once: replays are refused, an unfinished one is retried only after a lull, a failed one can be retried", async () => {
    const claim = (hash: string, now = DAY, provider = "msg91", tenant = TA) => k.R("comms_webhook_claim_v1", { p_tenant_id: tenant, p_provider: provider, p_body_hash: hash, p_now: now });
    const a = await claim(H("1")); expect(a.state).toBe("new");
    expect((await claim(H("1"))).state).toBe("in_progress");
    expect((await claim(H("1"), "2026-12-19T06:40:00Z")).state).toBe("retry");
    await k.x.q(`update public.webhook_events set status = 'processed' where id = $1`, [a.event_id]);
    expect((await claim(H("1"))).state).toBe("replay");
    expect((await claim(H("1"), DAY, "msg91", TB)).state).toBe("new");                                      // the same body for another school is its own event
    expect((await claim(H("1"), DAY, "meta")).state).toBe("new");                                           // and for another provider
    await k.x.q(`update public.webhook_events set status = 'failed' where id = $1`, [a.event_id]);
    expect((await claim(H("1"))).state).toBe("retry");
    expect(await k.code("comms_webhook_claim_v1", { p_tenant_id: TA, p_provider: "msg91", p_body_hash: "not-a-hash", p_now: DAY })).toBe("22023");
    const stored = (await k.x.q(`select payload from public.webhook_events where id = $1`, [a.event_id]))[0]!.payload;
    expect(stored).toEqual({ kind: "comms" });                                                              // only the hash is kept, never the body
  });
});
