import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";

const T_A = "00000000-0000-4000-8000-00000000000a";
const T_B = "00000000-0000-4000-8000-00000000000b";
const U_PRINCIPAL = "10000000-0000-4000-8000-000000000001";
const U_ACCOUNTANT = "10000000-0000-4000-8000-000000000002";
const U_PARENT = "10000000-0000-4000-8000-000000000003";
const U_OTHER_PARENT = "10000000-0000-4000-8000-000000000004";
const U_STUDENT = "10000000-0000-4000-8000-000000000005";
const U_B_ADMIN = "10000000-0000-4000-8000-00000000000b";

const STU_1 = "21000000-0000-4000-8000-000000000001"; // elder sibling
const STU_2 = "21000000-0000-4000-8000-000000000002"; // younger sibling (gets 10% concession)
const SIB_GRP = "22000000-0000-4000-8000-000000000001";
const GUARD_1 = "23000000-0000-4000-8000-000000000001";
const STRUCT_1 = "24000000-0000-4000-8000-000000000001";

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values
      ('${U_PRINCIPAL}'), ('${U_ACCOUNTANT}'), ('${U_PARENT}'), ('${U_OTHER_PARENT}'), ('${U_STUDENT}'), ('${U_B_ADMIN}');

    insert into public.tenants (id, slug, board, name) values
      ('${T_A}', 'm11-school-a', 'CBSE', 'M11 School A'),
      ('${T_B}', 'm11-school-b', 'ICSE', 'M11 School B');

    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${T_A}', '${U_PRINCIPAL}', 'principal', 'active'),
      ('${T_A}', '${U_ACCOUNTANT}', 'accountant', 'active'),
      ('${T_A}', '${U_PARENT}', 'parent', 'active'),
      ('${T_A}', '${U_OTHER_PARENT}', 'parent', 'active'),
      ('${T_A}', '${U_STUDENT}', 'student', 'active'),
      ('${T_B}', '${U_B_ADMIN}', 'principal', 'active');

    insert into public.students (id, tenant_id, user_id, admission_no, full_name, class_label, sibling_group_id) values
      ('${STU_1}', '${T_A}', '${U_STUDENT}', 'ADM-001', 'Elder Child', 'Grade 8', '${SIB_GRP}'),
      ('${STU_2}', '${T_A}', null, 'ADM-002', 'Younger Child', 'Grade 5', '${SIB_GRP}');

    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values
      ('${GUARD_1}', '${T_A}', '${U_PARENT}', 'Parent One', '+919876543210');

    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values
      ('${T_A}', '${STU_1}', '${GUARD_1}', 'father', true);

    insert into public.fee_structures (id, tenant_id, name, academic_year, components, total_paise, sibling_discount_rule) values
      ('${STRUCT_1}', '${T_A}', 'Annual Tuition', '2026-27', '[{"head_code":"tuition","amount_paise":100000}]'::jsonb, 100000, '{"second_child_bps":1000}'::jsonb);
  `);
});

afterAll(async () => {
  if (db) await db.close();
});

describe("Module 11 DB — demands, FIFO payments, receipts, waivers, adjustments, no-dues, reversal, reconciliation & RLS", () => {
  it("denies anonymous access to tables and SECURITY DEFINER RPCs", async () => {
    expect(await denied(as(db, { role: "anon" }, () => db.query(`select * from public.fee_receipts`)))).toBe("42501");
    expect(
      await denied(
        as(db, { role: "anon" }, () =>
          db.query(`select public.fee_record_payment_v2($1, $2, 1000, 'cash', 'idem-anon-1', $3)`, [T_A, STU_1, U_ACCOUNTANT]),
        ),
      ),
    ).toBe("42501");
    expect(
      await denied(
        as(db, { role: "authenticated", userId: U_PARENT }, () =>
          db.query(`select public.fee_get_no_dues_status($1, $2)`, [T_A, STU_1]),
        ),
      ),
    ).toBe("42501");
  });

  it("generates idempotent demands with sibling concessions and append-only ledger entries", async () => {
    const r1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { created: number; skipped: number } }>(
        `select public.fee_generate_demands($1, $2, array[$3, $4]::uuid[], 'Q1-2026', '2026-04-10', $5) as res`,
        [T_A, STRUCT_1, STU_1, STU_2, U_ACCOUNTANT],
      ),
    );
    expect(r1.rows[0]?.res).toEqual({ created: 2, skipped: 0 });

    // Re-run is idempotent
    const r2 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { created: number; skipped: number } }>(
        `select public.fee_generate_demands($1, $2, array[$3, $4]::uuid[], 'Q1-2026', '2026-04-10', $5) as res`,
        [T_A, STRUCT_1, STU_1, STU_2, U_ACCOUNTANT],
      ),
    );
    expect(r2.rows[0]?.res).toEqual({ created: 0, skipped: 2 });

    // Younger sibling received 10% (10,000 paise) discount -> balance_paise = 90,000
    const bal = await db.query<{ student_id: string; balance_paise: string }>(
      `select student_id, balance_paise from public.student_invoices where tenant_id = $1 order by student_id`,
      [T_A],
    );
    expect(bal.rows.map((x) => Number(x.balance_paise))).toEqual([100_000, 90_000]);

    // Ledger immutability check (55000)
    expect(await denied(db.query(`delete from public.fee_ledger_entries where tenant_id = $1`, [T_A]))).toBe("55000");

    // Cross-tenant FK rejection (23503)
    expect(
      await denied(
        db.query(
          `insert into public.fee_ledger_entries (tenant_id, student_id, entry_type, direction, amount_paise, description, source_type, source_id, idempotency_key)
           values ($1, $2, 'demand', 'debit', 100, 'x', 's', '1', 'cross-t-1')`,
          [T_B, STU_1],
        ),
      ),
    ).toBe("23503");
  });

  it("records partial/advance payments, immutable receipts, handles replays, reversals & reconciliation", async () => {
    // Partial payment (40,000) on STU_1
    const p1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { payment_id: string; receipt_id: string; allocated_paise: number; unallocated_paise: number; replayed: boolean } }>(
        `select public.fee_record_payment_v2($1, $2, 40000, 'upi_qr', 'pay-idem-1', $3, 'razorpay', 'rzp_txn_001') as res`,
        [T_A, STU_1, U_ACCOUNTANT],
      ),
    );
    expect(p1.rows[0]?.res).toMatchObject({ allocated_paise: 40_000, unallocated_paise: 0, replayed: false });
    const payId = p1.rows[0]!.res.payment_id;
    const rcId = p1.rows[0]!.res.receipt_id;

    // Duplicate idempotency_key replays safely
    const replay = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { payment_id: string; replayed: boolean } }>(
        `select public.fee_record_payment_v2($1, $2, 40000, 'upi_qr', 'pay-idem-1', $3, 'razorpay', 'rzp_txn_001') as res`,
        [T_A, STU_1, U_ACCOUNTANT],
      ),
    );
    expect(replay.rows[0]?.res).toMatchObject({ payment_id: payId, replayed: true });

    // Immutable receipt cannot be mutated or deleted (55000)
    expect(await denied(db.query(`update public.fee_receipts set amount_paise = 1 where id = $1`, [rcId]))).toBe("55000");
    expect(await denied(db.query(`delete from public.fee_receipts where id = $1`, [rcId]))).toBe("55000");

    // Reconciliation catches matched, amount_mismatch, missing_internal, duplicate
    const rec = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { matched_count: number; discrepancy_count: number; missing_internal: number; status: string } }>(
        `select public.fee_reconcile_settlement($1, 'razorpay', '2026-04-01', '2026-04-30', $2::jsonb, $3) as res`,
        [
          T_A,
          JSON.stringify([
            { external_txn_id: "rzp_txn_001", amount_paise: 40_000 },
            { external_txn_id: "rzp_txn_001", amount_paise: 40_000 }, // duplicate
            { external_txn_id: "rzp_missing", amount_paise: 5_000 }, // missing_internal
          ]),
          U_ACCOUNTANT,
        ],
      ),
    );
    expect(rec.rows[0]?.res).toMatchObject({ matched_count: 1, discrepancy_count: 2, missing_internal: 1, status: "discrepancies_found" });

    // Payment reversal re-opens invoice balance back to 100,000 and marks receipt reversed
    const rev = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; replayed: boolean } }>(
        `select public.fee_reverse_payment($1, $2, $3, 'Cheque bounced') as res`,
        [T_A, payId, U_PRINCIPAL],
      ),
    );
    expect(rev.rows[0]?.res).toMatchObject({ status: "reversed", replayed: false });
    expect(await denied(db.query(`update public.fee_receipts set status = 'issued' where id = $1`, [rcId]))).toBe("55000");

    const balAfter = await db.query<{ balance_paise: string }>(
      `select balance_paise from public.student_invoices where tenant_id = $1 and student_id = $2`,
      [T_A, STU_1],
    );
    expect(Number(balAfter.rows[0]!.balance_paise)).toBe(100_000);
  });

  it("enforces waiver/dispute maker-checker, updates student_invoices.balance_paise, and drives Module 25 no-dues contract", async () => {
    const invRes = await db.query<{ id: string }>(
      `select id from public.student_invoices where tenant_id = $1 and student_id = $2`,
      [T_A, STU_1],
    );
    const invId = invRes.rows[0]!.id;

    // Pending dues -> no-dues returns 'pending'
    const nd1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { contract: string; status: string; outstanding_paise: number } }>(
        `select public.fee_get_no_dues_status($1, $2, '2026-04-05') as res`,
        [T_A, STU_1],
      ),
    );
    expect(nd1.rows[0]?.res).toMatchObject({ contract: "fees-no-dues.v1", status: "pending", outstanding_paise: 100_000 });

    // Maker-checker DB CHECK blocks self-approval
    expect(
      await denied(
        db.query(
          `insert into public.fee_waiver_requests (tenant_id, student_id, invoice_id, waiver_type, amount_paise, reason, status, requested_by, decided_by, idempotency_key)
           values ($1, $2, $3, 'scholarship', 10000, 'self test', 'approved', $4, $4, 'w-self-1')`,
          [T_A, STU_1, invId, U_ACCOUNTANT],
        ),
      ),
    ).toBe("23514");

    // Request 100,000 waiver (clears entire invoice)
    const w = await db.query<{ id: string }>(
      `insert into public.fee_waiver_requests (tenant_id, student_id, invoice_id, waiver_type, amount_paise, reason, requested_by, idempotency_key)
       values ($1, $2, $3, 'scholarship', 100000, 'Full merit scholarship', $4, 'w-merit-1') returning id`,
      [T_A, STU_1, invId, U_ACCOUNTANT],
    );
    const wId = w.rows[0]!.id;

    // Self-approval via RPC blocked (P0403)
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(`select public.fee_decide_waiver($1, $2, $3, 'approved', 'self')`, [T_A, wId, U_ACCOUNTANT]),
        ),
      ),
    ).toBe("P0403");

    // Open dispute flips no-dues status to 'disputed'
    const disp = await db.query<{ id: string }>(
      `insert into public.fee_adjustments (tenant_id, student_id, invoice_id, adjustment_type, amount_paise, reason, requested_by, idempotency_key)
       values ($1, $2, $3, 'dispute_hold', 0, 'Parent requested review', $4, 'd-hold-1') returning id`,
      [T_A, STU_1, invId, U_ACCOUNTANT],
    );
    const ndDisp = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; active_dispute_count: number } }>(
        `select public.fee_get_no_dues_status($1, $2, '2026-04-05') as res`,
        [T_A, STU_1],
      ),
    );
    expect(ndDisp.rows[0]?.res).toMatchObject({ status: "disputed", active_dispute_count: 1 });

    // Resolve dispute & approve waiver -> student_invoices.balance_paise becomes 0 & no-dues becomes 'cleared'!
    await as(db, { role: "service_role" }, () =>
      db.query(`select public.fee_decide_adjustment($1, $2, $3, 'approved', 'Reviewed OK')`, [T_A, disp.rows[0]!.id, U_PRINCIPAL]),
    );
    const wDec = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; applied_paise: number } }>(
        `select public.fee_decide_waiver($1, $2, $3, 'approved', 'Approved by committee') as res`,
        [T_A, wId, U_PRINCIPAL],
      ),
    );
    expect(wDec.rows[0]?.res).toMatchObject({ status: "applied", applied_paise: 100_000 });

    const ndClear = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; outstanding_paise: number } }>(
        `select public.fee_get_no_dues_status($1, $2, '2026-04-05') as res`,
        [T_A, STU_1],
      ),
    );
    expect(ndClear.rows[0]?.res).toMatchObject({ status: "cleared", outstanding_paise: 0 });
  });

  it("enforces strict RLS visibility on receipts, ledger, invoices across roles & tenants", async () => {
    const countAs = (userId: string, sql: string) =>
      as(db, { role: "authenticated", userId }, async () => (await db.query<{ n: number }>(sql)).rows[0]!.n);

    expect(await countAs(U_ACCOUNTANT, `select count(*)::int n from public.fee_receipts`)).toBe(1);
    expect(await countAs(U_PARENT, `select count(*)::int n from public.fee_receipts`)).toBe(1);
    expect(await countAs(U_STUDENT, `select count(*)::int n from public.fee_receipts`)).toBe(1);
    expect(await countAs(U_OTHER_PARENT, `select count(*)::int n from public.fee_receipts`)).toBe(0);
    expect(await countAs(U_B_ADMIN, `select count(*)::int n from public.fee_receipts`)).toBe(0);

    // Parent sees only their linked child (STU_1), not STU_2
    expect(await countAs(U_PARENT, `select count(*)::int n from public.student_invoices`)).toBe(1);
    expect(await countAs(U_ACCOUNTANT, `select count(*)::int n from public.student_invoices`)).toBe(2);
  });
});
