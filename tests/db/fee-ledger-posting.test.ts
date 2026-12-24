import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, type Rpc } from "@/lib/db/rpc";
import { createAcademicsService } from "@/lib/modules/academics/service";
import { createSisService } from "@/lib/modules/sis/service";
import { createFinanceService } from "@/lib/modules/finance/service";
import { processEvents, type EventHandler } from "@/core/events/processor";
import { businessDay, cutoverFromEnv, ledgerHandlers, type LedgerReaders } from "@/lib/modules/finance/fee-ledger-events";
import { createPaymentCapturedAccountingHandler } from "@/lib/modules/finance/payment-captured-event";

const TA = "00000000-0000-4000-8000-0000000000a1", TB = "00000000-0000-4000-8000-0000000000b1";
const U = { principal: "10000000-0000-4000-8000-0000000000a1", accountant: "10000000-0000-4000-8000-0000000000f1", principalB: "10000000-0000-4000-8000-0000000000b1" };
let db: PGlite, rpc: Rpc, student: string, studentB: string;
type Row = Record<string, string>;
const q = async <T = Row>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;

const readers: LedgerReaders = {
  payment: async (t, id) => (await q<never>("select id, student_id, amount_paise::int8, method::text, received_at, reversed_at, status::text from public.fee_payments where tenant_id=$1 and id=$2", [t, id]))[0] ?? null,
  refund: async (t, id) => (await q<never>("select id, student_id, amount_paise, status, processed_at from public.payment_refunds where tenant_id=$1 and id=$2", [t, id]))[0] ?? null,
  entry: async (t, key) => {
    const e = (await q("select id from public.journal_entries where tenant_id=$1 and idempotency_key=$2", [t, key]))[0];
    return e ? { id: e.id!, lines: await q<never>("select account_id, debit_paise, credit_paise, dimension_json from public.journal_entry_lines where tenant_id=$1 and journal_entry_id=$2 order by line_no", [t, e.id]) } : null;
  },
};
const notices: string[] = [];
const notify: EventHandler = async (e) => { notices.push(e.event_type); };
// What a school gets only after its accountant has approved a cutover date; `cutover` is null until a test says otherwise.
let cutover: string | null = "2000-01-01";
const handlers = () => ({
  ...ledgerHandlers(rpc, readers, { "fee.payment.received": notify, "fee.payment.reversed": notify }, () => cutover),
  "payment.captured": createPaymentCapturedAccountingHandler(rpc, async (t, id) => (await q<never>("select id, student_id, amount_paise, status, fee_payment_id, captured_at from public.payment_gateway_orders where tenant_id=$1 and id=$2", [t, id]))[0] ?? null),
});
const drain = () => processEvents(rpc, handlers(), 100);
const redeliver = (type: string) => db.query("update public.domain_events set status='pending', attempts=0 where event_type=$1", [type]);

const pay = async (method: string, paise: number, key: string, tenant = TA, who = student) =>
  (await call<{ payment_id: string }>(rpc, "fee_record_payment_v2", { p_tenant_id: tenant, p_student_id: who, p_amount_paise: paise, p_method: method, p_idempotency_key: key, p_actor_user_id: U.accountant })).payment_id;
/** Every journal line for a source record, as account code with debit and credit. */
const linesFor = (sourceId: string) => q(
  `select j.idempotency_key k, a.account_code code, l.debit_paise::text d, l.credit_paise::text c from public.journal_entries j
     join public.journal_entry_lines l on l.tenant_id=j.tenant_id and l.journal_entry_id=j.id join public.chart_of_accounts a on a.tenant_id=l.tenant_id and a.id=l.account_id
   where j.tenant_id=$1 and j.source_id=$2 order by j.entry_no, l.line_no`, [TA, sourceId]);
const count = async (sql: string) => Number((await q(`select count(*) n from ${sql}`))[0]!.n);

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${U.principal}', 'principal', 'active'), ('${TA}', '${U.accountant}', 'accountant', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active');
    insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values ('${TA}', 'fee_recovery', true);
  `);
  const sis = createSisService(rpc), academics = createAcademicsService(rpc);
  const seed = async (tenantId: string, userId: string) => {
    const actor = { tenantId, userId };
    const session = (await academics.create(actor, "session", { name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })).id as string;
    await academics.activateSession(actor, session);
    const cls = (await academics.create(actor, "class", { name: "Class 1", code: "C1" })).id as string;
    const section = (await academics.create(actor, "section", { class_id: cls, name: "A" })).id as string;
    return (await sis.createStudent(actor, { student: { admission_no: "A1", full_name: "Student A1" }, guardian: { full_name: "Parent", phone: "9810000001" }, enrollment: { academic_session_id: session, section_id: section } })).student.id as string;
  };
  student = await seed(TA, U.principal);
  studentB = await seed(TB, U.principalB);
  const fin = createFinanceService(rpc);
  const principal = { tenantId: TA, userId: U.principal, role: "principal" as never };
  await fin.accounts.seedDefault(principal);
  // Payments are stamped now(), so the year must cover the day the test runs.
  const y = Number(businessDay(new Date()).slice(0, 4));
  await fin.years.create(principal, { name: "Current", starts_on: `${y}-01-01`, ends_on: `${y}-12-31`, legal_entity_type: "trust" });
}, 240_000);

describe("M11 to M12 posting", () => {
  it("dates an entry by the Indian calendar day", () => {
    expect(businessDay("2026-03-31T19:00:00Z")).toBe("2026-04-01");
  });

  it("posts office receipts to cash or bank, once, however often the event is delivered", async () => {
    const cash = await pay("cash", 100_000, "off-cash"), cheque = await pay("cheque", 200_000, "off-chq");
    expect(await pay("cash", 100_000, "off-cash")).toBe(cash);
    expect(await drain()).toMatchObject({ failed: 0 });
    expect(await linesFor(cash)).toEqual([{ k: `fee.payment_captured:${cash}`, code: "1130", d: "100000", c: "0" }, { k: `fee.payment_captured:${cash}`, code: "1300", d: "0", c: "100000" }]);
    expect((await linesFor(cheque)).map((l) => l.code)).toEqual(["1110", "1300"]);
    await redeliver("fee.payment.received");
    expect(await drain()).toMatchObject({ failed: 0 });
    expect(await linesFor(cash)).toHaveLength(2);
  });

  it("an online capture raises two events and still makes one entry, in gateway clearing", async () => {
    const order = await call<{ id: string }>(rpc, "payment_create_order", { p_tenant_id: TA, p_actor: U.accountant, p_data: { student_id: student, amount_paise: 300_000, provider: "razorpay", provider_order_id: "order_1", idempotency_key: "web-1" } });
    const captured = await call<{ payment_id: string }>(rpc, "record_gateway_capture", { p_provider: "razorpay", p_provider_order_id: "order_1", p_provider_payment_id: "pay_1", p_amount_paise: 300_000, p_event_id: "evt_1", p_payload: {} });
    expect(order.id).toBeTruthy();
    expect(await drain()).toMatchObject({ failed: 0 });
    expect(await linesFor(captured.payment_id)).toEqual([
      { k: `fee.payment_captured:${captured.payment_id}`, code: "1120", d: "300000", c: "0" }, { k: `fee.payment_captured:${captured.payment_id}`, code: "1300", d: "0", c: "300000" },
    ]);
  });

  it("a closed period fails the event without losing it, and the retry posts once", async () => {
    await db.query("update public.accounting_periods set status='locked' where tenant_id=$1", [TA]);
    const late = await pay("bank_transfer", 50_000, "off-late");
    expect(await drain()).toMatchObject({ failed: 1 });
    expect(await linesFor(late)).toHaveLength(0);
    expect((await q("select status from public.domain_events where payload->>'payment_id'=$1 and event_type='fee.payment.received'", [late]))[0]!.status).toBe("pending");
    await db.query("update public.accounting_periods set status='open' where tenant_id=$1", [TA]);
    expect(await drain()).toMatchObject({ failed: 0 });
    expect(await linesFor(late)).toHaveLength(2);
  });

  it("a reversal mirrors the posted entry once, and waits if the receipt is not posted yet", async () => {
    const bounced = await pay("cheque", 70_000, "off-bounce");
    await call(rpc, "fee_reverse_payment", { p_tenant_id: TA, p_payment_id: bounced, p_actor_user_id: U.principal, p_reason: "cheque bounced" });
    // Deliver only the reversal first.
    await db.query("update public.domain_events set status='processed' where event_type='fee.payment.received' and payload->>'payment_id'=$1", [bounced]);
    expect(await drain()).toMatchObject({ failed: 1 });
    await db.query("update public.domain_events set status='pending', attempts=0 where payload->>'payment_id'=$1", [bounced]);
    await drain(); await drain();
    await redeliver("fee.payment.reversed"); await drain();
    const lines = await linesFor(bounced);
    expect(lines.map((l) => [l.code, l.d, l.c])).toEqual([["1110", "70000", "0"], ["1300", "0", "70000"], ["1110", "0", "70000"], ["1300", "70000", "0"]]);
  });

  it("a paid-out refund posts once", async () => {
    const orderId = (await q("select id from public.payment_gateway_orders where provider_order_id='order_1'"))[0]!.id!;
    const refund = await call<{ id: string }>(rpc, "payment_refund_request", { p_tenant_id: TA, p_actor: U.accountant, p_order_id: orderId, p_amount_paise: 40_000, p_reason: "overcharged" });
    await call(rpc, "payment_refund_decide", { p_tenant_id: TA, p_actor: U.principal, p_actor_role: "principal", p_refund_id: refund.id, p_decision: "approve", p_reason: null });
    expect(await count("public.domain_events where event_type='payment.refund_processed'")).toBe(0);
    const processed = { p_provider: "razorpay", p_provider_payment_id: "pay_1", p_provider_refund_id: "rfnd_1", p_amount_paise: 40_000, p_event_id: "evt_2" };
    await call(rpc, "payment_refund_processed", processed);
    await call(rpc, "payment_refund_processed", processed);
    expect(await count("public.domain_events where event_type='payment.refund_processed'")).toBe(1);
    expect(await drain()).toMatchObject({ failed: 0 });
    await redeliver("payment.refund_processed"); await drain();
    expect((await linesFor(refund.id)).map((l) => [l.code, l.d, l.c])).toEqual([["5900", "40000", "0"], ["1120", "0", "40000"]]);
  });

  it("posting marks nothing reconciled, every entry balances and is audited once, and notices still go out", async () => {
    for (const t of ["bank_statement_imports", "bank_statement_lines"]) {
        expect(await count(`public.${t}`), t).toBe(0);
    }
    expect(await q("select journal_entry_id from public.journal_entry_lines group by 1 having sum(debit_paise) <> sum(credit_paise)")).toEqual([]);
    expect(await count("public.dpdp_audit_logs where action='finance.journal_posted'")).toBe(await count("public.journal_entries"));
    expect(notices).toContain("fee.payment.received");
    expect(notices).toContain("fee.payment.reversed");
  });

  it("a school without a chart of accounts is skipped, not failed, and gets no entries", async () => {
    const other = await pay("cash", 10_000, "b-cash", TB, studentB);
    expect(await drain()).toMatchObject({ failed: 0 });
    expect(await q("select id from public.journal_entries where tenant_id=$1 or source_id=$2", [TB, other])).toEqual([]);
  });

  it("posts nothing until a cutover date is set, and nothing dated before it, while online captures and notices carry on", async () => {
    const tomorrow = businessDay(new Date(Date.now() + 86_400_000));
    for (const [from, key, paise] of [[null, "off-1", 11_100], [tomorrow, "before-1", 22_200]] as const) {
      cutover = from;
      const before = notices.length;
      const id = await pay("cash", paise, key);
      expect(await drain()).toMatchObject({ failed: 0 });
      expect(await linesFor(id)).toHaveLength(0);
      expect(notices.length).toBeGreaterThan(before);
      // reversing a receipt that was never posted is not an error either
      await call(rpc, "fee_reverse_payment", { p_tenant_id: TA, p_payment_id: id, p_reason: "synthetic reversal", p_actor_user_id: U.accountant });
      expect(await drain()).toMatchObject({ failed: 0 });
      expect(await linesFor(id)).toHaveLength(0);
    }
    cutover = "2000-01-01";
  });

  it("is off for every school unless the setting names it with a valid date", () => {
    expect(cutoverFromEnv(undefined)(TA)).toBeNull();
    expect(cutoverFromEnv(`${TA}`)(TA)).toBeNull();
    expect(cutoverFromEnv(`*:2027-04-01`)(TA)).toBeNull();
    expect(cutoverFromEnv(`${TB}:2027-04-01, ${TA.toUpperCase()}:2027-05-01`)(TA)).toBe("2027-05-01");
    expect(cutoverFromEnv(`${TB}:2027-04-01`)(TA)).toBeNull();
  });
});
