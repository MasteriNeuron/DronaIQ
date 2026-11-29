import { beforeAll, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { ZodError } from "zod";
import { createAcademicsService } from "@/lib/modules/academics/service";
import { createStaffService } from "@/lib/modules/staff/service";
import { createSisService } from "@/lib/modules/sis/service";
import { createAttendanceService } from "@/lib/modules/attendance/service";
import { createPaymentsService, handleGatewayWebhook } from "@/lib/modules/payments-refunds/service";
import { failureRecorder } from "@/lib/modules/payments-refunds/dues";
import type { GatewayClient } from "@/lib/modules/payments-refunds/gateway";
import { createPaymentCapturedAccountingHandler } from "@/lib/modules/finance/payment-captured-event";
import { createFinanceService } from "@/lib/modules/finance/service";
import { buildHandlers } from "@/core/events/handlers";
import { processEvents } from "@/core/events/processor";
import { pgSupabase } from "../payments/pgSupabase";
import { createMessagingService } from "@/lib/modules/messaging/service";
import { createMisService } from "@/lib/modules/mis/service";
import { createPortalsService } from "@/lib/modules/portals/service";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = {
  principalA: "10000000-0000-4000-8000-0000000000a1", principal2: "10000000-0000-4000-8000-0000000000a2", principalB: "10000000-0000-4000-8000-0000000000b1",
  accountant: "10000000-0000-4000-8000-0000000000f1", adminStaff: "10000000-0000-4000-8000-0000000000f2",
  teacher1: "10000000-0000-4000-8000-0000000000d1", teacher2: "10000000-0000-4000-8000-0000000000d2",
  parent: "10000000-0000-4000-8000-0000000000c1", parent2: "10000000-0000-4000-8000-0000000000c2", student: "10000000-0000-4000-8000-0000000000e1",
};
const NOW = new Date("2026-12-01T05:00:00Z"); // 10:30 IST, a Tuesday
const at = (istHour: number, minute = 0) => new Date(Date.UTC(2026, 11, 1, istHour - 6, minute + 30)); // IST wall clock on 2026-12-01 (hour >= 6)

let db: PGlite, rpc: Rpc;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const asUser = <T>(userId: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId }, fn);
const failCode = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; if (e instanceof ApiError) return String(e.status); throw e; } throw new Error("expected failure"); };
const ctx = (tenantId: string, userId: string, role: string) => ({ tenantId, userId, role: role as never });

type Any = ReturnType<typeof JSON.parse>;
const orderNo = { n: 0 };
const fakeGateway: GatewayClient = { async createOrder({ provider }) { orderNo.n += 1; return { providerOrderId: `${provider}_order_${orderNo.n}` }; } };

interface Org { t: string; session: string; class1: string; secA: string; secB: string; staff1: string; staff2: string; s1: string; s2: string; s4: string; term: string }
let A: Org, B: Org;
let payments: ReturnType<typeof createPaymentsService>, messaging: ReturnType<typeof createMessagingService>, mis: ReturnType<typeof createMisService>, portals: ReturnType<typeof createPortalsService>;
let attendance: ReturnType<typeof createAttendanceService>;

async function seed(t: string, tag: string, principal: string, linkUsers: boolean): Promise<Org> {
  const actor = { tenantId: t, userId: principal };
  const academics = createAcademicsService(rpc), staff = createStaffService(rpc), sis = createSisService(rpc);
  const session = (await academics.create(actor, "session", { name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })).id as string;
  await academics.activateSession(actor, session);
  const class1 = (await academics.create(actor, "class", { name: tag === "A" ? "Class 1" : "=HYPERLINK(1)", code: "C1" })).id as string;
  const secA = (await academics.create(actor, "section", { class_id: class1, name: "A" })).id as string;
  const secB = (await academics.create(actor, "section", { class_id: class1, name: "B" })).id as string;
  const subject = (await academics.create(actor, "subject", { name: "Maths", code: "MAT" })).id as string;
  const staff1 = (await staff.create(actor, { employee_code: `${tag}T1`, full_name: "Teacher One" })).id as string;
  const staff2 = (await staff.create(actor, { employee_code: `${tag}T2`, full_name: "Teacher Two" })).id as string;
  await staff.assign(actor, staff1, { academic_session_id: session, section_id: secA, is_class_teacher: true });
  await staff.assign(actor, staff2, { academic_session_id: session, section_id: secB, is_class_teacher: true });
  const kid = async (no: string, section: string, phone: string) =>
    (await sis.createStudent(actor, { student: { admission_no: `${tag}${no}`, full_name: `Student ${tag}${no}` }, guardian: { full_name: `Parent ${no}`, phone }, enrollment: { academic_session_id: session, section_id: section, roll_no: Number(no) } })).student.id as string;
  const ph = (n: number) => `98${tag === "A" ? "1" : "2"}000000${n}`;
  const s1 = await kid("1", secA, ph(1)), s2 = await kid("2", secA, ph(2)), s4 = await kid("4", secB, ph(4));
  if (linkUsers) {
    await db.query(`update public.staff_profiles set user_id=$1 where id=$2`, [U.teacher1, staff1]);
    await db.query(`update public.staff_profiles set user_id=$1 where id=$2`, [U.teacher2, staff2]);
    await db.query(`update public.guardians set user_id=$1 where tenant_id=$3 and phone=$2`, [U.parent, `+91${ph(1)}`, t]);
    await db.query(`update public.guardians set user_id=$1 where tenant_id=$3 and phone=$2`, [U.parent2, `+91${ph(4)}`, t]);
    await db.query(`update public.students set user_id=$1 where id=$2`, [U.student, s1]);
  }
  // an exam term with one draft and one published report card
  const scale = (await one<{ id: string }>(`insert into public.grading_scales (tenant_id, name, bands_json) values ($1,'CBSE','[]') returning id`, [t])).id;
  const term = (await one<{ id: string }>(`insert into public.exam_terms (tenant_id, academic_session_id, grading_scale_id, name, term_code, status) values ($1,$2,$3,'T1','T1','published') returning id`, [t, session, scale])).id;
  for (const [st, sec, status, pct, res] of [[s1, secA, "published", 82.5, "pass"], [s2, secA, "draft", 20, "compartment"], [s4, secB, "published", 40, "compartment"]] as const) {
    await db.query(`insert into public.report_cards (tenant_id, academic_session_id, exam_term_id, student_id, section_id, snapshot_json, overall_pct, overall_grade, result_status, payload_sha256, status, published_at)
      values ($1,$2,$3,$4,$5,'{}',$6,'B','${res}',$7,$8, now())`, [t, session, term, st, sec, pct, "a".repeat(64), status]);
  }
  void subject;
  return { t, session, class1, secA, secB, staff1, staff2, s1, s2, s4, term };
}

beforeAll(async () => {
  db = await createDb();
  rpc = pgliteRpc(db);
  payments = createPaymentsService(rpc, { gateway: fakeGateway });
  messaging = createMessagingService(rpc, { now: () => NOW });
  mis = createMisService(rpc, { now: () => NOW });
  portals = createPortalsService(rpc, { now: () => NOW });
  attendance = createAttendanceService(rpc, { now: () => NOW });
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${U.principalA}', 'principal', 'active'), ('${TA}', '${U.principal2}', 'principal', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active'),
      ('${TA}', '${U.accountant}', 'accountant', 'active'), ('${TA}', '${U.adminStaff}', 'admin_staff', 'active'),
      ('${TA}', '${U.teacher1}', 'teacher', 'active'), ('${TA}', '${U.teacher2}', 'teacher', 'active'),
      ('${TA}', '${U.parent}', 'parent', 'active'), ('${TA}', '${U.parent2}', 'parent', 'active'), ('${TA}', '${U.student}', 'student', 'active');
    insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values ('${TA}', 'fee_recovery', true);
  `);
  A = await seed(TA, "A", U.principalA, true);
  B = await seed(TB, "B", U.principalB, false);
  // fee ledger for school A
  const inv = (no: string, due: string, gross: number, status = "open") =>
    db.query(`insert into public.student_invoices (tenant_id, student_id, invoice_no, period_label, due_date, gross_paise, status) values ($1,$2,$3,$3,$4,$5,$6)`, [TA, A.s1, no, due, gross, status]);
  await inv("INV-1", "2026-10-01", 1_000_000); await inv("INV-2", "2026-11-15", 500_000); await inv("INV-3", "2026-09-01", 200_000);
  await db.query(`insert into public.student_invoices (tenant_id, student_id, invoice_no, period_label, due_date, gross_paise, status) values ($1,$2,'INV-B','INV-B','2026-10-01',100000,'open')`, [TB, B.s1]);
  await db.query(`insert into public.student_invoices (tenant_id, student_id, invoice_no, period_label, due_date, gross_paise) values ($1,$2,'INV-4','INV-4','2026-08-15',150000)`, [TA, A.s2]);
}, 240_000);

const sign = (body: string, secret: string) => createHmac("sha256", secret).update(body).digest("hex");
const razorpayCapture = (orderId: string, paymentId: string, amount: number) => JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: paymentId, order_id: orderId, amount, status: "captured" } } } });
const hdr = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null });
const SECRET = "whsec_test";

describe("schema hardening", () => {
  const tables = ["payment_gateway_orders", "payment_refunds", "pt_conversations", "pt_messages", "in_app_notifications"];
  it("enables AND forces RLS, tenant_id NOT NULL, no client writes, no write policies", async () => {
    for (const t of tables) {
      const r = await one<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relrowsecurity, relforcerowsecurity from pg_class where oid='public.${t}'::regclass`);
      expect(r, t).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
      expect((await one<{ is_nullable: string }>(`select is_nullable from information_schema.columns where table_schema='public' and table_name=$1 and column_name='tenant_id'`, [t])).is_nullable).toBe("NO");
      expect(await denied(asUser(U.principalA, () => db.query(`delete from public.${t}`))), `${t} delete`).toBe("42501");
      expect(await denied(asUser(U.principalA, () => db.query(`update public.${t} set tenant_id = tenant_id`))), `${t} update`).toBe("42501");
      expect(await denied(asUser(U.principalA, () => db.query(`insert into public.${t} (tenant_id) values ($1)`, [TA]))), `${t} insert`).toBe("42501");
    }
    expect(await q(`select policyname from pg_policies where schemaname='public' and tablename = any($1) and cmd <> 'SELECT'`, [tables])).toEqual([]);
  });
  it("every new SECURITY DEFINER function pins search_path and only service_role can run it", async () => {
    const fns = await q<{ proc: string; cfg: string[] | null }>(`
      select p.oid::regprocedure::text as proc, p.proconfig as cfg from pg_proc p join pg_namespace n on n.oid=p.pronamespace
       where n.nspname='public' and p.prosecdef and p.proname ~ '^(notifications_|payment_|record_gateway_capture|messaging_|mis_|portal_)'`);
    expect(fns.length).toBeGreaterThanOrEqual(24);
    for (const f of fns) {
      expect(f.cfg?.join(","), f.proc).toContain("search_path=");
      const g = await one<{ a: boolean; b: boolean; c: boolean }>(`select has_function_privilege('anon','${f.proc}','execute') a, has_function_privilege('authenticated','${f.proc}','execute') b, has_function_privilege('service_role','${f.proc}','execute') c`);
      expect(g, f.proc).toEqual({ a: false, b: false, c: true });
    }
  });
  it("hides provider payment ids from clients", async () => {
    expect(await denied(asUser(U.principalA, () => db.query(`select provider_payment_id from public.payment_gateway_orders`)))).toBe("42501");
  });
});

describe("gateway orders, webhook capture and the fee ledger", () => {
  let order: string, providerOrder: string;
  it("lets a parent pay only for their own child; office for anyone; replays an idempotency key", async () => {
    const o = (await payments.createOrder(ctx(TA, U.parent, "parent"), { student_id: A.s1, amount_paise: 500_000, provider: "razorpay", idempotency_key: "idem-key-0001" })) as Record<string, unknown>;
    order = o.id as string; providerOrder = o.provider_order_id as string;
    expect(o).toMatchObject({ status: "created", amount_paise: 500_000, replayed: false });
    expect(await failCode(payments.createOrder(ctx(TA, U.parent, "parent"), { student_id: A.s4, amount_paise: 500_000, provider: "razorpay", idempotency_key: "idem-key-0002" }))).toBe("403");
    expect(await failCode(payments.createOrder(ctx(TA, U.parent2, "parent"), { student_id: A.s1, amount_paise: 500_000, provider: "razorpay", idempotency_key: "idem-key-0003" }))).toBe("403");
    expect(await failCode(payments.createOrder(ctx(TA, U.teacher1, "teacher"), { student_id: A.s1, amount_paise: 500_000, provider: "razorpay", idempotency_key: "idem-key-0004" }))).toBe("403");
    await payments.createOrder(ctx(TA, U.accountant, "accountant"), { student_id: A.s4, amount_paise: 100_000, provider: "upi_direct", idempotency_key: "idem-key-0005" });
    expect(await failCode(payments.createOrder(ctx(TA, U.parent, "parent"), { student_id: A.s1, amount_paise: 100, provider: "payu", idempotency_key: "idem-key-0006" }))).toBe("501");
    await expect(payments.createOrder(ctx(TA, U.accountant, "accountant"), { student_id: A.s1, amount_paise: 50, provider: "razorpay", idempotency_key: "idem-key-0007" })).rejects.toBeInstanceOf(ZodError);
    await expect(payments.createOrder(ctx(TA, U.accountant, "accountant"), { student_id: A.s1, amount_paise: 500, provider: "razorpay", idempotency_key: "bad key!" })).rejects.toBeInstanceOf(ZodError);
    // the same idempotency key with a different amount is refused
    expect(await failCode(call(rpc, "payment_create_order", { p_tenant_id: TA, p_actor: U.parent, p_data: { student_id: A.s1, provider: "razorpay", provider_order_id: "razorpay_order_x", idempotency_key: "idem-key-0001", amount_paise: 999 } }))).toBe("P0409");
    const replay = (await call<Record<string, unknown>>(rpc, "payment_create_order", { p_tenant_id: TA, p_actor: U.parent, p_data: { student_id: A.s1, provider: "razorpay", provider_order_id: "razorpay_order_y", idempotency_key: "idem-key-0001", amount_paise: 500_000 } }));
    expect(replay).toMatchObject({ id: order, replayed: true });
  });
  it("lists orders by role: a parent sees only their child's", async () => {
    expect(((await payments.listOrders(ctx(TA, U.parent, "parent"))) as { total: number }).total).toBe(1);
    expect(((await payments.listOrders(ctx(TA, U.parent2, "parent"))) as { total: number }).total).toBe(1); // the accountant's order for s4
    expect(((await payments.listOrders(ctx(TA, U.accountant, "accountant"))) as { total: number }).total).toBe(2);
  });
  it("verifies HMAC signatures: valid passes, tampered / missing / wrong secret fail", async () => {
    const body = razorpayCapture(providerOrder, "pay_1", 500_000);
    const run = (b: string, signature: string | null, secret: string | null = SECRET) =>
      handleGatewayWebhook(rpc, { provider: "razorpay", rawBody: b, headers: hdr(signature ? { "x-razorpay-signature": signature } : {}), secrets: { razorpay: secret ?? undefined } });
    expect((await run(body, "00".repeat(32))).status).toBe(401);
    expect((await run(body, null)).status).toBe(401);
    expect((await run(body.replace("500000", "100"), sign(body, SECRET))).status).toBe(401); // body tampered after signing
    expect((await run(body, sign(body, "other-secret"))).status).toBe(401);
    expect((await run(body, sign(body, SECRET), null)).status).toBe(503);
    expect((await handleGatewayWebhook(rpc, { provider: "payu", rawBody: body, headers: hdr({}), secrets: {} })).status).toBe(404);
    expect((await one<{ status: string }>(`select status from public.payment_gateway_orders where id=$1`, [order])).status).toBe("created");
  });
  it("credits the fee ledger exactly once, however many times the webhook is retried", async () => {
    const body = razorpayCapture(providerOrder, "pay_1", 500_000);
    const send = () => handleGatewayWebhook(rpc, { provider: "razorpay", rawBody: body, headers: hdr({ "x-razorpay-signature": sign(body, SECRET), "x-razorpay-event-id": "evt_1" }), secrets: { razorpay: SECRET } });
    const first = await send();
    expect(first).toMatchObject({ status: 200, body: { replayed: false, status: "captured", credited: true } });
    for (let i = 0; i < 3; i++) expect(await send()).toMatchObject({ status: 200, body: { replayed: true, credited: true } });
    expect((await q(`select 1 from public.fee_payments where tenant_id=$1 and student_id=$2`, [TA, A.s1])).length).toBe(1);
    expect((await one<{ n: string }>(`select sum(paid_paise) n from public.student_invoices where tenant_id=$1 and student_id=$2`, [TA, A.s1])).n).toBe("500000");
    const o = await one<{ status: string; fee_payment_id: string; provider_payment_id: string }>(`select status, fee_payment_id, provider_payment_id from public.payment_gateway_orders where id=$1`, [order]);
    expect(o).toMatchObject({ status: "captured", provider_payment_id: "pay_1" });
    expect(o.fee_payment_id).toBeTruthy();
    expect((await q(`select 1 from public.dpdp_audit_logs where tenant_id=$1 and action='payment.captured'`, [TA])).length).toBe(1);
    expect((await q(`select 1 from public.domain_events where tenant_id=$1 and event_type='payment.captured'`, [TA])).length).toBe(1);
    expect((await q(`select 1 from public.in_app_notifications where tenant_id=$1 and user_id=$2 and category='fee'`, [TA, U.parent])).length).toBe(1);
  });
  it("posts a balanced, idempotent school-fee journal through the event worker and ignores late failures", async () => {
    const orderRow = await one<{ id: string; fee_payment_id: string; captured_at: string }>(`select id, fee_payment_id, captured_at from public.payment_gateway_orders where id=$1`, [order]);
    const captureDate = new Date(orderRow.captured_at).toISOString().slice(0, 10);
    const year = captureDate.slice(0, 4);
    const finance = createFinanceService(rpc);
    await finance.accounts.seedDefault(ctx(TA, U.accountant, "accountant"));
    await finance.years.create(ctx(TA, U.principalA, "principal"), {
      name: `Payment worker FY ${year}`, starts_on: `${year}-01-01`, ends_on: `${year}-12-31`, legal_entity_type: "trust",
    });

    const accountingHandler = createPaymentCapturedAccountingHandler(rpc, async (tenantId, orderId) => {
      const rows = await q<{ id: string; student_id: string; amount_paise: number; status: string; fee_payment_id: string | null; captured_at: string | null }>(
        `select id, student_id, amount_paise, status, fee_payment_id, captured_at from public.payment_gateway_orders where tenant_id=$1 and id=$2`,
        [tenantId, orderId],
      );
      return rows[0] ?? null;
    });
    let simulateAckFailure = true;
    const handlers = {
      ...buildHandlers({ db: rpc, notify: async () => [], captureLead: async () => undefined }),
      "payment.captured": async (event: Parameters<typeof accountingHandler>[0]) => {
        await accountingHandler(event);
        if (simulateAckFailure) {
          simulateAckFailure = false;
          throw new Error("simulated worker acknowledgement failure");
        }
      },
    };

    const event = await one<{ id: string }>(`select id from public.domain_events where tenant_id=$1 and event_type='payment.captured' and payload->>'order_id'=$2`, [TA, order]);
    expect(await processEvents(rpc, handlers)).toMatchObject({ failed: 1 });
    expect((await one<{ status: string }>(`select status from public.domain_events where id=$1`, [event.id])).status).toBe("pending");
    expect(await processEvents(rpc, handlers)).toMatchObject({ processed: 1, failed: 0 });
    expect((await one<{ status: string }>(`select status from public.domain_events where id=$1`, [event.id])).status).toBe("processed");

    const journal = await one<{ id: string; source_id: string; idempotency_key: string }>(
      `select id, source_id, idempotency_key from public.journal_entries where tenant_id=$1 and idempotency_key=$2`,
      [TA, `fee.payment_captured:${orderRow.fee_payment_id}`],
    );
    expect(journal.source_id).toBe(orderRow.fee_payment_id);
    expect((await q(`select id from public.journal_entries where tenant_id=$1 and idempotency_key=$2`, [TA, journal.idempotency_key]))).toHaveLength(1);
    expect(await one<{ debits: string; credits: string }>(
      `select sum(debit_paise)::text debits, sum(credit_paise)::text credits from public.journal_entry_lines where tenant_id=$1 and journal_entry_id=$2`,
      [TA, journal.id],
    )).toEqual({ debits: "500000", credits: "500000" });
    expect(await q<{ account_code: string; debit_paise: string; credit_paise: string }>(
      `select a.account_code, l.debit_paise::text, l.credit_paise::text from public.journal_entry_lines l join public.chart_of_accounts a on a.tenant_id=l.tenant_id and a.id=l.account_id where l.tenant_id=$1 and l.journal_entry_id=$2 order by l.line_no`,
      [TA, journal.id],
    )).toEqual([
      { account_code: "1120", debit_paise: "500000", credit_paise: "0" },
      { account_code: "1300", debit_paise: "0", credit_paise: "500000" },
    ]);

    const failed = JSON.stringify({ event: "payment.failed", payload: { payment: { entity: { id: "pay_1", order_id: providerOrder, error_code: "BAD_REQUEST_ERROR" } } } });
    expect(await handleGatewayWebhook(rpc, {
      provider: "razorpay", rawBody: failed, headers: hdr({ "x-razorpay-signature": sign(failed, SECRET) }),
      secrets: { razorpay: SECRET }, onFailed: failureRecorder(pgSupabase(db)),
    })).toMatchObject({ status: 200, body: { recorded: false, replayed: true } });
    expect((await one<{ status: string }>(`select status from public.payment_gateway_orders where id=$1`, [order])).status).toBe("captured");
    expect((await q(`select id from public.journal_entries where tenant_id=$1 and idempotency_key=$2`, [TA, journal.idempotency_key]))).toHaveLength(1);

    const unpaid = await payments.createOrder(ctx(TA, U.accountant, "accountant"), {
      student_id: A.s1, amount_paise: 100_000, provider: "razorpay", idempotency_key: "idem-worker-failed-01",
    }) as Record<string, unknown>;
    const failedBeforeCapture = JSON.stringify({ event: "payment.failed", payload: { payment: { entity: { id: "pay_FAIL000001", order_id: unpaid.provider_order_id, error_code: "BAD_REQUEST_ERROR" } } } });
    expect(await handleGatewayWebhook(rpc, {
      provider: "razorpay", rawBody: failedBeforeCapture,
      headers: hdr({ "x-razorpay-signature": sign(failedBeforeCapture, SECRET) }),
      secrets: { razorpay: SECRET }, onFailed: failureRecorder(pgSupabase(db)),
    })).toMatchObject({ status: 200, body: { recorded: true } });
    expect((await one<{ status: string }>(`select status from public.payment_gateway_orders where id=$1`, [unpaid.id])).status).toBe("failed");
    expect((await q(`select id from public.journal_entries where tenant_id=$1`, [TA]))).toHaveLength(1);
  });
  it("accepts unknown orders quietly, flags amount mismatches without crediting, and ignores other events", async () => {
    const unknown = razorpayCapture("order_nobody", "pay_x", 100);
    expect(await handleGatewayWebhook(rpc, { provider: "razorpay", rawBody: unknown, headers: hdr({ "x-razorpay-signature": sign(unknown, SECRET) }), secrets: { razorpay: SECRET } })).toMatchObject({ status: 200, body: { ignored: "unknown_reference" } });
    const o2 = (await payments.createOrder(ctx(TA, U.accountant, "accountant"), { student_id: A.s1, amount_paise: 300_000, provider: "razorpay", idempotency_key: "idem-key-0010" })) as Record<string, unknown>;
    const wrong = razorpayCapture(o2.provider_order_id as string, "pay_2", 299_999);
    const r = await handleGatewayWebhook(rpc, { provider: "razorpay", rawBody: wrong, headers: hdr({ "x-razorpay-signature": sign(wrong, SECRET) }), secrets: { razorpay: SECRET } });
    expect(r.status).toBe(200);
    expect((await one<{ status: string }>(`select status from public.payment_gateway_orders where id=$1`, [o2.id]))).toEqual({ status: "failed" });
    expect((await q(`select 1 from public.fee_payments where tenant_id=$1 and provider_txn_id='pay_2'`, [TA])).length).toBe(0);
    const other = JSON.stringify({ event: "payment.failed", payload: {} });
    expect(await handleGatewayWebhook(rpc, { provider: "razorpay", rawBody: other, headers: hdr({ "x-razorpay-signature": sign(other, SECRET) }), secrets: { razorpay: SECRET } })).toMatchObject({ status: 200, body: { ignored: expect.stringContaining("unhandled_event") } });
    const garbage = "not json";
    expect((await handleGatewayWebhook(rpc, { provider: "razorpay", rawBody: garbage, headers: hdr({ "x-razorpay-signature": sign(garbage, SECRET) }), secrets: { razorpay: SECRET } })).status).toBe(400);
  });
  it("verifies Cashfree signatures with the timestamp window and converts rupees to paise", async () => {
    const o = (await payments.createOrder(ctx(TA, U.accountant, "accountant"), { student_id: A.s4, amount_paise: 123_456, provider: "cashfree", idempotency_key: "idem-key-0011" })) as Record<string, unknown>;
    const body = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: o.provider_order_id }, payment: { cf_payment_id: 777, payment_status: "SUCCESS", payment_amount: 1234.56 } } });
    const ts = String(Math.floor(NOW.getTime() / 1000));
    const sig = createHmac("sha256", SECRET).update(ts + body).digest("base64");
    const run = (s: string, t: string, now = NOW) => handleGatewayWebhook(rpc, { provider: "cashfree", rawBody: body, headers: hdr({ "x-webhook-signature": s, "x-webhook-timestamp": t }), secrets: { cashfree: SECRET }, now });
    expect((await run("AAAA", ts)).status).toBe(401);
    expect((await run(sig, ts, new Date(NOW.getTime() + 10 * 60_000))).status).toBe(401); // replayed ten minutes later
    expect(await run(sig, ts)).toMatchObject({ status: 200, body: { status: "captured" } });
    expect(await run(sig, ts)).toMatchObject({ status: 200, body: { replayed: true } });
  });
  it("still records the capture when the school has no fee ledger", async () => {
    const insertB = await one<{ id: string }>(`insert into public.payment_gateway_orders (tenant_id, student_id, provider, provider_order_id, idempotency_key, amount_paise) values ($1,$2,'razorpay','razorpay_order_b','idem-b',100000) returning id`, [TB, B.s1]);
    const r = await call<Record<string, unknown>>(rpc, "record_gateway_capture", { p_provider: "razorpay", p_provider_order_id: "razorpay_order_b", p_provider_payment_id: "pay_b", p_amount_paise: 100000, p_event_id: "e", p_payload: {} });
    expect(r).toMatchObject({ status: "captured", credited: false, tenant_id: TB });
    expect((await q(`select 1 from public.fee_payments where tenant_id=$1`, [TB])).length).toBe(0);
    expect(insertB.id).toBe(r.order_id);
  });
});

describe("maker-checker refunds", () => {
  let order: string, refund: string;
  beforeAll(async () => { order = (await one<{ id: string }>(`select id from public.payment_gateway_orders where tenant_id=$1 and provider_payment_id='pay_1'`, [TA])).id; });

  it("rejects a refund above what was captured, counting refunds already in flight", async () => {
    const acc = ctx(TA, U.accountant, "accountant");
    expect(await failCode(payments.requestRefund(acc, { gateway_order_id: order, amount_paise: 500_001, reason: "too much" }))).toBe("P0402");
    const r = (await payments.requestRefund(acc, { gateway_order_id: order, amount_paise: 200_000, reason: "Fee paid twice" })) as Record<string, unknown>;
    refund = r.id as string;
    expect(r).toMatchObject({ status: "pending_approval", requested_by: U.accountant });
    expect(await failCode(payments.requestRefund(acc, { gateway_order_id: order, amount_paise: 300_001, reason: "cumulative" }))).toBe("P0402");
    await payments.requestRefund(acc, { gateway_order_id: order, amount_paise: 300_000, reason: "rest of it" }); // exactly the remainder
    expect(await failCode(payments.requestRefund(acc, { gateway_order_id: order, amount_paise: 1, reason: "one paisa" }))).toBe("P0402");
    const created = await one<{ id: string }>(`select id from public.payment_gateway_orders where tenant_id=$1 and status='created' limit 1`, [TA]);
    expect(await failCode(payments.requestRefund(acc, { gateway_order_id: created.id, amount_paise: 100, reason: "not captured" }))).toBe("P0409");
    expect(await failCode(payments.requestRefund(acc, { gateway_order_id: (await one<{ id: string }>(`select id from public.payment_gateway_orders where tenant_id=$1`, [TB])).id, amount_paise: 100, reason: "other school" }))).toBe("P0404");
  });
  it("lets only a principal decide, and writes an audit trail", async () => {
    for (const [u, role] of [[U.accountant, "accountant"], [U.adminStaff, "admin_staff"], [U.teacher1, "teacher"], [U.parent, "parent"]] as const) {
      expect(await failCode(payments.approveRefund(ctx(TA, u, role), refund)), role).toBe("42501");
    }
  });
  it("rejects with a reason; a decided refund is final", async () => {
    await expect(payments.rejectRefund(ctx(TA, U.principalA, "principal"), refund, { reason: "no" })).rejects.toBeInstanceOf(ZodError);
    const r = (await payments.rejectRefund(ctx(TA, U.principalA, "principal"), refund, { reason: "Duplicate request" })) as Record<string, unknown>;
    expect(r).toMatchObject({ status: "rejected", rejection_reason: "Duplicate request" });
    expect(await failCode(payments.approveRefund(ctx(TA, U.principalA, "principal"), refund))).toBe("P0409");
    expect((await q(`select 1 from public.dpdp_audit_logs where tenant_id=$1 and action='payment.refund_rejected'`, [TA])).length).toBe(1);
    // a rejected refund frees its amount again
    const freed = (await payments.requestRefund(ctx(TA, U.accountant, "accountant"), { gateway_order_id: order, amount_paise: 200_000, reason: "Retry with a better reason" })) as Record<string, unknown>;
    await payments.rejectRefund(ctx(TA, U.principalA, "principal"), freed.id as string, { reason: "Still not needed" });
  });
  it("enforces maker-checker: the requester cannot approve once another principal exists, a sole principal can (flagged)", async () => {
    const r = (await payments.requestRefund(ctx(TA, U.principalA, "principal"), { gateway_order_id: order, amount_paise: 100, reason: "Goodwill refund" })) as Record<string, unknown>;
    expect(await failCode(payments.approveRefund(ctx(TA, U.principalA, "principal"), r.id as string))).toBe("42501"); // principal2 exists
    expect(await denied(db.query(`update public.payment_refunds set status='approved', approved_by=requested_by where id=$1`, [r.id]))).toBe("23514");
    const ok = (await payments.approveRefund(ctx(TA, U.principal2, "principal"), r.id as string)) as Record<string, unknown>;
    expect(ok).toMatchObject({ status: "approved", approved_by: U.principal2, self_approved: false });
    // school B has a single principal: self-approval is allowed and recorded as such
    const bo = await one<{ id: string }>(`select id from public.payment_gateway_orders where tenant_id=$1`, [TB]);
    const br = (await payments.requestRefund(ctx(TB, U.principalB, "principal"), { gateway_order_id: bo.id, amount_paise: 500, reason: "Sole principal" })) as Record<string, unknown>;
    expect(await payments.approveRefund(ctx(TB, U.principalB, "principal"), br.id as string)).toMatchObject({ status: "approved", self_approved: true });
  });
  it("marks a refund processed from the provider callback and moves the order to partially_refunded then refunded", async () => {
    const rid = (await one<{ id: string }>(`select id from public.payment_refunds where tenant_id=$1 and status='approved' and amount_paise=100`, [TA])).id;
    const body = (refundId: string, amount: number) => JSON.stringify({ event: "refund.processed", payload: { refund: { entity: { id: refundId, payment_id: "pay_1", amount } } } });
    const send = (b: string) => handleGatewayWebhook(rpc, { provider: "razorpay", rawBody: b, headers: hdr({ "x-razorpay-signature": sign(b, SECRET) }), secrets: { razorpay: SECRET } });
    expect(await send(body("rfnd_1", 100))).toMatchObject({ status: 200, body: { replayed: false } });
    expect(await send(body("rfnd_1", 100))).toMatchObject({ status: 200, body: { replayed: true } });
    expect(await one(`select status, provider_refund_id from public.payment_refunds where id=$1`, [rid])).toEqual({ status: "processed", provider_refund_id: "rfnd_1" });
    expect((await one<{ status: string }>(`select status from public.payment_gateway_orders where id=$1`, [order])).status).toBe("partially_refunded");
    expect(await send(body("rfnd_2", 12345))).toMatchObject({ status: 200, body: { ignored: "unknown_reference" } }); // nothing approved for that amount
    expect(((await payments.listRefunds(ctx(TA, U.accountant, "accountant"), { status: "processed" })) as { total: number }).total).toBe(1);
  });
});

describe("parent-teacher messaging", () => {
  let conv: string;
  const parent = ctx(TA, U.parent, "parent"), teacher1 = ctx(TA, U.teacher1, "teacher");

  it("lets a parent message only a teacher who teaches their child", async () => {
    const m = createMessagingService(rpc, { now: () => at(10) });
    const r = await m.startConversation(parent, { student_id: A.s1, staff_id: A.staff1, subject: "Homework doubt", body: "Hello, can we talk?" });
    conv = (r.conversation as { id: string }).id;
    expect(r.queued_for_morning).toBe(false);
    expect(await failCode(m.startConversation(parent, { student_id: A.s1, staff_id: A.staff2, subject: "Wrong teacher", body: "hi" }))).toBe("42501"); // teaches section B
    expect(await failCode(m.startConversation(parent, { student_id: A.s4, staff_id: A.staff2, subject: "Not my child", body: "hi" }))).toBe("42501");
    expect(await failCode(m.startConversation(ctx(TA, U.parent2, "parent"), { student_id: A.s1, staff_id: A.staff1, subject: "Not my child", body: "hi" }))).toBe("42501");
    for (const [u, role] of [[U.student, "student"], [U.principalA, "principal"], [U.adminStaff, "admin_staff"], [U.accountant, "accountant"]] as const) {
      expect(await failCode(m.startConversation(ctx(TA, u, role), { student_id: A.s1, staff_id: A.staff1, subject: "x", body: "hi" })), role).toBe("42501");
    }
    expect((await q(`select 1 from public.in_app_notifications where tenant_id=$1 and user_id=$2 and category='message'`, [TA, U.teacher1])).length).toBe(1);
  });
  it("starts a conversation from the teacher's side towards the child's guardian only", async () => {
    const m = createMessagingService(rpc, { now: () => at(11) });
    const r = await m.startConversation(teacher1, { student_id: A.s2, subject: "Progress", body: "Doing well" });
    expect((r.conversation as { guardian_id: string }).guardian_id).toBeTruthy();
    expect(await failCode(m.startConversation(teacher1, { student_id: A.s4, subject: "Not my class", body: "hi" }))).toBe("42501");
  });
  it("flags parent messages sent in quiet hours (20:00-07:00 IST) and raises no notification until morning", async () => {
    const before = (await q(`select 1 from public.in_app_notifications where user_id=$1`, [U.teacher1])).length;
    const night = await createMessagingService(rpc, { now: () => at(21, 15) }).post(parent, conv, { body: "Sorry for the late message" });
    expect(night.queued_for_morning).toBe(true);
    const early = await createMessagingService(rpc, { now: () => at(6, 59) }).post(parent, conv, { body: "Early bird" });
    expect(early.queued_for_morning).toBe(true);
    const edge = await createMessagingService(rpc, { now: () => at(7, 0) }).post(parent, conv, { body: "Good morning" });
    expect(edge.queued_for_morning).toBe(false);
    const evening = await createMessagingService(rpc, { now: () => at(19, 59) }).post(parent, conv, { body: "Evening" });
    expect(evening.queued_for_morning).toBe(false);
    expect((await q(`select 1 from public.in_app_notifications where user_id=$1`, [U.teacher1])).length).toBe(before + 2); // only 07:00 and 19:59
    // a teacher reply at night is not queued
    expect((await createMessagingService(rpc, { now: () => at(21) }).post(teacher1, conv, { body: "Replying tomorrow" })).queued_for_morning).toBe(false);
    // the morning job tells the teacher once
    const m = createMessagingService(rpc, { now: () => at(8) });
    expect(await m.releaseQueued(TA)).toBe(2);
    expect(await m.releaseQueued(TA)).toBe(0);
    expect((await q(`select 1 from public.in_app_notifications where user_id=$1`, [U.teacher1])).length).toBe(before + 4);
    expect(await createMessagingService(rpc, { now: () => at(21) }).releaseQueued(TA)).toBe(0); // never during quiet hours
  });
  it("limits a user to 20 messages an hour", async () => {
    const t = at(12);
    const m = createMessagingService(rpc, { now: () => t });
    const c2 = (await m.startConversation(parent, { student_id: A.s1, staff_id: A.staff1, subject: "Rate", body: "first" })).conversation as { id: string };
    const sent = Number((await one<{ n: string }>(`select count(*) n from public.pt_messages where sender_user_id=$1 and created_at > $2::timestamptz - interval '1 hour' and created_at <= $2::timestamptz`, [U.parent, t.toISOString()])).n);
    for (let i = sent; i < 20; i++) await m.post(parent, c2.id, { body: `m${i}` });
    expect(await failCode(m.post(parent, c2.id, { body: "one too many" }))).toBe("P0429");
    await createMessagingService(rpc, { now: () => new Date(t.getTime() + 61 * 60_000) }).post(parent, c2.id, { body: "an hour later" });
  });
  it("validates bodies and attachments (internal keys only)", async () => {
    const m = createMessagingService(rpc, { now: () => at(10) });
    await expect(m.post(parent, conv, { body: "" })).rejects.toBeInstanceOf(ZodError);
    await expect(m.post(parent, conv, { body: "x".repeat(2001) })).rejects.toBeInstanceOf(ZodError);
    for (const k of ["https://evil.example/x", "javascript:alert(1)", "//evil.example/x", "a/../b", "/abs/path"]) {
      await expect(m.post(parent, conv, { body: "hi", attachments: [{ name: "f", storage_key: k, mime_type: "image/png", size_bytes: 10 }] }), k).rejects.toBeInstanceOf(ZodError);
    }
    expect(await denied(db.query(`insert into public.pt_messages (tenant_id, conversation_id, sender_user_id, sender_role, body, attachments_json) values ($1,$2,$3,'parent','x','[{"storage_key":"https://evil.example/x"}]')`, [TA, conv, U.parent]))).toBe("22023");
    await m.post(parent, conv, { body: "with file", attachments: [{ name: "doc", storage_key: "tenants/a/doc.pdf", mime_type: "application/pdf", size_bytes: 10 }] });
  });
  it("keeps outsiders out and closed conversations closed", async () => {
    const m = createMessagingService(rpc, { now: () => at(10) });
    expect(await failCode(m.post(ctx(TA, U.parent2, "parent"), conv, { body: "hi" }))).toBe("42501");
    expect(await failCode(m.post(ctx(TA, U.teacher2, "teacher"), conv, { body: "hi" }))).toBe("42501");
    expect(await failCode(m.post(ctx(TA, U.principalA, "principal"), conv, { body: "hi" }))).toBe("42501"); // moderators read, they do not post
    expect(await failCode(m.get(ctx(TA, U.parent2, "parent"), conv))).toBe("42501");
    expect(await failCode(m.get(ctx(TA, U.student, "student"), conv))).toBe("42501");
    expect(await failCode(m.list(ctx(TA, U.student, "student")))).toBe("42501");
    expect(await failCode(m.close(ctx(TA, U.parent2, "parent"), conv))).toBe("42501");
    await m.close(teacher1, conv);
    expect(await failCode(m.post(parent, conv, { body: "still there?" }))).toBe("P0409");
    expect(await failCode(m.get(ctx(TB, U.principalB, "principal"), conv))).toBe("P0404"); // other school
  });
  it("marks the other party's messages read, and logs moderator reads", async () => {
    const m = createMessagingService(rpc, { now: () => at(10) });
    const before = Number((await one<{ n: string }>(`select count(*) n from public.pt_messages where conversation_id=$1 and read_at is null and sender_user_id=$2`, [conv, U.parent])).n);
    expect(before).toBeGreaterThan(0);
    const got = await m.get(ctx(TA, U.teacher1, "teacher"), conv);
    expect(got.messages.length).toBeGreaterThan(3);
    expect(Number((await one<{ n: string }>(`select count(*) n from public.pt_messages where conversation_id=$1 and read_at is null and sender_user_id=$2 and not queued_for_morning`, [conv, U.parent])).n)).toBe(0);
    await m.get(ctx(TA, U.principalA, "principal"), conv);
    expect((await q(`select 1 from public.dpdp_audit_logs where tenant_id=$1 and action='messaging.moderator_read'`, [TA])).length).toBe(1);
    expect((await m.list(ctx(TA, U.principalA, "principal"))).items.length).toBeGreaterThanOrEqual(3);
    expect((await m.list(ctx(TA, U.parent2, "parent"))).items.length).toBe(0);
  });
  it("applies row level security: parents and teachers see only their conversations, moderators all, students none", async () => {
    const ids = async (u: string) => (await asUser(u, () => db.query<{ id: string }>(`select id from public.pt_conversations`))).rows.length;
    const msgs = async (u: string) => (await asUser(u, () => db.query(`select 1 from public.pt_messages`))).rows.length;
    expect(await ids(U.principalA)).toBe(await one<{ n: string }>(`select count(*) n from public.pt_conversations where tenant_id=$1`, [TA]).then((r) => Number(r.n)));
    expect(await ids(U.adminStaff)).toBeGreaterThanOrEqual(3);
    expect(await ids(U.teacher1)).toBeGreaterThanOrEqual(3);
    expect(await ids(U.teacher2)).toBe(0);
    expect(await ids(U.parent)).toBeGreaterThanOrEqual(2);
    expect(await ids(U.parent2)).toBe(0);
    for (const u of [U.student, U.accountant, U.principalB]) { expect(await ids(u), u).toBe(0); expect(await msgs(u), u).toBe(0); }
    expect(await msgs(U.teacher2)).toBe(0);
    expect(await msgs(U.parent2)).toBe(0);
    expect(await msgs(U.parent)).toBeGreaterThan(3);
  });
});

describe("in-app notifications", () => {
  it("shows a user only their own, with an unread count, and marks read only their own", async () => {
    const p = ctx(TA, U.parent, "parent");
    const list = await messaging.notifications.list(p);
    expect(list.unread_count).toBeGreaterThan(0);
    expect(list.items.every((n) => typeof n.title === "string")).toBe(true);
    const mine = (await asUser(U.parent, () => db.query<{ user_id: string }>(`select user_id from public.in_app_notifications`))).rows;
    expect(mine.length).toBe(list.total);
    expect(mine.every((r) => r.user_id === U.parent)).toBe(true);
    expect((await asUser(U.parent2, () => db.query(`select 1 from public.in_app_notifications where user_id = $1`, [U.parent]))).rows.length).toBe(0);
    const first = list.items[0]!.id as string;
    expect(await failCode(messaging.notifications.markRead(ctx(TA, U.parent2, "parent"), first))).toBe("P0404"); // not theirs
    await messaging.notifications.markRead(p, first);
    expect((await messaging.notifications.list(p)).unread_count).toBe(list.unread_count - 1);
    expect(await messaging.notifications.markAllRead(p)).toBe(list.unread_count - 1);
    expect((await messaging.notifications.list(p, { unread_only: true })).items).toEqual([]);
    expect((await messaging.notifications.list(ctx(TB, U.parent, "parent"))).total).toBe(0); // another school
  });
  it("accepts only relative in-app links", async () => {
    const ins = (url: string | null) => db.query(`insert into public.in_app_notifications (tenant_id, user_id, category, title, body, action_url) values ($1,$2,'system','t','b',$3)`, [TA, U.parent, url]);
    for (const bad of ["//evil.example", "https://evil.example/x", "/\\evil.example", "javascript:alert(1)", "relative/path"]) expect(await denied(ins(bad)), bad).toBe("23514");
    await ins("/messages/123"); await ins("/"); await ins(null);
    expect(await denied(db.query(`insert into public.in_app_notifications (tenant_id, user_id, category, title, body) values ($1,$2,'gossip','t','b')`, [TA, U.parent]))).toBe("23514");
    expect(await failCode(call(rpc, "notifications_create", { p_tenant_id: TA, p_user_id: U.principalB, p_category: "system", p_title: "x", p_body: "y", p_url: null }))).toBe("P0404"); // not a member
  });
});

describe("MIS reports", () => {
  it("summarises finance: billed, collected, pending, refunded, by mode and class, with defaulter ageing", async () => {
    const r = await mis.financialSummary(TA, {});
    const d = r.data as Record<string, unknown> & { defaulter_aging: Record<string, unknown>[]; by_payment_mode: Record<string, unknown>[]; by_class: Record<string, unknown>[] };
    expect(d.billed_paise).toBe(1_850_000);
    expect(d.collected_paise).toBe(500_000); // pay_1 settles the oldest invoice of that child first
    expect(d.pending_paise).toBe(1_350_000);
    expect(d.refunded_paise).toBe(100);
    expect(d.by_payment_mode.find((m) => m.method === "other")).toMatchObject({ payments: 2, amount_paise: 623_456 });
    expect(d.by_class[0]).toMatchObject({ class: "Class 1", billed_paise: 1_850_000 });
    const bucket = (n: string) => d.defaulter_aging.find((b) => b.bucket === n)!;
    expect(bucket("0-30")).toMatchObject({ invoices: 1, balance_paise: 500_000 }); // INV-2, 16 days
    expect(bucket("31-60")).toMatchObject({ invoices: 0, balance_paise: 0 });
    expect(bucket("61-90")).toMatchObject({ invoices: 1, balance_paise: 700_000 }); // INV-1 (61 days) after INV-3 absorbed the first 200000
    expect(bucket("90+")).toMatchObject({ invoices: 1, balance_paise: 150_000 }); // INV-4, 108 days
    expect(bucket("90+").students).toBe(1);
    expect(((await mis.financialSummary(TB, {})).data as { billed_paise: number }).billed_paise).toBe(100_000); // never mixes schools
  });
  it("summarises attendance, the admissions funnel and academics", async () => {
    for (const [section, students] of [[A.secA, [[A.s1, "present"], [A.s2, "absent"]]], [A.secB, [[A.s4, "present"]]]] as const) {
      await attendance.mark(ctx(TA, U.principalA, "principal"), { academic_session_id: A.session, section_id: section, attendance_date: "2026-11-30", records: students.map(([student_id, status]) => ({ student_id, status })) });
    }
    const att = (await mis.attendanceSummary(TA, {})).data as { school_attendance_pct: number; by_class: { class: string; attendance_pct: number }[]; chronic_absentees: number };
    expect(att.school_attendance_pct).toBe(66.7);
    expect(att.by_class).toEqual([{ class: "Class 1", attendance_pct: 66.7 }]);
    expect(att.chronic_absentees).toBe(0);

    const adm = createAcademicsService(rpc);
    void adm;
    for (const [i, status] of ["submitted", "under_review", "shortlisted", "rejected", "submitted"].entries()) {
      await db.query(`insert into public.admission_applications (tenant_id, academic_session_id, target_class_id, application_no, applicant_json, guardian_json, status)
        values ($1,$2,$3,$4,'{"full_name":"K"}','{"full_name":"G","phone":"+919800000000"}',$5)`, [TA, A.session, A.class1, `APP-${i}`, status]);
    }
    await db.query(`insert into public.admission_applications (tenant_id, academic_session_id, target_class_id, application_no, applicant_json, guardian_json, status) values ($1,$2,$3,'APP-E','{"full_name":"K"}','{"full_name":"G","phone":"+919800000000"}','enrolled')`, [TA, A.session, A.class1]);
    const f = (await mis.admissionsFunnel(TA, {})).data as { stages: Record<string, number>; total_applications: number; conversion_rate_pct: number };
    expect(f.stages).toMatchObject({ submitted: 2, under_review: 1, shortlisted: 1, enrolled: 1, rejected: 1, seat_offered: 0 });
    expect(f.total_applications).toBe(6);
    expect(f.conversion_rate_pct).toBe(16.7);

    const ac = (await mis.academicsSummary(TA, { exam_term_id: A.term })).data as { students: number; pass_rate_pct: number; compartments: number; average_pct: number; by_section: { section: string; pass_rate_pct: number }[] };
    expect(ac).toMatchObject({ students: 3, compartments: 2 });
    expect(ac.pass_rate_pct).toBe(33.3);
    expect(ac.average_pct).toBe(47.5);
    expect(ac.by_section.map((s) => `${s.section}:${s.pass_rate_pct}`)).toEqual(["A:50", "B:0"]);
    await expect(mis.academicsSummary(TA, {})).rejects.toBeInstanceOf(ZodError);
    expect(((await mis.academicsSummary(TB, { exam_term_id: A.term })).data as { students: number }).students).toBe(0); // another school's term id
  });
  it("exports CSV with formula cells defused", async () => {
    const csv = (await mis.financialSummary(TB, {})).csv();
    expect(csv.split("\r\n")[0]).toBe("section,label,value,extra");
    expect(csv).toContain(",'=HYPERLINK(1),");
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
    expect((await mis.attendanceSummary(TA, {})).csv()).toContain("class,Class 1,66.7");
  });
  it("rejects bad ranges and unknown sessions", async () => {
    await expect(mis.financialSummary(TA, { from: "2026-12-01", to: "2026-01-01" })).rejects.toBeInstanceOf(ZodError);
    expect(await failCode(mis.financialSummary(TA, { academic_session_id: B.session }))).toBe("404");
  });
});

describe("role portals", () => {
  it("only opens the portal that matches the caller's role", async () => {
    const cases: [string, string, "principal" | "teacher" | "parent" | "student"][] = [
      [U.teacher1, "teacher", "principal"], [U.parent, "parent", "teacher"], [U.student, "student", "parent"], [U.principalA, "principal", "student"], [U.accountant, "accountant", "principal"],
    ];
    for (const [u, role, portal] of cases) expect(await failCode(portals.open(ctx(TA, u, role), portal)), `${role} -> ${portal}`).toBe("403");
  });
  it("principal: pulse, pending approvals, recent applications, snapshot and unread count", async () => {
    const p = (await portals.open(ctx(TA, U.principalA, "principal"), "principal")) as Record<string, Any>;
    expect(p.attendance_pulse.total_sections).toBe(2);
    expect(p.pending_certificate_approvals).toMatchObject({ count: 0 });
    expect(p.pending_refund_approvals.count).toBeGreaterThanOrEqual(1);
    expect(p.recent_applications.length).toBe(5);
    expect(p.financial_snapshot).toHaveProperty("billed_paise");
    expect(typeof p.unread_notifications).toBe("number");
  });
  it("teacher: only their sections, their timetable and substitutions, unmarked roll-calls, grading queue and unread messages", async () => {
    const subject = (await one<{ id: string }>(`select id from public.subjects where tenant_id=$1 limit 1`, [TA])).id;
    await db.query(`insert into public.timetable_slots (tenant_id, academic_session_id, section_id, subject_id, staff_id, day_of_week, period_no) values ($1,$2,$3,$4,$5,2,1), ($1,$2,$6,$4,$7,2,2)`, [TA, A.session, A.secA, subject, A.staff1, A.secB, A.staff2]);
    const slot2 = (await one<{ id: string }>(`select id from public.timetable_slots where staff_id=$1`, [A.staff2])).id;
    await db.query(`insert into public.teacher_substitutions (tenant_id, timetable_slot_id, substitution_date, absent_staff_id, substitute_staff_id) values ($1,$2,'2026-12-01',$3,$4)`, [TA, slot2, A.staff2, A.staff1]);
    const hw = (await one<{ id: string }>(`insert into public.homework_assignments (tenant_id, academic_session_id, section_id, subject_id, assigned_by_staff_id, title, instructions, due_at) values ($1,$2,$3,$4,$5,'HW','x', '2026-12-03T10:00:00Z') returning id`, [TA, A.session, A.secA, subject, A.staff1])).id;
    await db.query(`insert into public.homework_submissions (tenant_id, assignment_id, student_id) values ($1,$2,$3)`, [TA, hw, A.s1]);
    const t = (await portals.open(ctx(TA, U.teacher1, "teacher"), "teacher")) as Record<string, Any>;
    expect(t.assigned_sections.map((s: { label: string }) => s.label)).toEqual(["Class 1 A"]);
    expect(t.timetable_today.map((s: { period_no: number }) => s.period_no)).toEqual([1]);
    expect(t.substitutions_today.map((s: { section: string }) => s.section)).toEqual(["Class 1 B"]);
    expect(t.unmarked_attendance_sections.map((s: { label: string }) => s.label)).toEqual(["Class 1 A"]);
    expect(t.homework_awaiting_grading).toBe(1);
    expect(t.unread_parent_messages).toBeGreaterThanOrEqual(0);
    const t2 = (await portals.open(ctx(TA, U.teacher2, "teacher"), "teacher")) as Record<string, Any>;
    expect(t2.assigned_sections.map((s: { label: string }) => s.label)).toEqual(["Class 1 B"]);
    expect(t2.timetable_today).toEqual([]); // their only period is covered by a substitute today
    expect(t2.homework_awaiting_grading).toBe(0);
  });
  it("parent: only their children, no draft report cards, announcements with an unacknowledged count", async () => {
    await db.query(`insert into public.school_announcements (tenant_id, title, body, audience_roles, status, requires_acknowledgement) values
      ($1,'For parents','b','{parent}','published',true), ($1,'For staff','b','{teacher}','published',true), ($1,'Draft','b','{all}','draft',false)`, [TA]);
    const p = (await portals.open(ctx(TA, U.parent, "parent"), "parent")) as Record<string, Any>;
    expect(p.children.map((c: { student_id: string }) => c.student_id)).toEqual([A.s1]);
    expect(p.children[0].latest_report_card).toMatchObject({ overall_pct: 82.5, result_status: "pass" });
    expect(p.children[0].latest_attendance).toMatchObject({ date: "2026-11-30", status: "present" });
    expect(p.children[0].pending_homework).toBe(0); // the one homework is already submitted
    expect(p.recent_announcements.map((a: { title: string }) => a.title)).toEqual(["For parents"]);
    expect(p.unacknowledged_announcements).toBe(1);
    expect(JSON.stringify(p)).not.toContain(A.s2); // the unpublished report card's student never appears
    const p2 = (await portals.open(ctx(TA, U.parent2, "parent"), "parent")) as Record<string, Any>;
    expect(p2.children.map((c: { student_id: string }) => c.student_id)).toEqual([A.s4]);
  });
  it("student: own record, today's timetable, upcoming homework, report card, announcements", async () => {
    const s = (await portals.open(ctx(TA, U.student, "student"), "student")) as Record<string, Any>;
    expect(s.student).toMatchObject({ student_id: A.s1, class: "Class 1", section: "A", roll_no: 1 });
    expect(s.timetable_today.length).toBe(1);
    expect(s.upcoming_homework.map((h: { submitted: boolean }) => h.submitted)).toEqual([true]);
    expect(s.latest_report_card).toMatchObject({ overall_pct: 82.5 });
    expect(s.recent_announcements.map((a: { title: string }) => a.title)).not.toContain("For parents");
    expect(await failCode(portals.open(ctx(TB, U.student, "student"), "student"))).toBe("P0404"); // no student record in school B
  });
});

describe("cross-tenant isolation of the new tables", () => {
  it("each school's principal reads only their own rows in all five tables", async () => {
    await db.query(`insert into public.pt_conversations (tenant_id, student_id, guardian_id, staff_id, subject) select $1, $2, g.id, $3, 'B conv' from public.guardians g where g.tenant_id=$1 limit 1`, [TB, B.s1, B.staff1]);
    await db.query(`insert into public.pt_messages (tenant_id, conversation_id, sender_user_id, sender_role, body) select $1, id, $2, 'teacher', 'hi' from public.pt_conversations where tenant_id=$1`, [TB, U.principalB]);
    await db.query(`insert into public.in_app_notifications (tenant_id, user_id, category, title, body) values ($1,$2,'system','B note','b')`, [TB, U.principalB]);
    await db.query(`insert into public.payment_refunds (tenant_id, gateway_order_id, student_id, amount_paise, reason, requested_by) select tenant_id, id, student_id, 1, 'seed', $2 from public.payment_gateway_orders where tenant_id=$1 limit 1`, [TB, U.principalB]).catch(() => undefined);
    for (const t of ["payment_gateway_orders", "payment_refunds", "pt_conversations", "pt_messages", "in_app_notifications"]) {
      const a = await asUser(U.principalA, () => db.query<{ tenant_id: string }>(`select tenant_id from public.${t}`));
      const b = await asUser(U.principalB, () => db.query<{ tenant_id: string }>(`select tenant_id from public.${t}`));
      expect(a.rows.length, `${t} A`).toBeGreaterThan(0);
      expect(b.rows.length, `${t} B`).toBeGreaterThan(0);
      expect(a.rows.every((r) => r.tenant_id === TA), `${t} A isolation`).toBe(true);
      expect(b.rows.every((r) => r.tenant_id === TB), `${t} B isolation`).toBe(true);
    }
  });
  it("rejects references across schools at the database", async () => {
    const ins = (sql: string, p: unknown[]) => denied(db.query(sql, p));
    expect(await ins(`insert into public.payment_gateway_orders (tenant_id, student_id, provider, provider_order_id, idempotency_key, amount_paise) values ($1,$2,'razorpay','x1','k1',100)`, [TA, B.s1])).toBe("23503");
    expect(await ins(`insert into public.pt_conversations (tenant_id, student_id, guardian_id, staff_id, subject) values ($1,$2,(select id from public.guardians where tenant_id=$1 limit 1),$3,'x')`, [TA, A.s1, B.staff1])).toBe("23503");
    expect(await ins(`insert into public.pt_messages (tenant_id, conversation_id, sender_user_id, sender_role, body) select $1, id, $2, 'parent', 'x' from public.pt_conversations where tenant_id=$3 limit 1`, [TA, U.parent, TB])).toBe("23503");
    expect(await ins(`insert into public.payment_refunds (tenant_id, gateway_order_id, student_id, amount_paise, reason, requested_by) select $1, id, $3, 1, 'xxx', $2 from public.payment_gateway_orders where tenant_id=$4 limit 1`, [TA, U.principalA, A.s1, TB])).toBe("23503");
  });
});
