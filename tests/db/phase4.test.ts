import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomBytes } from "node:crypto";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, rows, RpcError, type Rpc } from "@/lib/db/rpc";
import { createDispatcher } from "@/core/notifications/dispatcher";
import { EntitlementError } from "@/lib/entitlements/guard";
import type { ChannelProvider } from "@/core/notifications/types";
import { createTokenVault } from "@/modules/integrations/whatsapp/crypto";
import { saveWhatsAppAccount } from "@/modules/integrations/whatsapp/provider";
import { handleWhatsAppWebhook } from "@/modules/integrations/whatsapp/webhook";
import { settlePaymentEvent } from "@/modules/fee-recovery/service";
import { composeDigest, type PulseSnapshot } from "@/modules/principal-pulse/digest";
import { processEvents } from "@/core/events/processor";
import { buildHandlers } from "@/core/events/handlers";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const UA = "10000000-0000-4000-8000-0000000000a1"; // principal A
const UB = "10000000-0000-4000-8000-0000000000b1"; // principal B
const UP = "10000000-0000-4000-8000-0000000000c1"; // parent A
const S = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PHONE = "+919876543210";
const ALL = ["website_core", "whatsapp_hub", "fee_recovery", "principal_pulse", "dpdp_vault", "admission_crm"];

let db: PGlite;
let rpc: Rpc;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const failCode = async (fn: string, args: Record<string, unknown>) => {
  try { await call(rpc, fn, args); } catch (e) { if (e instanceof RpcError) return e.code; throw e; }
  throw new Error(`${fn} unexpectedly succeeded`);
};

const sentProvider = (): ChannelProvider & { sent: number } => {
  const p = { channel: "whatsapp" as const, sent: 0, async send() { p.sent++; return { providerMessageId: `wamid.${randomBytes(6).toString("hex")}` }; } };
  return p;
};
const requirePlugin = async (tenantId: string, plugin: string) => { if (tenantId === TB) throw new EntitlementError("plugin_not_entitled", plugin); };
const dispatcherWith = (provider: ChannelProvider) => createDispatcher({ db: rpc, providers: { whatsapp: provider }, hashSecret: "test-secret", requirePlugin });
const balance = async (t = TA) => Number((await q<{ balance: string }>(`select balance from public.tenant_wallets where tenant_id=$1 and wallet_type='whatsapp_credits'`, [t]))[0]?.balance ?? 0);
const req = (key: string, over: Record<string, unknown> = {}) => ({
  tenantId: TA, channel: "whatsapp" as const, category: "utility" as const, eventType: "fee.overdue", templateName: "fee_overdue_v1",
  recipientPhone: PHONE, variables: ["x"], idempotencyKey: key, ...over,
});

beforeAll(async () => {
  db = await createDb();
  rpc = pgliteRpc(db);
  await db.exec(`
    insert into auth.users (id) values ('${UA}'), ('${UB}'), ('${UP}');
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${UA}', 'principal', 'active'), ('${TB}', '${UB}', 'principal', 'active'), ('${TA}', '${UP}', 'parent', 'active');
    insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values ${ALL.map((k) => `('${TA}', '${k}', true)`).join(",")}, ('${TB}', 'website_core', true);
    insert into public.students (id, tenant_id, admission_no, full_name, class_label, guardian_name, guardian_phone, sibling_group_id) values
      ('${S(1)}', '${TA}', 'A001', 'Aarav Sharma', '10', 'Rohit Sharma', '${PHONE}', '30000000-0000-4000-8000-000000000001'),
      ('${S(2)}', '${TA}', 'A002', 'Anaya Sharma', '8',  'Rohit Sharma', '${PHONE}', '30000000-0000-4000-8000-000000000001'),
      ('${S(3)}', '${TA}', 'A003', 'Kabir Verma',  '12', 'Neha Verma',   '+919811111111', null),
      ('${S(9)}', '${TB}', 'B001', 'Other School', '5',  null, null, null);
  `);
  await db.exec(`update public.students set dob = (current_date - interval '17 years 11 months')::date where id = '${S(3)}'`);
  await call(rpc, "wallet_credit", { p_tenant_id: TA, p_wallet_type: "whatsapp_credits", p_amount: 40, p_reason: "seed", p_idempotency_key: "seed" });
  await db.exec(`
    insert into public.whatsapp_accounts (tenant_id, waba_id, phone_number_id, access_token_ciphertext, status)
    values ('${TA}', '1234567890', '555000111', 'v1:1:aaaa:bbbb:cccc', 'verified');
    insert into public.whatsapp_templates (tenant_id, name, category, meta_status, body) values
      ('${TA}', 'fee_overdue_v1', 'utility', 'approved', 'Fee due'), ('${TA}', 'promo_v1', 'marketing', 'approved', 'Promo');
  `);
});
afterAll(async () => { await db.close(); });

describe("RLS isolation for Phase 4 tables (real Postgres)", () => {
  const TABLES = ["students", "attendance_daily", "notification_preferences", "whatsapp_templates", "message_logs", "webhook_events", "fee_structures",
    "student_invoices", "fee_payments", "fee_payment_allocations", "fee_collect_requests", "upi_mandates", "admission_leads", "admission_stage_history",
    "consent_notice_versions", "consent_events", "erasure_requests", "apaar_records", "breach_incidents", "transport_documents", "pulse_digests"];

  it("a principal only sees their own school; the other school's principal sees none of it", async () => {
    await db.exec(`insert into public.message_logs (tenant_id, channel, category, recipient_hash, idempotency_key) values ('${TA}', 'whatsapp', 'utility', 'h', 'iso-1')`);
    const count = (userId: string, t: string) => as(db, { role: "authenticated", userId }, async () => (await db.query<{ n: number }>(`select count(*)::int n from public.${t}`)).rows[0]!.n);
    expect(await count(UA, "students")).toBe(3);
    expect(await count(UB, "students")).toBe(1); // only B's own student
  });

  it("every Phase 4 table: anon is denied, authenticated cannot write, parents see nothing", async () => {
    for (const t of TABLES) {
      expect(await denied(as(db, { role: "anon" }, () => db.query(`select 1 from public.${t}`))), t).toBe("42501");
      expect(await denied(as(db, { role: "authenticated", userId: UA }, () => db.exec(`delete from public.${t}`))), t).toBe("42501");
      expect(await denied(as(db, { role: "authenticated", userId: UA }, () => db.exec(`update public.${t} set tenant_id = tenant_id`))), t).toBe("42501");
      const seen = await as(db, { role: "authenticated", userId: UP }, async () => (await db.query(`select 1 from public.${t}`)).rows.length);
      expect(seen, t).toBe(0);
    }
  });

  it("the school's principal sees only their tenant", async () => {
    const ids = await as(db, { role: "authenticated", userId: UB }, async () => (await db.query<{ tenant_id: string }>(`select tenant_id from public.students`)).rows);
    expect(ids.every((r) => r.tenant_id === TB)).toBe(true);
    const a = await as(db, { role: "authenticated", userId: UA }, async () => (await db.query<{ tenant_id: string }>(`select tenant_id from public.students`)).rows);
    expect(a.length).toBe(3);
    expect(a.every((r) => r.tenant_id === TA)).toBe(true);
  });

  it("the WABA access token column is unreadable by any client role, other columns are readable by the principal", async () => {
    const asA = { role: "authenticated", userId: UA } as const;
    expect(await denied(as(db, asA, () => db.query(`select access_token_ciphertext from public.whatsapp_accounts`)))).toBe("42501");
    expect(await denied(as(db, asA, () => db.query(`select * from public.whatsapp_accounts`)))).toBe("42501");
    const r = await as(db, asA, async () => (await db.query(`select waba_id, status from public.whatsapp_accounts`)).rows);
    expect(r).toHaveLength(1);
    const other = await as(db, { role: "authenticated", userId: UB }, async () => (await db.query(`select waba_id from public.whatsapp_accounts`)).rows);
    expect(other).toHaveLength(0);
  });

  it("client roles cannot call any Phase 4 function", async () => {
    for (const fn of ["notification_reserve", "fee_apply_payment", "dpdp_revoke_consent", "crm_move_stage", "principal_pulse_snapshot", "whatsapp_account_for_send"]) {
      const d = await q<{ oid: string }>(`select p.oid::text oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1`, [fn]);
      expect(d.length, fn).toBe(1);
      const ok = await q<{ a: boolean; b: boolean }>(`select has_function_privilege('authenticated', $1::oid, 'execute') a, has_function_privilege('anon', $1::oid, 'execute') b`, [d[0]!.oid]);
      expect(ok[0], fn).toEqual({ a: false, b: false });
    }
  });
});

describe("plugin gate inside the database", () => {
  it("a school without the plugin is refused by SQL itself (P0403)", async () => {
    expect(await failCode("fee_apply_payment", { p_tenant_id: TB, p_student_id: S(9), p_amount_paise: 100, p_method: "cash", p_provider: null, p_provider_txn_id: null, p_idempotency_key: "x" })).toBe("P0403");
    expect(await failCode("principal_pulse_snapshot", { p_tenant_id: TB, p_as_of: "2026-11-28" })).toBe("P0403");
    expect(await failCode("dpdp_open_breach", { p_tenant_id: TB, p_summary: "x", p_categories: [], p_affected: 1 })).toBe("P0403");
    expect(await failCode("notification_reserve", { p_tenant_id: TB, p_channel: "whatsapp", p_category: "utility", p_event_type: "a.b", p_template_name: "t", p_recipient_hash: "h", p_recipient_last4: "3210", p_idempotency_key: "k", p_cost_paise: 17, p_provider_cost_paise: 14 })).toBe("P0403");
  });
  it("an expired or disabled entitlement is refused", async () => {
    await db.exec(`update public.tenant_entitlements set valid_until = now() - interval '1 day' where tenant_id='${TA}' and plugin_key='principal_pulse'`);
    expect(await failCode("principal_pulse_snapshot", { p_tenant_id: TA, p_as_of: "2026-11-28" })).toBe("P0403");
    await db.exec(`update public.tenant_entitlements set valid_until = null where tenant_id='${TA}' and plugin_key='principal_pulse'`);
  });
  it("the app-level dispatcher refuses an un-entitled school before touching the database", async () => {
    const p = sentProvider();
    const out = await dispatcherWith(p).send(req("ent-1", { tenantId: TB }));
    expect(out.status).toBe("blocked_not_entitled");
    expect(p.sent).toBe(0);
  });
});

describe("atomic prepaid wallet: WhatsApp can never run on credit", () => {
  it("40p balance, 17p/utility message: exactly 2 send, the 3rd is blocked, balance stays >= 0", async () => {
    const p = sentProvider(), d = dispatcherWith(p);
    expect((await d.send(req("w-1"))).status).toBe("sent");
    expect((await d.send(req("w-2"))).status).toBe("sent");
    const third = await d.send(req("w-3"));
    expect(third.status).toBe("blocked_low_balance");
    expect(p.sent).toBe(2);
    expect(await balance()).toBe(6);
    const log = await q<{ status: string; charged: boolean }>(`select status, charged from public.message_logs where idempotency_key='w-3'`);
    expect(log[0]).toEqual({ status: "blocked_low_balance", charged: false });
  });
  it("a retry with the same idempotency key neither sends nor charges again", async () => {
    const p = sentProvider();
    const before = await balance();
    expect((await dispatcherWith(p).send(req("w-1"))).status).toBe("duplicate");
    expect(p.sent).toBe(0);
    expect(await balance()).toBe(before);
  });
  it("20 concurrent sends against a 5-message balance: exactly 5 succeed, never negative, ledger reconciles", async () => {
    await call(rpc, "wallet_credit", { p_tenant_id: TA, p_wallet_type: "whatsapp_credits", p_amount: 85 - (await balance()), p_reason: "topup", p_idempotency_key: "topup-1" });
    expect(await balance()).toBe(85);
    const p = sentProvider(), d = dispatcherWith(p);
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => d.send(req(`c-${i}`))));
    expect(results.filter((r) => r.status === "sent")).toHaveLength(5);
    expect(results.filter((r) => r.status === "blocked_low_balance")).toHaveLength(15);
    expect(p.sent).toBe(5);
    expect(await balance()).toBe(0);
    const sum = await q<{ s: string }>(`select sum(delta)::text s from public.wallet_ledger where tenant_id='${TA}' and reason like 'message:%'`);
    expect(Number(sum[0]!.s)).toBe(-(17 * 7)); // 2 earlier + 5 now
  });
  it("direct over-debit is rejected by the database (P0402) and the CHECK keeps balance >= 0", async () => {
    expect(await failCode("wallet_debit", { p_tenant_id: TA, p_wallet_type: "whatsapp_credits", p_amount: 1, p_reason: "x", p_idempotency_key: "od-1" })).toBe("P0402");
    expect(await denied(db.exec(`update public.tenant_wallets set balance = -1 where tenant_id='${TA}'`))).toBe("23514");
  });
  it("a failed provider send refunds exactly once", async () => {
    await call(rpc, "wallet_credit", { p_tenant_id: TA, p_wallet_type: "whatsapp_credits", p_amount: 100, p_reason: "topup", p_idempotency_key: "topup-2" });
    const before = await balance();
    const boom: ChannelProvider = { channel: "whatsapp", async send() { throw new Error("meta down"); } };
    const out = await dispatcherWith(boom).send(req("f-1"));
    expect(out.status).toBe("failed");
    expect(await balance()).toBe(before);
    // settling again must not refund twice
    await call(rpc, "notification_settle", { p_tenant_id: TA, p_log_id: out.logId, p_ok: false, p_provider_message_id: null, p_error_code: "again" });
    expect(await balance()).toBe(before);
    const l = await q<{ status: string; refunded: boolean }>(`select status, refunded from public.message_logs where id=$1`, [out.logId]);
    expect(l[0]).toEqual({ status: "failed", refunded: true });
  });
  it("the schema refuses a negative margin (charge below Meta's cost)", async () => {
    expect(await failCode("notification_reserve", { p_tenant_id: TA, p_channel: "whatsapp", p_category: "utility", p_event_type: "a.b", p_template_name: "t", p_recipient_hash: "h", p_recipient_last4: "0", p_idempotency_key: "nm-1", p_cost_paise: 10, p_provider_cost_paise: 14 })).toBe("22023");
    expect(await denied(db.exec(`insert into public.message_logs (tenant_id, channel, category, recipient_hash, idempotency_key, cost_paise, provider_cost_paise) values ('${TA}','whatsapp','utility','h','nm-2',5,9)`))).toBe("23514");
  });
  it("rates are the approved card: utility 17p, marketing 127p, never below Meta's GST-inclusive cost", async () => {
    const { messageCost, DEFAULT_RATE_CARD } = await import("@/modules/integrations/whatsapp/rates");
    expect(messageCost("utility")).toEqual({ providerPaise: 14, chargePaise: 17 });
    expect(messageCost("marketing")).toEqual({ providerPaise: 102, chargePaise: 127 });
    expect(() => messageCost("utility", { ...DEFAULT_RATE_CARD, utility: { providerMilliPaise: 13570, chargePaise: 10 } })).toThrow();
  });
  it("service messages (post-allowance) bill 17p like utility", async () => {
    await call(rpc, "wallet_credit", { p_tenant_id: TA, p_wallet_type: "whatsapp_credits", p_amount: 100, p_reason: "topup", p_idempotency_key: "topup-svc" });
    const before = await balance();
    expect((await dispatcherWith(sentProvider()).send(req("svc-1", { category: "service" }))).status).toBe("sent");
    expect(before - (await balance())).toBe(17);
    const { messageCost } = await import("@/modules/integrations/whatsapp/rates");
    expect(messageCost("service")).toEqual({ providerPaise: 14, chargePaise: 17 });
  });
  it("marketing needs recorded promotional consent; with it the 127p charge applies", async () => {
    await call(rpc, "wallet_credit", { p_tenant_id: TA, p_wallet_type: "whatsapp_credits", p_amount: 500, p_reason: "topup", p_idempotency_key: "topup-3" });
    const p = sentProvider(), d = dispatcherWith(p);
    const m = (k: string) => req(k, { category: "marketing", templateName: "promo_v1", studentId: S(1) });
    expect((await d.send(m("m-1"))).status).toBe("blocked_no_consent");
    expect(p.sent).toBe(0);
    const nv = await call<string>(rpc, "dpdp_publish_notice", { p_tenant_id: TA, p_purpose: "promotional_comms", p_summary: "Promos", p_text_sha256: "a".repeat(64) });
    await call(rpc, "dpdp_record_consent", { p_tenant_id: TA, p_student_id: S(1), p_purpose: "promotional_comms", p_notice_version_id: nv, p_guardian_name: "Rohit Sharma", p_guardian_relation: "father", p_method: "otp_phone", p_verification_ref: "otp-1", p_actor: null });
    const before = await balance();
    expect((await d.send(m("m-2"))).status).toBe("sent");
    expect(before - (await balance())).toBe(127);
    expect(await call(rpc, "dpdp_revoke_consent", { p_tenant_id: TA, p_student_id: S(1), p_purpose: "promotional_comms", p_reason: "parent request", p_actor: null })).toBe(true);
    expect((await d.send(m("m-3"))).status).toBe("blocked_no_consent");
  });
  it("notify() fans out from Event Notification Preferences and never names a vendor", async () => {
    await db.exec(`insert into public.notification_preferences (tenant_id, event_type, audience, channel, enabled, template_key) values ('${TA}', 'fee.overdue', 'parent', 'whatsapp', true, 'fee_overdue_v1')`);
    const p = sentProvider(), d = dispatcherWith(p);
    const n = { tenantId: TA, eventType: "fee.overdue", audience: "parent" as const, recipientPhone: "98765 43210", variables: ["a"], idempotencyKey: "n-1" };
    expect((await d.notify(n)).map((o) => o.status)).toEqual(["sent"]);
    expect((await d.notify(n)).map((o) => o.status)).toEqual(["duplicate"]);
    expect(await d.notify({ ...n, eventType: "no.such.event", idempotencyKey: "n-2" })).toEqual([]); // not opted in => nothing sent
    expect(p.sent).toBe(1);
  });
  it("recipient numbers are stored only as a keyed hash plus last 4 digits", async () => {
    const r = await q<{ recipient_hash: string; recipient_last4: string }>(`select recipient_hash, recipient_last4 from public.message_logs where idempotency_key='w-1'`);
    expect(r[0]!.recipient_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r[0]!.recipient_last4).toBe("3210");
    expect(JSON.stringify(await q(`select * from public.message_logs`))).not.toContain("9876543210");
  });
});

describe("fee recovery: FIFO, partial payments, discounts, late fees", () => {
  let structure: string;
  const inv: string[] = [];
  const pay = (student: string, amount: number, key: string, extra: Record<string, unknown> = {}) =>
    call<{ payment_id: string; replayed: boolean; allocated_paise: number; unallocated_paise: number }[]>(rpc, "fee_apply_payment", {
      p_tenant_id: TA, p_student_id: student, p_amount_paise: amount, p_method: "cash", p_provider: null, p_provider_txn_id: null, p_idempotency_key: key, ...extra }).then((r) => r[0]!);
  const invoice = async (id: string) => (await q<{ paid_paise: string; balance_paise: string; status: string; late_fee_paise: string; sibling_discount_paise: string }>(`select paid_paise, balance_paise, status, late_fee_paise, sibling_discount_paise from public.student_invoices where id=$1`, [id]))[0]!;

  beforeAll(async () => {
    const ins = await q<{ id: string }>(`insert into public.fee_structures (tenant_id, name, academic_year, components, total_paise, late_fee_rule, sibling_discount_rule)
      values ('${TA}', 'Tuition', '2026-27', '[{"code":"tuition","amount_paise":500000}]', 500000, '{"type":"flat","amount_paise":20000,"grace_days":3}', '{"second_child_bps":1000,"third_plus_bps":2000}') returning id`);
    structure = ins[0]!.id;
    for (const [i, due] of ["2026-04-10", "2026-07-10", "2026-10-10"].entries()) inv.push(await call<string>(rpc, "fee_issue_invoice", { p_tenant_id: TA, p_student_id: S(3), p_structure_id: structure, p_period_label: `Q${i + 1}`, p_due_date: due }));
  });

  it("issuing the same period twice returns the same invoice", async () => {
    expect(await call<string>(rpc, "fee_issue_invoice", { p_tenant_id: TA, p_student_id: S(3), p_structure_id: structure, p_period_label: "Q1", p_due_date: "2026-04-10" })).toBe(inv[0]);
  });
  it("a partial payment leaves the oldest invoice partial; the next payment finishes it and spills into the next (FIFO)", async () => {
    const p1 = await pay(S(3), 300000, "fifo-1");
    expect(p1).toMatchObject({ replayed: false, allocated_paise: 300000, unallocated_paise: 0 });
    expect(await invoice(inv[0]!)).toMatchObject({ status: "partial", balance_paise: 200000 });
    await pay(S(3), 400000, "fifo-2");
    expect(await invoice(inv[0]!)).toMatchObject({ status: "paid", balance_paise: 0 });
    expect(await invoice(inv[1]!)).toMatchObject({ status: "partial", paid_paise: 200000 });
    expect(await invoice(inv[2]!)).toMatchObject({ status: "open", paid_paise: 0 });
    const alloc = await q<{ n: number }>(`select count(*)::int n from public.fee_payment_allocations where tenant_id='${TA}'`);
    expect(alloc[0]!.n).toBe(3);
  });
  it("replays (same key, or same gateway txn under a new key) never double-credit", async () => {
    const before = await q(`select sum(paid_paise)::text s from public.student_invoices where student_id='${S(3)}'`);
    expect((await pay(S(3), 400000, "fifo-2")).replayed).toBe(true);
    await pay(S(3), 1000, "g-1", { p_provider: "gw", p_provider_txn_id: "txn-1" });
    expect((await pay(S(3), 1000, "g-2", { p_provider: "gw", p_provider_txn_id: "txn-1" })).replayed).toBe(true);
    const after = await q(`select sum(paid_paise)::text s from public.student_invoices where student_id='${S(3)}'`);
    expect(Number((after[0] as { s: string }).s) - Number((before[0] as { s: string }).s)).toBe(1000);
  });
  it("money beyond what is owed is held as advance credit and applied to the next invoice", async () => {
    await pay(S(3), 900000, "adv-1"); // 799000 still owed -> 101000 left over
    const held = await q<{ u: string }>(`select sum(unallocated_paise)::text u from public.fee_payments where student_id='${S(3)}'`);
    expect(Number(held[0]!.u)).toBe(101000);
    const next = await call<string>(rpc, "fee_issue_invoice", { p_tenant_id: TA, p_student_id: S(3), p_structure_id: structure, p_period_label: "Q4", p_due_date: "2027-01-10" });
    expect(await invoice(next)).toMatchObject({ paid_paise: 101000, status: "partial" });
    const held2 = await q<{ u: string }>(`select coalesce(sum(unallocated_paise),0)::text u from public.fee_payments where student_id='${S(3)}'`);
    expect(Number(held2[0]!.u)).toBe(0);
  });
  it("sibling discount: 1st child full fee, 2nd child 10% off", async () => {
    const a = await call<string>(rpc, "fee_issue_invoice", { p_tenant_id: TA, p_student_id: S(1), p_structure_id: structure, p_period_label: "Q1", p_due_date: "2026-04-10" });
    const b = await call<string>(rpc, "fee_issue_invoice", { p_tenant_id: TA, p_student_id: S(2), p_structure_id: structure, p_period_label: "Q1", p_due_date: "2026-04-10" });
    expect((await invoice(a)).sibling_discount_paise).toBe(0);
    expect(await invoice(b)).toMatchObject({ sibling_discount_paise: 50000, balance_paise: 450000 });
  });
  it("late fee: flat rule applies after grace, only grows, and is part of the FIFO balance", async () => {
    expect(await call(rpc, "fee_assess_late_fees", { p_tenant_id: TA, p_as_of: "2026-04-12" })).toBe(0); // within grace
    expect(Number(await call(rpc, "fee_assess_late_fees", { p_tenant_id: TA, p_as_of: "2026-04-20" }))).toBeGreaterThan(0);
    const b = (await q<{ id: string }>(`select id from public.student_invoices where student_id='${S(2)}'`))[0]!.id;
    expect(await invoice(b)).toMatchObject({ late_fee_paise: 20000, balance_paise: 470000 });
    expect(await call(rpc, "fee_assess_late_fees", { p_tenant_id: TA, p_as_of: "2026-05-30" })).toBe(0); // flat: not re-charged
    const r = await pay(S(2), 470000, "late-1");
    expect(r.allocated_paise).toBe(470000);
    expect(await invoice(b)).toMatchObject({ status: "paid", balance_paise: 0 });
  });
  it("overpaying an invoice is impossible at the schema level", async () => {
    expect(await denied(db.exec(`update public.student_invoices set paid_paise = gross_paise + 1 where id='${inv[2]}'`))).toBe("23514");
  });
  it("fee.overdue fires on T-3, T+1, T+7, T+15 exactly once each; 'baki agle hafte' suppresses reminders", async () => {
    await db.exec(`insert into public.student_invoices (tenant_id, student_id, fee_structure_id, invoice_no, period_label, due_date, gross_paise)
      select '${TA}', '${S(1)}', '${structure}', 'SCHED-1', 'Sched', date '2027-03-10', 100000`);
    const run = async (d: string) => Number(await call(rpc, "fee_emit_overdue_events", { p_tenant_id: TA, p_as_of: d }));
    const stages = async () => (await q<{ s: string }>(`select payload->>'stage' s from public.domain_events where tenant_id='${TA}' and event_type='fee.overdue' and payload->>'invoice_no'='SCHED-1' order by created_at, s`)).map((r) => r.s).sort();
    await run("2027-03-06"); expect(await stages()).toEqual([]);          // T-4: too early
    await run("2027-03-07"); await run("2027-03-07");                       // T-3 (repeat = no-op)
    await run("2027-03-11"); await run("2027-03-17"); await run("2027-03-25");
    expect(await stages()).toEqual(["T+1", "T+15", "T+7", "T-3"].sort());
    const id = (await q<{ id: string }>(`select id from public.student_invoices where invoice_no='SCHED-1'`))[0]!.id;
    await db.exec(`delete from public.domain_events where tenant_id='${TA}' and payload->>'invoice_no'='SCHED-1'`);
    await db.exec(`update public.student_invoices set promise_date = date '2027-03-19' where id='${id}'`);
    expect(await run("2027-03-12")).toBe(0);
    expect(await failCode("fee_set_promise", { p_tenant_id: TA, p_invoice_id: id, p_promise_date: "2020-01-01", p_note: null })).toBe("22023");
  });
  it("fee_run_daily only touches schools that have the plugin", async () => {
    const r = await call<{ tenants: number }>(rpc, "fee_run_daily", { p_as_of: "2026-11-28" });
    expect(r.tenants).toBe(1);
  });
});

describe("UPI QR / Smart Collect / AutoPay settlement (idempotent, verified upstream)", () => {
  let ref = "", fee = "";
  beforeAll(async () => {
    fee = (await q<{ id: string }>(`select id from public.fee_structures limit 1`))[0]!.id;
    await db.exec(`insert into public.student_invoices (tenant_id, student_id, fee_structure_id, invoice_no, period_label, due_date, gross_paise)
      values ('${TA}', '${S(2)}', '${fee}', 'COLL-1', 'Coll', date '2027-06-01', 100000)`);
  });
  it("payer-borne convenience fee raises what the payer owes, but only the principal is credited", async () => {
    const r = (await call<{ request_id: string; reference: string; payable_paise: number }[]>(rpc, "fee_create_collect_request", { p_tenant_id: TA, p_student_id: S(2), p_amount_paise: 100000, p_bearer: "payer", p_convenience_fee_paise: 1500, p_ttl_minutes: 30 }))[0]!;
    ref = r.reference;
    expect(r.payable_paise).toBe(101500);
    const school = (await call<{ payable_paise: number }[]>(rpc, "fee_create_collect_request", { p_tenant_id: TA, p_student_id: S(2), p_amount_paise: 100000, p_bearer: "school", p_convenience_fee_paise: 1500 }))[0]!;
    expect(school.payable_paise).toBe(100000);
  });
  it("a wrong amount is flagged and NOT applied", async () => {
    const ev = { kind: "payment" as const, provider: "gw", eventId: "evt-bad", reference: ref, txnId: "tx-bad", amountPaise: 100000 };
    expect(await settlePaymentEvent(rpc, ev)).toBe("amount_mismatch");
    expect((await q<{ paid_paise: string }>(`select paid_paise from public.student_invoices where invoice_no='COLL-1'`))[0]!.paid_paise).toBe(0);
    expect((await q<{ status: string }>(`select status from public.webhook_events where external_id='evt-bad'`))[0]!.status).toBe("failed");
  });
  it("the right amount credits the principal once; replays of the same event or txn change nothing", async () => {
    const ev = { kind: "payment" as const, provider: "gw", eventId: "evt-1", reference: ref, txnId: "tx-1", amountPaise: 101500 };
    expect(await settlePaymentEvent(rpc, ev)).toBe("applied");
    expect(await settlePaymentEvent(rpc, ev)).toBe("replayed");
    expect(await settlePaymentEvent(rpc, { ...ev, eventId: "evt-2" })).toBe("replayed"); // gateway re-sent under a new event id
    const i = (await q<{ paid_paise: string; status: string }>(`select paid_paise, status from public.student_invoices where invoice_no='COLL-1'`))[0]!;
    expect(i).toEqual({ paid_paise: 100000, status: "paid" });
    const c = await q<{ convenience_fee_paise: string; convenience_fee_bearer: string }>(`select convenience_fee_paise, convenience_fee_bearer from public.fee_payments where provider_txn_id='tx-1'`);
    expect(c[0]).toEqual({ convenience_fee_paise: 1500, convenience_fee_bearer: "payer" });
  });
  it("an unknown reference is acknowledged without side effects", async () => {
    expect(await settlePaymentEvent(rpc, { kind: "payment", provider: "gw", eventId: "evt-x", reference: "NOPE", txnId: "t", amountPaise: 5 })).toBe("unknown_reference");
  });
  it("AutoPay: only an active mandate can be debited, within its cap", async () => {
    await call(rpc, "fee_register_mandate", { p_tenant_id: TA, p_student_id: S(2), p_provider: "gw", p_provider_mandate_id: "mdt-1", p_max_amount_paise: 50000, p_frequency: "monthly" });
    const debit = (id: string, amt: number) => settlePaymentEvent(rpc, { kind: "mandate_debit", provider: "gw", eventId: id, mandateId: "mdt-1", txnId: `t-${id}`, amountPaise: amt });
    expect(await debit("ap-0", 1000)).toBe("mandate_inactive");
    expect(await settlePaymentEvent(rpc, { kind: "mandate_status", provider: "gw", eventId: "ms-1", mandateId: "mdt-1", status: "active" })).toBe("applied");
    expect(await debit("ap-1", 60000)).toBe("amount_mismatch");
    expect(await debit("ap-2", 20000)).toBe("applied");
    expect(await debit("ap-2", 20000)).toBe("replayed");
  });
  it("a school can never settle against another school's reference (tenant comes from our row)", async () => {
    const r = await q<{ tenant_id: string }>(`select tenant_id from public.fee_collect_requests where reference=$1`, [ref]);
    expect(r[0]!.tenant_id).toBe(TA);
  });
});

describe("Principal Pulse", () => {
  it("snapshot -> exactly five lines; stored once per day", async () => {
    await db.exec(`insert into public.attendance_daily (tenant_id, student_id, day, status) select '${TA}', '${S(1)}', current_date - g, 'absent' from generate_series(1,3) g`);
    const snap = await call<PulseSnapshot>(rpc, "principal_pulse_snapshot", { p_tenant_id: TA, p_as_of: "2026-11-28" });
    expect(snap.attendance.anomalies).toBe(1);
    const lines = composeDigest(snap);
    expect(lines).toHaveLength(5);
    expect(lines[2]).toMatch(/1 student absent 3\+/);
    expect(lines.every((l) => l.length > 10 && l.length < 220)).toBe(true);
    expect(await call(rpc, "pulse_store_digest", { p_tenant_id: TA, p_day: "2026-11-28", p_lines: lines })).toBe(true);
    expect(await call(rpc, "pulse_store_digest", { p_tenant_id: TA, p_day: "2026-11-28", p_lines: lines })).toBe(false);
  });
  it("a digest must have exactly five lines", async () => {
    expect(await failCode("pulse_store_digest", { p_tenant_id: TA, p_day: "2026-11-29", p_lines: ["a", "b"] })).toBe("23514");
  });
  it("only schools with the plugin are scheduled", async () => {
    expect(await call(rpc, "pulse_active_tenants")).toEqual([TA]);
  });
  it("views are security_invoker: a principal sees only their own school's aggregates", async () => {
    const a = await as(db, { role: "authenticated", userId: UA }, async () => (await db.query(`select * from public.pulse_fee_aging`)).rows);
    expect(a.length).toBeGreaterThan(0);
    const b = await as(db, { role: "authenticated", userId: UB }, async () => (await db.query(`select * from public.pulse_fee_aging`)).rows);
    expect(b).toHaveLength(0);
  });
  it("composeDigest handles an empty school and a breach", () => {
    const empty: PulseSnapshot = { as_of: "x", fees: { collected_paise: 0, target_paise: null, aging: {} }, attendance: { anomalies: 0 }, documents: { expired: 0, expiring: 0, next: null, open_breaches: 0 }, admissions: { funnel: {}, new_today: 0 } };
    expect(composeDigest(empty)[3]).toMatch(/all documents current/);
    expect(composeDigest({ ...empty, documents: { ...empty.documents, open_breaches: 1 } })[3]).toMatch(/OPEN BREACH/);
  });
});

describe("DPDP vault", () => {
  it("consent must cite the CURRENT notice version, is versioned, and is append-only", async () => {
    const v1 = await call<string>(rpc, "dpdp_publish_notice", { p_tenant_id: TA, p_purpose: "website_media", p_summary: "v1", p_text_sha256: "b".repeat(64) });
    const v2 = await call<string>(rpc, "dpdp_publish_notice", { p_tenant_id: TA, p_purpose: "website_media", p_summary: "v2", p_text_sha256: "c".repeat(64) });
    const grant = (v: string) => call(rpc, "dpdp_record_consent", { p_tenant_id: TA, p_student_id: S(2), p_purpose: "website_media", p_notice_version_id: v, p_guardian_name: "Rohit", p_guardian_relation: "father", p_method: "digilocker_token", p_verification_ref: "dl-1", p_actor: null });
    expect(await failCode("dpdp_record_consent", { p_tenant_id: TA, p_student_id: S(2), p_purpose: "website_media", p_notice_version_id: v1, p_guardian_name: "R", p_guardian_relation: "f", p_method: "otp_phone", p_verification_ref: null, p_actor: null })).toBe("22023");
    await grant(v2);
    expect(await call(rpc, "dpdp_has_consent", { p_tenant_id: TA, p_student_id: S(2), p_purpose: "website_media" })).toBe(true);
    // purposes are separate toggles
    expect(await call(rpc, "dpdp_has_consent", { p_tenant_id: TA, p_student_id: S(2), p_purpose: "promotional_comms" })).toBe(false);
    expect(await denied(db.exec(`update public.consent_events set reason = 'x'`))).toBe("42501");
    expect(await denied(db.exec(`delete from public.consent_events`))).toBe("42501");
  });
  it("one-click revocation: idempotent, emits dpdp consent.revoked, and is audited", async () => {
    expect(await call(rpc, "dpdp_revoke_consent", { p_tenant_id: TA, p_student_id: S(2), p_purpose: "website_media", p_reason: "parent asked", p_actor: null })).toBe(true);
    expect(await call(rpc, "dpdp_revoke_consent", { p_tenant_id: TA, p_student_id: S(2), p_purpose: "website_media", p_reason: "again", p_actor: null })).toBe(false);
    expect(await call(rpc, "dpdp_has_consent", { p_tenant_id: TA, p_student_id: S(2), p_purpose: "website_media" })).toBe(false);
    const e = await q(`select 1 from public.domain_events where tenant_id='${TA}' and event_type='consent.revoked' and payload->>'purpose'='website_media'`);
    expect(e.length).toBe(1);
    const a = await q(`select 1 from public.dpdp_audit_logs where tenant_id='${TA}' and action='dpdp.consent.revoked'`);
    expect(a.length).toBeGreaterThan(0);
  });
  it("a grant without verification details is refused by the ledger constraint", async () => {
    const nv = (await q<{ id: string }>(`select id from public.consent_notice_versions where purpose='website_media' order by version desc limit 1`))[0]!.id;
    expect(await denied(db.exec(`insert into public.consent_events (tenant_id, student_id, purpose, action, notice_version_id) values ('${TA}','${S(2)}','website_media','grant','${nv}')`))).toBe("23514");
  });
  it("age-18 alert for a Class 12 student, once", async () => {
    const today = new Date().toISOString().slice(0, 10); // the student's dob is seeded relative to today, so the window must be too
    expect(Number(await call(rpc, "dpdp_emit_age18_alerts", { p_tenant_id: TA, p_as_of: today, p_window_days: 60 }))).toBe(1);
    expect(Number(await call(rpc, "dpdp_emit_age18_alerts", { p_tenant_id: TA, p_as_of: today, p_window_days: 60 }))).toBe(0);
  });
  it("alumni erasure: scheduled after retention, blocked until the 48h notice, blocked by legal hold, then anonymises", async () => {
    await call(rpc, "dpdp_mark_alumni", { p_tenant_id: TA, p_student_id: S(2), p_left_on: "2024-03-31", p_retention_years: 1, p_actor: null });
    expect(Number(await call(rpc, "dpdp_schedule_erasures", { p_tenant_id: TA, p_as_of: "2026-11-28" }))).toBe(1);
    const id = (await q<{ id: string }>(`select id from public.erasure_requests where student_id='${S(2)}'`))[0]!.id;
    expect(await failCode("dpdp_complete_erasure", { p_tenant_id: TA, p_erasure_id: id, p_actor: null })).toBe("P0425");
    await call(rpc, "dpdp_mark_erasure_notified", { p_tenant_id: TA, p_erasure_id: id });
    expect(await failCode("dpdp_complete_erasure", { p_tenant_id: TA, p_erasure_id: id, p_actor: null })).toBe("P0425"); // notice just sent
    await db.exec(`update public.erasure_requests set notice_sent_at = now() - interval '49 hours', legal_hold = true where id='${id}'`);
    expect(await failCode("dpdp_complete_erasure", { p_tenant_id: TA, p_erasure_id: id, p_actor: null })).toBe("P0423");
    await db.exec(`update public.erasure_requests set legal_hold = false where id='${id}'`);
    expect(await call(rpc, "dpdp_complete_erasure", { p_tenant_id: TA, p_erasure_id: id, p_actor: null })).toBe(true);
    const s = (await q<{ full_name: string; guardian_phone: string | null; erased_at: string | null }>(`select full_name, guardian_phone, erased_at from public.students where id='${S(2)}'`))[0]!;
    expect(s.full_name).toBe("Erased student"); expect(s.guardian_phone).toBeNull(); expect(s.erased_at).not.toBeNull();
    expect((await q(`select 1 from public.student_invoices where student_id='${S(2)}'`)).length).toBeGreaterThan(0); // financial records kept
    expect(await call(rpc, "dpdp_complete_erasure", { p_tenant_id: TA, p_erasure_id: id, p_actor: null })).toBe(false);
  });
  it("APAAR: a refusal must be archived under the school's own prefix; generated IDs are 12 digits", async () => {
    expect(await failCode("dpdp_record_apaar", { p_tenant_id: TA, p_student_id: S(1), p_flag: "REFUSED", p_apaar_id: null, p_refusal_ref: null, p_actor: null })).toBe("23514");
    expect(await failCode("dpdp_record_apaar", { p_tenant_id: TA, p_student_id: S(1), p_flag: "REFUSED", p_apaar_id: null, p_refusal_ref: `tenants/${TB}/refusal.pdf`, p_actor: null })).toBe("23514");
    await call(rpc, "dpdp_record_apaar", { p_tenant_id: TA, p_student_id: S(1), p_flag: "REFUSED", p_apaar_id: null, p_refusal_ref: `tenants/${TA}/apaar/refusal-a001.pdf`, p_actor: null });
    await call(rpc, "dpdp_record_apaar", { p_tenant_id: TA, p_student_id: S(3), p_flag: "NOGEN", p_apaar_id: null, p_refusal_ref: null, p_actor: null });
    expect(await failCode("dpdp_record_apaar", { p_tenant_id: TA, p_student_id: S(3), p_flag: "GENERATED", p_apaar_id: "123", p_refusal_ref: null, p_actor: null })).toBe("23514");
    expect(await failCode("dpdp_record_apaar", { p_tenant_id: TA, p_student_id: S(3), p_flag: "NOGEN", p_apaar_id: "123456789012", p_refusal_ref: null, p_actor: null })).toBe("23514");
  });
  it("breach log: Board deadline is exactly 72 hours after detection and on-time notification is reported", async () => {
    const id = await call<string>(rpc, "dpdp_open_breach", { p_tenant_id: TA, p_summary: "Laptop lost", p_categories: ["student_contact"], p_affected: 40, p_detected_at: new Date().toISOString(), p_actor: null });
    const r = (await q<{ h: number }>(`select extract(epoch from (board_deadline_at - detected_at))/3600 h from public.breach_incidents where id=$1`, [id]))[0]!;
    expect(Number(r.h)).toBe(72);
    expect(await call(rpc, "dpdp_breach_notify_board", { p_tenant_id: TA, p_breach_id: id, p_actor: null })).toBe(true);
    const late = await call<string>(rpc, "dpdp_open_breach", { p_tenant_id: TA, p_summary: "Old", p_categories: [], p_affected: 1, p_detected_at: new Date(Date.now() - 80 * 3600_000).toISOString(), p_actor: null });
    expect(await call(rpc, "dpdp_breach_notify_board", { p_tenant_id: TA, p_breach_id: late, p_actor: null })).toBe(false);
  });
  it("every state change wrote a DPDP audit row", async () => {
    const acts = (await q<{ action: string }>(`select distinct action from public.dpdp_audit_logs where tenant_id='${TA}'`)).map((r) => r.action);
    for (const a of ["dpdp.consent.granted", "dpdp.alumni.marked", "dpdp.erasure.completed", "dpdp.apaar.recorded", "dpdp.breach.opened", "fee.payment.received", "fee.invoice.issued"]) expect(acts).toContain(a);
  });
});

describe("Admission CRM Pro", () => {
  const lead = async (key: string, phone = "+919822200001") => {
    const ev = await call<string>(rpc, "emit_domain_event", { p_tenant_id: TA, p_event_type: "admission.lead.created", p_payload: { parent_name: "Meera", phone, child_name: "Ishaan", class_applying: "LKG", source: "website" }, p_idempotency_key: key });
    return ev;
  };
  it("captures a lead from the website enquiry event exactly once", async () => {
    const ev = await lead("lead-1");
    const a = rows<{ lead_id: string; created: boolean }>(await call(rpc, "crm_capture_lead", { p_event_id: ev }))[0]!;
    const b = rows<{ lead_id: string; created: boolean }>(await call(rpc, "crm_capture_lead", { p_event_id: ev }))[0]!;
    expect(a.created).toBe(true); expect(b.created).toBe(false); expect(b.lead_id).toBe(a.lead_id);
  });
  it("pipeline is forward-only; lost can be reopened; enrolled is terminal and emits an event", async () => {
    const id = (await q<{ id: string }>(`select id from public.admission_leads limit 1`))[0]!.id;
    const move = (to: string) => call<string>(rpc, "crm_move_stage", { p_tenant_id: TA, p_lead_id: id, p_to: to, p_actor: null });
    expect(await move("campus_visit")).toBe("campus_visit"); // skipping forward is allowed
    expect(await failCode("crm_move_stage", { p_tenant_id: TA, p_lead_id: id, p_to: "new_enquiry", p_actor: null })).toBe("22023");
    await move("lost");
    expect(await failCode("crm_move_stage", { p_tenant_id: TA, p_lead_id: id, p_to: "documents", p_actor: null })).toBe("22023");
    await move("new_enquiry"); await move("documents"); await move("enrolled");
    expect(await failCode("crm_move_stage", { p_tenant_id: TA, p_lead_id: id, p_to: "lost", p_actor: null })).toBe("22023");
    expect((await q(`select 1 from public.domain_events where event_type='admission.lead.enrolled'`)).length).toBe(1);
    expect(await denied(db.exec(`update public.admission_stage_history set to_stage = 'lost'`))).toBe("42501");
  });
  it("a parent replying on WhatsApp qualifies the lead", async () => {
    const ev = await lead("lead-2", "+919822200002");
    const { lead_id } = rows<{ lead_id: string }>(await call(rpc, "crm_capture_lead", { p_event_id: ev }))[0]!;
    expect(await call(rpc, "crm_whatsapp_qualify", { p_tenant_id: TA, p_phone: "+919822200002" })).toBe(lead_id);
    expect((await q<{ stage: string }>(`select stage from public.admission_leads where id=$1`, [lead_id]))[0]!.stage).toBe("whatsapp_qualified");
    expect(await call(rpc, "crm_whatsapp_qualify", { p_tenant_id: TA, p_phone: "+919822200002" })).toBeNull();
  });
  it("a school without the CRM plugin cannot capture leads", async () => {
    const ev = await call<string>(rpc, "emit_domain_event", { p_tenant_id: TB, p_event_type: "admission.lead.created", p_payload: { parent_name: "X", phone: "+919822200003", child_name: "Y", class_applying: "1" }, p_idempotency_key: "b-lead" });
    expect(await failCode("crm_capture_lead", { p_event_id: ev })).toBe("P0403");
  });
  it("the outbox consumer processes lead events through core/events (and retries/dead-letters on failure)", async () => {
    await lead("lead-3", "+919822200004");
    const handlers = buildHandlers({ db: rpc, notify: async () => [], captureLead: async (t, e) => { await call(rpc, "crm_capture_lead", { p_event_id: e }); void t; } });
    const r = await processEvents(rpc, handlers, 50);
    expect(r.processed).toBeGreaterThanOrEqual(1);
    expect((await q(`select 1 from public.domain_events where tenant_id='${TA}' and event_type='admission.lead.created' and status='pending'`)).length).toBe(0);
    await lead("lead-4", "+919822200005");
    const failing = { "admission.lead.created": async () => { throw new Error("boom"); } };
    for (let i = 0; i < 5; i++) await processEvents(rpc, failing, 10);
    expect((await q<{ status: string }>(`select status from public.domain_events where idempotency_key='lead-4'`))[0]!.status).toBe("dead_letter");
  });
});

describe("WhatsApp: encrypted per-school credentials and webhooks", () => {
  const vault = createTokenVault({ 1: randomBytes(32) });
  const PLAIN = "EAAGm0PX4ZCpsBAKcf-super-secret-token";
  it("the token is stored only as AES-GCM ciphertext (never plaintext, never in a readable column)", async () => {
    await saveWhatsAppAccount({ db: rpc, vault }, { tenantId: TA, wabaId: "999888777", phoneNumberId: "555000222", displayPhone: "+91 98765 43210", accessToken: PLAIN });
    const r = (await q<{ access_token_ciphertext: string }>(`select access_token_ciphertext from public.whatsapp_accounts where tenant_id='${TA}'`))[0]!;
    expect(r.access_token_ciphertext).toMatch(/^v1:1:/);
    expect(r.access_token_ciphertext).not.toContain(PLAIN);
    expect(JSON.stringify(await q(`select * from public.dpdp_audit_logs`))).not.toContain(PLAIN);
    expect(vault.decrypt(TA, r.access_token_ciphertext)).toBe(PLAIN);
  });
  it("a ciphertext moved to another school cannot be decrypted (tenant-bound AAD)", async () => {
    const { ciphertext } = vault.encrypt(TA, PLAIN);
    expect(() => vault.decrypt(TB, ciphertext)).toThrow();
    expect(() => vault.decrypt(TA, ciphertext.slice(0, -2) + "xx")).toThrow();
  });
  it("two encryptions of the same token differ (random IV) and key rotation still decrypts old tokens", () => {
    expect(vault.encrypt(TA, PLAIN).ciphertext).not.toBe(vault.encrypt(TA, PLAIN).ciphertext);
    const k1 = randomBytes(32), k2 = randomBytes(32);
    const old = createTokenVault({ 1: k1 }).encrypt(TA, PLAIN);
    const rotated = createTokenVault({ 1: k1, 2: k2 });
    expect(rotated.decrypt(TA, old.ciphertext)).toBe(PLAIN);
    expect(rotated.encrypt(TA, PLAIN).keyVersion).toBe(2);
  });
  it("the database refuses a plaintext token", async () => {
    expect(await denied(db.exec(`insert into public.whatsapp_accounts (tenant_id, waba_id, phone_number_id, access_token_ciphertext) values ('${TB}', '11111', '22222', 'EAAplaintext')`))).toBe("23514");
  });
  it("saving credentials requires the whatsapp_hub entitlement", async () => {
    expect(await failCode("whatsapp_save_account", { p_tenant_id: TB, p_waba_id: "11111", p_phone_number_id: "22222", p_display_phone: null, p_ciphertext: "v1:1:a:b:c", p_key_version: 1 })).toBe("P0403");
  });
  it("saving new credentials resets verification (a swapped number must be re-verified before it can send)", async () => {
    await call(rpc, "whatsapp_set_status", { p_tenant_id: TA, p_status: "verified" });
    expect(rows(await call(rpc, "whatsapp_account_for_send", { p_tenant_id: TA }))).toHaveLength(1);
    await saveWhatsAppAccount({ db: rpc, vault }, { tenantId: TA, wabaId: "999888777", phoneNumberId: "555000222", accessToken: "new-token" });
    expect(rows(await call(rpc, "whatsapp_account_for_send", { p_tenant_id: TA }))).toHaveLength(0);
    await call(rpc, "whatsapp_set_status", { p_tenant_id: TA, p_status: "verified" });
  });
  it("webhook events: unknown numbers ignored, receipts only move forward, replays are no-ops", async () => {
    await db.exec(`insert into public.message_logs (tenant_id, channel, category, recipient_hash, status, provider_message_id, idempotency_key) values ('${TA}','whatsapp','utility','h','sent','wamid.RCPT','rcpt-1')`);
    const body = (id: string, status: string) => ({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "555000222" }, statuses: [{ id, status }] } }] }] });
    expect(await handleWhatsAppWebhook(rpc, { entry: [{ changes: [{ value: { metadata: { phone_number_id: "000" }, statuses: [{ id: "x", status: "read" }] } }] }] })).toEqual({ processed: 0, duplicates: 0, ignored: 1 });
    await handleWhatsAppWebhook(rpc, body("wamid.RCPT", "read"));
    await handleWhatsAppWebhook(rpc, body("wamid.RCPT", "delivered")); // late "delivered" must not downgrade "read"
    expect((await q<{ status: string }>(`select status from public.message_logs where provider_message_id='wamid.RCPT'`))[0]!.status).toBe("read");
    const again = await handleWhatsAppWebhook(rpc, body("wamid.RCPT", "read"));
    expect(again).toEqual({ processed: 0, duplicates: 1, ignored: 0 });
    expect(await handleWhatsAppWebhook(rpc, { nonsense: true })).toEqual({ processed: 0, duplicates: 0, ignored: 0 });
  });
  it("an inbound WhatsApp reply qualifies an admission lead", async () => {
    const ev = await call<string>(rpc, "emit_domain_event", { p_tenant_id: TA, p_event_type: "admission.lead.created", p_payload: { parent_name: "Pooja", phone: "+919822200009", child_name: "Riya", class_applying: "1" }, p_idempotency_key: "lead-wa" });
    const { lead_id } = rows<{ lead_id: string }>(await call(rpc, "crm_capture_lead", { p_event_id: ev }))[0]!;
    await handleWhatsAppWebhook(rpc, { entry: [{ changes: [{ value: { metadata: { phone_number_id: "555000222" }, messages: [{ id: "wamid.IN1", from: "919822200009" }] } }] }] });
    expect((await q<{ stage: string }>(`select stage from public.admission_leads where id=$1`, [lead_id]))[0]!.stage).toBe("whatsapp_qualified");
  });
});
