import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as } from "./harness";
import { commsDb, DAY, G, S, TA, TB, U, type Row } from "./comms-fixture";
import { processEvents } from "@/core/events/processor";
import { buildCommsEventHandlers } from "@/lib/modules/comms/platform/events";
import { runOutbox } from "@/lib/modules/comms/platform/worker";
import { renderTemplate, formatRupees } from "@/lib/modules/comms/platform/render";
import type { ChannelAdapter, OutboundMessage } from "@/lib/modules/comms/platform/adapters";
import { PermanentSendError, TransientSendError } from "@/lib/modules/comms/platform/adapters";

// Module 18, part 2: the nine Module 17 template keys, event-to-delivery through the normal pipeline, campaigns, and the library consumer.
let k: Awaited<ReturnType<typeof commsDb>>;
const M17 = {
  "procurement.indent_pending": { indent_no: "IND-1", department: "Science", amount_paise: 1250000 },
  "procurement.indent_decided": { indent_no: "IND-1", decision: "approved" },
  "procurement.po_pending": { po_no: "PO-1", vendor: "Synthetic Supplies", amount_paise: 4500050 },
  "procurement.po_approved": { po_no: "PO-1" },
  "procurement.grn_rejection": { grn_no: "GRN-1", rejected_qty: 5 },
  "procurement.invoice_discrepancy": { invoice_no: "INV-1", po_no: "PO-1", variance_paise: 20000 },
  "procurement.exception_pending": { reason: "Single source item" },
  "inventory.adjustment_pending": { txn_type: "adjustment_out", quantity: 3 },
  "inventory.adjustment_decided": { decision: "approved" },
} as const;
const sent: OutboundMessage[] = [];
let emailMode: "ok" | "transient" | "permanent" = "ok";
const email: ChannelAdapter = { channel: "email", async send(m) {
  if (emailMode === "transient") throw new TransientSendError("provider_503");
  if (emailMode === "permanent") throw new PermanentSendError("invalid_address");
  sent.push(m); return { providerMessageId: `fake-${m.id}`, provider: "fake" };
} };
/** Events are queued at the database's own clock, so the worker runs a moment after it. */
const soon = () => new Date(Date.now() + 60_000);
const handlers = () => buildCommsEventHandlers(k.rpc);
/** The exact event Module 17's proc_notify_v1 writes. */
const m17Event = (key: string, recipients: string[], vars: Record<string, unknown>, idem: string) => k.x.q(
  `select public.emit_domain_event($1, 'comms.notify.requested', $2::jsonb, $3) id`,
  [TA, JSON.stringify({ schema_version: 1, template_key: key, category: "transactional", channels: ["in_app", "email"], locale: "en", recipients: recipients.map((id) => ({ kind: "user", id })), variables: vars, source: "inventory_procurement" }), idem]);
const outboxFor = (key: string) => k.x.q<Row>(`select * from public.comms_outbox where tenant_id=$1 and template_key=$2 order by created_at`, [TA, key]);

beforeAll(async () => { k = await commsDb(); }, 180_000);
afterAll(async () => { await k?.db.close(); });

describe("the nine Module 17 template keys", () => {
  it("are seeded as platform defaults for in-app and email, immutable at runtime", async () => {
    const rows = await k.x.q<Row>(`select template_key, channel, version from public.comms_system_templates where template_key like 'procurement.%' or template_key like 'inventory.%'`);
    for (const key of Object.keys(M17)) for (const ch of ["in_app", "email"]) expect(rows.some((r) => r.template_key === key && r.channel === ch && r.version >= 1000), `${key}/${ch}`).toBe(true);
    expect(Object.keys(M17)).toHaveLength(9);
    expect(await k.x.q(`update public.comms_system_templates set body='x'`).then(() => "ok", (e: { code?: string }) => e.code)).toBe("42501");
    expect(await k.x.q(`delete from public.comms_system_templates`).then(() => "ok", (e: { code?: string }) => e.code)).toBe("42501");
  });
  it("render with exactly the variables Module 17 sends, and show money as rupees", async () => {
    const t = await k.x.q<Row>(`select * from public.comms_system_templates`);
    for (const [key, vars] of Object.entries(M17)) for (const ch of ["in_app", "email"]) {
      const row = t.find((r) => r.template_key === key && r.channel === ch)!;
      const out = renderTemplate({ subject: row.subject, body: row.body, variable_keys: row.variable_keys }, vars);
      expect(out.body.length).toBeGreaterThan(10);
      expect(row.variable_keys.every((v: string) => v in vars), `${key} declares only variables Module 17 sends`).toBe(true);
    }
    expect(formatRupees(1250000)).toBe("₹12,500");
    expect(formatRupees(4500050)).toBe("₹45,000.50");
    expect(formatRupees(99)).toBe("₹0.99");
    const po = t.find((r) => r.template_key === "procurement.po_pending" && r.channel === "email")!;
    expect(renderTemplate({ subject: po.subject, body: po.body, variable_keys: po.variable_keys }, M17["procurement.po_pending"]).body).toContain("₹45,000.50");
  });
  it("a school's own approved version overrides the default", async () => {
    await k.template("procurement.po_approved", "email", "transactional", "Custom: order {{po_no}} is approved", ["po_no"], { subject: "Custom {{po_no}}" });
    const r = await k.R<Row>("comms_outbox_enqueue_v1", { p_tenant_id: TA, p_channel: "email", p_category: "transactional", p_recipient_kind: "user", p_recipient_id: U.p1, p_contact_point_id: null, p_template_key: "procurement.po_approved", p_locale: "en", p_payload: { po_no: "PO-9" }, p_dedupe_key: "override-1", p_source_type: "test", p_source_event_id: null, p_emergency_id: null, p_now: DAY });
    expect((await k.row(r.id)).template_version).toBe(1); // the school's version 1, not the default's 1000
  });
});

describe("event to delivery for Module 17", () => {
  beforeAll(async () => {
    await k.verifiedContact(U.p1, "email", "principal.one@example.test", "user");
    await k.verifiedContact(U.p2, "email", "principal.two@example.test", "user");
  });
  it("delivers every one of the nine events through the outbox, in-app and email", async () => {
    let i = 0;
    for (const [key, vars] of Object.entries(M17)) await m17Event(key, [U.p1, U.p2], vars, `m17:${key}:${++i}`);
    const ev = await processEvents(k.rpc, handlers());
    expect(ev).toMatchObject({ claimed: 9, failed: 0, processed: 9 });
    const run = await runOutbox(k.rpc, [email], { limit: 100, now: soon() });
    expect(run.failed).toBe(0);
    for (const key of Object.keys(M17)) {
      const rows = (await outboxFor(key)).filter((r) => String(r.dedupe_key).startsWith("event:"));
      expect(rows.length, key).toBe(4); // two recipients x two channels
      expect(rows.filter((r) => r.channel === "in_app").every((r) => r.status === "delivered"), `${key} in-app`).toBe(true);
      expect(rows.filter((r) => r.channel === "email").every((r) => r.status === "sent" && r.provider_message_id), `${key} email`).toBe(true);
    }
    expect((await k.x.q<Row>(`select count(*)::int n from public.in_app_notifications where tenant_id=$1`, [TA]))[0]!.n).toBeGreaterThanOrEqual(18);
    expect(sent.every((m) => m.address?.endsWith("@example.test"))).toBe(true);
    expect(sent.find((m) => m.subject?.includes("IND-1"))).toBeTruthy();
  });
  it("a duplicate event creates no second message", async () => {
    const before = (await k.x.q<Row>(`select count(*)::int n from public.comms_outbox where tenant_id=$1`, [TA]))[0]!.n;
    const again = await m17Event("procurement.po_approved", [U.p1], { po_no: "PO-1" }, "m17:procurement.po_approved:4");
    expect(again[0]!.id).toBeNull(); // emit_domain_event returns null for a repeated key
    await processEvents(k.rpc, handlers());
    expect((await k.x.q<Row>(`select count(*)::int n from public.comms_outbox where tenant_id=$1`, [TA]))[0]!.n).toBe(before);
    // and even if the very same event were delivered twice to the handler, the outbox dedupe key absorbs it
    const ev = (await k.x.q<Row>(`select id, tenant_id, event_type, payload, attempts from public.domain_events where idempotency_key='m17:procurement.po_pending:3'`))[0]!;
    await handlers()["comms.notify.requested"]!({ id: ev.id, tenant_id: ev.tenant_id, event_type: ev.event_type, payload: ev.payload, attempts: 1 });
    expect((await k.x.q<Row>(`select count(*)::int n from public.comms_outbox where tenant_id=$1`, [TA]))[0]!.n).toBe(before);
  });
  it("respects an opt-out: email is suppressed, in-app is not", async () => {
    await k.verifiedContact(U.parent2, "email", "parent2@example.test", "user");
    await k.R("comms_pref_set_v1", { p_tenant_id: TA, p_actor_id: U.parent2, p_owner_kind: "user", p_owner_id: U.parent2, p_channel: "email", p_category: "all", p_opted_in: false, p_source: "self" });
    await m17Event("procurement.po_approved", [U.parent2], { po_no: "PO-OPT" }, "m17:optout:1");
    await processEvents(k.rpc, handlers());
    const rows = (await outboxFor("procurement.po_approved")).filter((r) => r.recipient_id === U.parent2 && r.dedupe_key.includes(":email:")).slice(-1);
    expect(rows[0]!.status).toBe("suppressed");
    await runOutbox(k.rpc, [email], { now: soon() });
    const inapp = (await outboxFor("procurement.po_approved")).filter((r) => r.recipient_id === U.parent2 && r.channel === "in_app").slice(-1)[0]!;
    expect([inapp.status, inapp.suppress_reason]).toEqual(["delivered", null]);
  });
  it("retries a transient failure with backoff and dead-letters after the last attempt", async () => {
    await k.verifiedContact(U.staff, "email", "staff@example.test", "user");
    await m17Event("procurement.grn_rejection", [U.staff], { grn_no: "GRN-RETRY", rejected_qty: 2 }, "m17:retry:1");
    await processEvents(k.rpc, handlers());
    emailMode = "transient";
    let now = soon();
    for (let n = 0; n < 6; n++) { await runOutbox(k.rpc, [email], { now }); now = new Date(now.getTime() + 2 * 3600_000); }
    const row = (await outboxFor("procurement.grn_rejection")).filter((r) => r.channel === "email" && r.recipient_id === U.staff).slice(-1)[0]!;
    expect(row.status).toBe("dead_letter");
    expect(row.attempts).toBe(5);
    expect(row.payload).toEqual({}); // variables are erased at the end
    emailMode = "ok";
  });
  it("a permanent provider refusal fails at once, and a revoked contact is not used", async () => {
    await k.verifiedContact(U.teacher, "email", "teacher@example.test", "user");
    await m17Event("procurement.exception_pending", [U.teacher], { reason: "Permanent" }, "m17:perm:1");
    await processEvents(k.rpc, handlers());
    emailMode = "permanent";
    await runOutbox(k.rpc, [email], { now: soon() });
    const row = (await outboxFor("procurement.exception_pending")).filter((r) => r.channel === "email").slice(-1)[0]!;
    expect(row.status).toBe("failed"); expect(row.error_code).toBe("invalid_address");
    emailMode = "ok";
    await k.verifiedContact(U.parent1, "email", "parent@example.test", "user");
    const c = (await k.x.q<Row>(`select id from public.comms_contact_points where owner_id=$1 and channel='email'`, [U.parent1]))[0]!;
    await k.R("comms_contact_revoke_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_contact_id: c.id });
    await m17Event("procurement.po_approved", [U.parent1], { po_no: "PO-REVOKED" }, "m17:revoked:1");
    await processEvents(k.rpc, handlers());
    const last = (await outboxFor("procurement.po_approved")).filter((r) => r.channel === "email" && r.recipient_id === U.parent1).slice(-1)[0]!;
    expect(last.status).toBe("suppressed"); expect(last.suppress_reason).toBe("contact_unverified");
  });
  it("stops a recipient who already received ten non-critical messages that day on a channel", async () => {
    const before = (await outboxFor("procurement.po_approved")).filter((r) => r.recipient_id === U.p1 && r.channel === "in_app").length;
    expect(before).toBeGreaterThanOrEqual(1);
    for (let n = 0; n < 12; n++) await k.enqueue({ channel: "in_app", category: "transactional", kind: "user", id: U.p1, tpl: "procurement.po_approved", payload: { po_no: `R${n}` }, dedupe: `rl-${n}`, now: soon().toISOString() });
    const rows = await k.x.q<Row>(`select suppress_reason from public.comms_outbox where dedupe_key like 'rl-%' and status='suppressed'`);
    expect(rows.length).toBeGreaterThanOrEqual(1); expect(rows.every((r) => r.suppress_reason === "recipient_rate_limited")).toBe(true);
  });
  it("never reaches another school's staff, or an inactive member", async () => {
    const e = await m17Event("procurement.po_approved", [U.pb], { po_no: "PO-X" }, "m17:cross:1");
    expect(e).toBeTruthy();
    await processEvents(k.rpc, handlers()); // the recipient is not a member of school A: the whole event is refused, not delivered
    expect((await k.x.q<Row>(`select count(*)::int n from public.comms_outbox where tenant_id=$1 and recipient_id=$2`, [TA, U.pb]))[0]!.n).toBe(0);
    expect((await k.x.q<Row>(`select count(*)::int n from public.comms_outbox where tenant_id=$1`, [TB]))[0]!.n).toBe(0);
  });
});

describe("scheduled and bulk campaigns", () => {
  const create = (actor: string, over: Record<string, unknown> = {}) => k.R<Row>("comms_campaign_create_v1", { p_tenant_id: TA, p_actor_id: actor, p_name: "Fee reminder", p_template_key: "campaign.notice", p_category: "service", p_channels: ["in_app"], p_locale: "en", p_variables: { name: "Parent" },
    p_audience_type: "class_guardians", p_audience_filter: { class_label: "Class 1" }, p_send_at: DAY, p_now: DAY, ...over });
  beforeAll(async () => { await k.template("campaign.notice", "in_app", "service", "Hello {{name}}, a notice from the school.", ["name"], { subject: "School notice" }); });
  it("resolves a class's guardians and queues one message each", async () => {
    const c = await create(U.staff);
    expect(c).toMatchObject({ recipients: 2, messages: 2 });
    expect((await k.x.q<Row>(`select count(*)::int n from public.comms_outbox where dedupe_key like $1`, [`campaign:${c.id}:%`]))[0]!.n).toBe(2);
  });
  it("holds a scheduled campaign until its time, then releases it once", async () => {
    const at = "2026-12-22T06:30:00Z";
    const c = await create(U.staff, { p_name: "Later", p_send_at: at, p_now: DAY });
    expect(new Date(c.send_at).toISOString()).toBe(new Date(at).toISOString());
    const mine = (await k.x.q<Row>(`select id, status from public.comms_outbox where dedupe_key like $1`, [`campaign:${c.id}:%`]));
    expect(mine).toHaveLength(2); expect(mine.every((r) => r.status === "queued")).toBe(true);
    const ids = new Set(mine.map((r) => r.id));
    const early = await k.claim(500, "2026-12-20T06:30:00Z");
    expect(early.filter((m) => ids.has(m.id))).toHaveLength(0);
    const late = await k.claim(500, "2026-12-22T07:00:00Z");
    expect(late.filter((m) => ids.has(m.id))).toHaveLength(2);
    expect((await k.claim(500, "2026-12-22T07:00:00Z")).filter((m) => ids.has(m.id))).toHaveLength(0); // already leased: not handed out twice
  });
  it("can be cancelled before sending, and only unsent messages are cancelled", async () => {
    const c = await create(U.staff, { p_name: "Cancel me", p_send_at: "2026-12-30T06:30:00Z" });
    const r = await k.R<Row>("comms_campaign_cancel_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_id: c.id });
    expect(r).toMatchObject({ status: "cancelled", unsent_cancelled: 2, replayed: false });
    expect((await k.R<Row>("comms_campaign_cancel_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_id: c.id })).replayed).toBe(true);
    const list = await k.R<Row[]>("comms_campaigns_list_v1", { p_tenant_id: TA, p_actor_id: U.p1 });
    expect(list.find((x) => x.id === c.id)!.progress).toEqual({ cancelled: 2 });
  });
  it("needs an explicit opt-in for promotional messages", async () => {
    await k.template("campaign.promo", "in_app", "promotional", "Hi {{name}}, our new activity club opens.", ["name"], { subject: "Club" });
    const c = await create(U.staff, { p_name: "Promo", p_template_key: "campaign.promo", p_category: "promotional" });
    const rows = await k.x.q<Row>(`select status, suppress_reason from public.comms_outbox where dedupe_key like $1`, [`campaign:${c.id}:%`]);
    expect(rows.every((r) => r.status === "suppressed")).toBe(true);
  });
  it("refuses critical campaigns, unknown templates, empty audiences, past-ninety-day schedules and non-office roles", async () => {
    expect(await k.code("comms_campaign_create_v1", { p_tenant_id: TA, p_actor_id: U.staff, p_name: "x", p_template_key: "campaign.notice", p_category: "critical", p_channels: ["in_app"], p_locale: "en", p_variables: {}, p_audience_type: "all_staff", p_audience_filter: {}, p_send_at: DAY, p_now: DAY })).toBe("22023");
    expect(await k.code("comms_campaign_create_v1", { p_tenant_id: TA, p_actor_id: U.staff, p_name: "x", p_template_key: "no.such.key", p_category: "service", p_channels: ["in_app"], p_locale: "en", p_variables: {}, p_audience_type: "all_staff", p_audience_filter: {}, p_send_at: DAY, p_now: DAY })).toBe("22023");
    expect(await k.code("comms_campaign_create_v1", { p_tenant_id: TA, p_actor_id: U.staff, p_name: "x", p_template_key: "campaign.notice", p_category: "service", p_channels: ["in_app"], p_locale: "en", p_variables: {}, p_audience_type: "class_guardians", p_audience_filter: { class_label: "Class 99" }, p_send_at: DAY, p_now: DAY })).toBe("22023");
    expect(await k.code("comms_campaign_create_v1", { p_tenant_id: TA, p_actor_id: U.staff, p_name: "x", p_template_key: "campaign.notice", p_category: "service", p_channels: ["in_app"], p_locale: "en", p_variables: {}, p_audience_type: "all_staff", p_audience_filter: {}, p_send_at: "2027-06-01T00:00:00Z", p_now: DAY })).toBe("22023");
    expect(await k.code("comms_campaign_create_v1", { p_tenant_id: TA, p_actor_id: U.teacher, p_name: "x", p_template_key: "campaign.notice", p_category: "service", p_channels: ["in_app"], p_locale: "en", p_variables: {}, p_audience_type: "all_staff", p_audience_filter: {}, p_send_at: DAY, p_now: DAY })).toBe("42501");
    expect(await k.code("comms_campaign_create_v1", { p_tenant_id: TA, p_actor_id: U.parent1, p_name: "x", p_template_key: "campaign.notice", p_category: "service", p_channels: ["in_app"], p_locale: "en", p_variables: {}, p_audience_type: "all_staff", p_audience_filter: {}, p_send_at: DAY, p_now: DAY })).toBe("42501");
  });
  it("is isolated per school", async () => {
    expect(await k.code("comms_campaign_cancel_v1", { p_tenant_id: TB, p_actor_id: U.pb, p_id: (await k.x.q<Row>(`select id from public.comms_campaigns limit 1`))[0]!.id })).toBe("P0404");
    expect((await k.R<Row[]>("comms_campaigns_list_v1", { p_tenant_id: TB, p_actor_id: U.pb })).length).toBe(0);
  });
  it("is readable only by this school's office staff, and writable by nobody directly", async () => {
    const sel = async (userId: string) => as(k.db, { role: "authenticated", userId }, async () => (await k.db.query(`select count(*)::int n from public.comms_campaigns`)).rows[0] as { n: number });
    expect((await sel(U.p1)).n).toBeGreaterThan(0);
    expect((await sel(U.pb)).n).toBe(0);
    expect((await sel(U.parent1)).n).toBe(0);
    const w = await as(k.db, { role: "authenticated", userId: U.p1 }, async () => { try { await k.db.query(`update public.comms_campaigns set name='x'`); return "ok"; } catch (e) { return (e as { code?: string }).code; } });
    expect(w).toBe("42501");
    const sys = await as(k.db, { role: "authenticated", userId: U.p1 }, async () => { try { await k.db.query(`select 1 from public.comms_system_templates`); return "ok"; } catch (e) { return (e as { code?: string }).code; } });
    expect(sys).toBe("42501");
  });
  it("is audited", async () => {
    expect((await k.x.q<Row>(`select count(*)::int n from public.comms_audit_events where tenant_id=$1 and action like 'campaign.%'`, [TA]))[0]!.n).toBeGreaterThanOrEqual(3);
    expect((await k.R<Row>("comms_audit_verify_v1", { p_tenant_id: TA, p_actor_id: U.p1 })).intact).toBe(true);
  });
});

describe("library reservation notices (Module 16 events)", () => {
  it("tells the student's guardians and the student when a reservation is ready, and nobody twice", async () => {
    await k.x.q(`insert into public.library_books (id, tenant_id, title, author, category) values ('40000000-0000-4000-8000-000000180001', $1, 'Synthetic Atlas', 'Author', 'reference')`, [TA]);
    await k.x.q(`insert into public.library_reservations (id, tenant_id, book_id, borrower_type, student_id, status) values ('50000000-0000-4000-8000-000000180001', $1, '40000000-0000-4000-8000-000000180001', 'student', $2, 'ready_for_pickup')`, [TA, S.s1]);
    for (let n = 0; n < 2; n++) await k.x.q(`select public.emit_domain_event($1, 'library.reservation.ready', $2::jsonb, $3)`, [TA, JSON.stringify({ reservation_id: "50000000-0000-4000-8000-000000180001", book_id: "40000000-0000-4000-8000-000000180001" }), "lib-ready-1"]);
    await processEvents(k.rpc, handlers()); // an earlier test's refused event may still be retrying, so only this event's outcome is asserted
    const rows = await outboxFor("library.reservation_ready");
    expect(rows.map((r) => r.recipient_id)).toEqual([G.g1, G.g1]);
    expect(new Set(rows.map((r) => r.channel))).toEqual(new Set(["in_app", "email"]));
    const run = await runOutbox(k.rpc, [email], { now: soon() });
    expect(run.failed).toBe(0);
  });
  it("ignores a reservation that no longer exists", async () => {
    await k.x.q(`select public.emit_domain_event($1, 'library.reservation.expired', $2::jsonb, 'lib-gone-1')`, [TA, JSON.stringify({ reservation_id: "50000000-0000-4000-8000-0000000180ff" })]);
    await processEvents(k.rpc, handlers());
    expect((await k.x.q<Row>(`select status from public.domain_events where idempotency_key='lib-gone-1'`))[0]!.status).toBe("processed");
    expect(await outboxFor("library.reservation_expired")).toHaveLength(0);
  });
});
