import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { S, TA, U, dayIn, lib, seedLib, type Exec, type Row } from "./lib-fixture";

/**
 * Real multi-connection PostgreSQL tests for Module 16. They run only when LIB_PG_URL points at a LOCAL disposable server
 * (for example postgres://user@127.0.0.1:54329/postgres). Each worker is its own backend process, so row locks, advisory locks and
 * deadlock detection behave exactly as they would in production. PGlite cannot test any of this.
 */
const settle = async <T,>(ps: Promise<T>[]) => Promise.allSettled(ps);
const errCode = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? ((r.reason as { code?: string }).code ?? String(r.reason)) : null);
const ok = (rs: PromiseSettledResult<unknown>[]) => rs.filter((r) => r.status === "fulfilled").length;
const rsInfo = (rs: PromiseSettledResult<unknown>[]) => rs.map((r) => r.status === "rejected" ? `${(r.reason as { code?: string }).code}:${(r.reason as Error).message}` : "ok");
const codes = (rs: PromiseSettledResult<unknown>[]) => rs.map(errCode).filter(Boolean) as string[];

describe.skipIf(!pgEnabled)("Module 16 concurrency (real PostgreSQL, separate connections)", () => {
  let real: Awaited<ReturnType<typeof createRealDb>>;
  const conns: Exec[] = []; let admin: ReturnType<typeof lib>; const fs: ReturnType<typeof lib>[] = [];
  const N = 10;
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };

  beforeAll(async () => {
    real = await createRealDb();
    const first = await mk(); await seedLib(first); admin = lib(first);
    await admin.call("library_policy_update_v1", admin.A(U.principal, { p_patch: { student_max_active_loans: 20, max_renewals: 5 } }));
    for (let i = 0; i < N; i++) { const e = await mk(); conns.push(e); fs.push(lib(e)); }
    // extra students for parallel borrowers
    for (let i = 0; i < 12; i++) {
      await first.q(`insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) values ($1, $2, $3, 'Synthetic Child', '5', 'active')`,
        [`20000000-0000-4000-8000-0000000c${String(i).padStart(4, "0")}`, TA, `C-${i}`]);
    }
  }, 240_000);
  afterAll(async () => { await real?.drop(); }, 60_000);
  const kid = (i: number) => `20000000-0000-4000-8000-0000000c${String(i).padStart(4, "0")}`;

  it("eight connections racing for the only copy: exactly one wins, the rest get a conflict, counts stay exact", async () => {
    const b = await admin.book({ copies: 1 }); const acc = (await admin.accessions(b))[0]!;
    const rs = await settle(fs.slice(0, 8).map((x, i) => x.issue(b, { student: kid(i), accession: acc })));
    expect(ok(rs), JSON.stringify(rsInfo(rs))).toBe(1); expect(codes(rs).every((c) => c === "P0409")).toBe(true);
    expect(await admin.bookRow(b)).toMatchObject({ total_copies: 1, available_copies: 0 });
    expect((await admin.one(`select count(*)::int n from public.library_loans where book_id = $1 and status = 'issued'`, [b])).n).toBe(1);
  });

  it("ten connections replaying one idempotency key create exactly one loan", async () => {
    const b = await admin.book({ copies: 2 }); const acc = (await admin.accessions(b))[0]!; const key = admin.key("same");
    const rs = await settle(fs.map((x) => x.issue(b, { student: kid(9), accession: acc, key })));
    expect(ok(rs), JSON.stringify(rsInfo(rs))).toBe(N);
    expect((await admin.one(`select count(*)::int n from public.library_loans where book_id = $1`, [b])).n).toBe(1);
  });

  it("parallel reservations queue once each, and one return promotes exactly one", async () => {
    const b = await admin.book({ copies: 1 }); const l = await admin.issue(b, { student: kid(10) });
    const rs = await settle(fs.slice(0, 8).map((x, i) => x.call("library_reservation_create_v1", x.A(U.admin, { p_book_id: b, p_borrower_type: "student", p_student_id: kid(i), p_staff_id: null, p_expires_on: null, p_idempotency_key: admin.key("rv") }))));
    expect(ok(rs), JSON.stringify(rsInfo(rs))).toBe(8);
    expect((await admin.one(`select count(*)::int n from public.library_reservations where book_id = $1 and status = 'queued'`, [b])).n).toBe(8);
    await admin.ret(l.id);
    const st = await admin.one(`select count(*) filter (where status = 'ready_for_pickup')::int ready, count(*) filter (where status = 'queued')::int queued from public.library_reservations where book_id = $1`, [b]);
    expect(st).toMatchObject({ ready: 1, queued: 7 });
    expect(await admin.bookRow(b)).toMatchObject({ available_copies: 0, total_copies: 1 });
  });

  it("a duplicate live reservation by one borrower, raced from ten connections, produces one row", async () => {
    const b = await admin.book({ copies: 1 }); await admin.issue(b, { student: kid(11) });
    const rs = await settle(fs.map((x) => x.call("library_reservation_create_v1", x.A(U.admin, { p_book_id: b, p_borrower_type: "student", p_student_id: kid(0), p_staff_id: null, p_expires_on: null, p_idempotency_key: admin.key("rv") }))));
    expect(ok(rs), JSON.stringify(rsInfo(rs))).toBe(N);
    expect((await admin.one(`select count(*)::int n from public.library_reservations where book_id = $1 and student_id = $2 and status in ('queued','ready_for_pickup')`, [b, kid(0)])).n).toBe(1);
  });

  it("no deadlock under mixed issue / cancel / return / expire / renew storms on the same book (lock order is book first)", async () => {
    const all: PromiseSettledResult<unknown>[] = [];
    for (let round = 0; round < 6; round++) {
      const b = await admin.book({ copies: 2 });
      const l1 = await admin.issue(b, { student: kid(0) }); const l2 = await admin.issue(b, { student: kid(1) });
      const rv: Row[] = []; for (const i of [2, 3, 4]) rv.push(await admin.call("library_reservation_create_v1", admin.A(U.admin, { p_book_id: b, p_borrower_type: "student", p_student_id: kid(i), p_staff_id: null, p_expires_on: null, p_idempotency_key: admin.key("rv") })));
      await admin.one(`update public.library_reservations set expires_on = current_date - 1 where id = $1`, [rv[0]!.id]);
      const ops = [
        fs[0]!.ret(l1.id), fs[1]!.ret(l2.id),
        fs[2]!.call("library_reservation_cancel_v1", fs[2]!.A(U.admin, { p_reservation_id: rv[1]!.id })),
        fs[3]!.call("library_reservation_cancel_v1", fs[3]!.A(U.admin, { p_reservation_id: rv[2]!.id })),
        fs[4]!.call("library_expire_reservations_v1", { p_tenant_id: TA, p_as_of: dayIn(0) }),
        fs[5]!.call("library_renew_v1", fs[5]!.A(U.admin, { p_loan_id: l1.id, p_idempotency_key: admin.key("rn") })),
        fs[6]!.call("library_renew_v1", fs[6]!.A(U.admin, { p_loan_id: l2.id, p_idempotency_key: admin.key("rn") })),
        fs[7]!.call("library_book_update_v1", fs[7]!.A(U.admin, { p_book_id: b, p_patch: { total_copies: 3 } })),
        fs[8]!.issue(b, { student: kid(5) }).catch((e) => { throw e; }),
        fs[9]!.call("library_stocktake_v1", fs[9]!.A(U.admin, { p_book_id: b, p_observed_accessions: "{}" })),
      ];
      all.push(...(await settle(ops)));
      // invariant after the storm: stored counts equal the copy rows, and no copy is both held and available
      const inv = await admin.one(`select b.total_copies, b.available_copies, (select count(*) from public.library_copies c where c.book_id = b.id and c.status <> 'retired')::int real_total,
        (select count(*) from public.library_copies c where c.book_id = b.id and c.status = 'available')::int real_avail from public.library_books b where b.id = $1`, [b]);
      expect(inv.total_copies).toBe(inv.real_total); expect(inv.available_copies).toBe(inv.real_avail);
      expect((await admin.one(`select count(*)::int n from public.library_copies c join public.library_loans l on l.copy_id = c.id and l.status = 'issued' where c.book_id = $1 and c.status <> 'issued'`, [b])).n).toBe(0);
    }
    const c = codes(all);
    expect(c).not.toContain("40P01");   // deadlock detected
    expect(c).not.toContain("40001");
    for (const code of c) expect(["P0409", "P0404", "22023", "42501"]).toContain(code);
  }, 120_000);

  it("renew racing return on one loan leaves a consistent loan", async () => {
    for (let i = 0; i < 5; i++) {
      const b = await admin.book({ copies: 1 }); const l = await admin.issue(b, { student: kid(0) });
      const rs = await settle([fs[0]!.ret(l.id), fs[1]!.call("library_renew_v1", fs[1]!.A(U.admin, { p_loan_id: l.id, p_idempotency_key: admin.key("rn") }))]);
      expect(codes(rs).filter((c) => c !== "P0409")).toEqual([]);
      expect((await admin.one(`select status from public.library_loans where id = $1`, [l.id])).status).toBe("returned");
      expect(await admin.bookRow(b)).toMatchObject({ available_copies: 1 });
    }
  });

  it("digital daily limit: 10 parallel opens by one student with a limit of 3 succeed exactly 3 times", async () => {
    const b = await admin.book({ copies: 0, category: "digital" });
    await admin.one(`update public.library_books set digital_storage_key = 'tenant-a/e.pdf' where id = $1`, [b]);
    await admin.call("library_digital_license_save_v1", admin.A(U.admin, { p_book_id: b, p_license_reference: "LIC-RACE", p_starts_on: dayIn(-1), p_ends_on: null, p_max_accesses: 3, p_borrower_types: "{student}" }));
    await admin.setAdapter("storage", "available");
    const rs = await settle(fs.map((x) => x.call("library_digital_access_v1", x.A(U.student1, { p_book_id: b }))));
    expect(ok(rs), JSON.stringify(rsInfo(rs))).toBe(3); expect(codes(rs).every((c) => c === "P0409")).toBe(true);
    expect((await admin.one(`select count(*)::int n from public.library_digital_access_logs where book_id = $1`, [b])).n).toBe(3);
  });

  it("acquisition: racing receipts never exceed the requested quantity; one goods-receipt line is received once", async () => {
    const fy = (await admin.one(`insert into public.financial_years (tenant_id, name, starts_on, ends_on) values ($1, 'FY-RACE', '2026-04-01', '2027-03-31') returning id`, [TA])).id;
    const ven = (await admin.one(`insert into public.vendors (tenant_id, vendor_code, name) values ($1, 'VR', 'Synthetic Vendor') returning id`, [TA])).id;
    const ind = (await admin.one(`insert into public.purchase_indents (tenant_id, financial_year_id, indent_no, department_name, purpose, estimated_total_paise, status, requested_by, approved_by) values ($1,$2,'IND-R','Library','Books',1000,'approved',$3,$4) returning id`, [TA, fy, U.admin, U.principal])).id;
    const il = (await admin.one(`insert into public.purchase_indent_lines (tenant_id, indent_id, line_no, item_name, item_code, quantity, estimated_unit_price_paise, line_total_paise) values ($1,$2,1,'Book','BK-R',10,100,1000) returning id`, [TA, ind])).id;
    const po = (await admin.one(`insert into public.purchase_orders (tenant_id, financial_year_id, po_no, indent_id, vendor_id, subtotal_paise, total_paise, created_by, status, approved_by, approved_at) values ($1,$2,'PO-R',$3,$4,1000,1000,$5,'approved',$6,now()) returning id`, [TA, fy, ind, ven, U.admin, U.principal])).id;
    const pol = (await admin.one(`insert into public.purchase_order_lines (tenant_id, po_id, line_no, item_name, item_code, ordered_qty, unit_price_paise, line_total_paise) values ($1,$2,1,'Book','BK-R',10,100,1000) returning id`, [TA, po])).id;
    const grn = (await admin.one(`insert into public.goods_receipt_notes (tenant_id, grn_no, po_id, received_on, received_by) values ($1,'GRN-R',$2,current_date,$3) returning id`, [TA, po, U.admin])).id;
    const b = await admin.book({ copies: 0 });
    const req = await admin.call("library_acquisition_request_v1", admin.A(U.admin, { p_indent_id: ind, p_items: [{ book_id: b, indent_line_id: il, copies: 6 }] }));
    const item = (await admin.one(`select id from public.library_acquisition_items where request_id = $1`, [req.id])).id;
    const lines: string[] = [];
    for (let i = 0; i < 4; i++) lines.push((await admin.one(`insert into public.goods_receipt_lines (tenant_id, grn_id, po_line_id, received_qty, accepted_qty) values ($1,$2,$3,4,4) returning id`, [TA, grn, pol])).id);
    const rs = await settle(lines.map((gl, i) => fs[i]!.call("library_acquisition_receive_v1", fs[i]!.A(U.admin, { p_item_id: item, p_grn_line_id: gl, p_copies: 4 }))));
    expect(ok(rs), JSON.stringify(rsInfo(rs))).toBe(1);                                       // 4 fits, a second 4 would make 8 > 6
    expect((await admin.one(`select received_copies from public.library_acquisition_items where id = $1`, [item])).received_copies).toBe(4);
    expect(await admin.bookRow(b)).toMatchObject({ total_copies: 4, available_copies: 4 });
    // same line, ten connections
    const free = (await admin.one<{ id: string }>(`select id from public.goods_receipt_lines gl where grn_id = $1 and not exists (select 1 from public.library_acquisition_receipts r where r.goods_receipt_line_id = gl.id) limit 1`, [grn])).id;
    const same = await settle(fs.map((x) => x.call("library_acquisition_receive_v1", x.A(U.admin, { p_item_id: item, p_grn_line_id: free, p_copies: 2 }))));
    expect(ok(same), JSON.stringify(rsInfo(same))).toBeGreaterThanOrEqual(1);
    expect((await admin.one(`select count(*)::int n from public.library_acquisition_receipts where goods_receipt_line_id = $1`, [free])).n).toBe(1);
    const cp = await admin.copies(b); expect(new Set(cp.map((c: Row) => c.accession_no)).size).toBe(cp.length);
  });

  it("accession allocation under parallel growth never collides", async () => {
    const b = await admin.book({ copies: 2 });
    const rs = await settle(fs.map((x, i) => x.call("library_book_update_v1", x.A(U.admin, { p_book_id: b, p_patch: { total_copies: 4 + (i % 3) } }))));
    expect(ok(rs), JSON.stringify(rsInfo(rs))).toBe(N);
    const row = await admin.bookRow(b); const cp = await admin.copies(b);
    expect(new Set(cp.map((c: Row) => c.accession_no)).size).toBe(cp.length);
    expect(cp.filter((c: Row) => c.status !== "retired").length).toBe(row.total_copies);
    expect(row.available_copies).toBe(row.total_copies);
  });

  it("fine disputes and collection requests raced from many connections create one active row each", async () => {
    const b = await admin.book({ copies: 1 }); const l = await admin.issue(b, { student: S.s2 });
    await admin.one(`update public.library_loans set issued_on = current_date - 20, due_on = current_date - 10 where id = $1`, [l.id]); await admin.ret(l.id);
    const d = await settle(fs.map((x) => x.call("library_fine_dispute_open_v1", x.A(U.admin, { p_loan_id: l.id, p_reason: "racing dispute" }))));
    expect(ok(d), JSON.stringify(rsInfo(d))).toBe(N);
    expect((await admin.one(`select count(*)::int n from public.library_fine_disputes where loan_id = $1 and status = 'pending'`, [l.id])).n).toBe(1);
    const dsp = await admin.one(`select id from public.library_fine_disputes where loan_id = $1`, [l.id]);
    const r = await settle(fs.slice(0, 6).map((x, i) => i % 2 ? x.call("library_fine_dispute_resolve_v1", x.A(U.principal, { p_dispute_id: dsp.id, p_accept: true, p_note: "accepted" })) : x.call("library_fine_dispute_resolve_v1", x.A(U.principal2, { p_dispute_id: dsp.id, p_accept: true, p_note: "accepted" }))));
    expect(ok(r), JSON.stringify(rsInfo(r))).toBe(6);
    expect((await admin.one(`select count(*)::int n from public.library_fine_history where loan_id = $1 and action = 'fine.waived'`, [l.id])).n).toBe(1);
    // collection requests on a fresh fine
    const b2 = await admin.book({ copies: 1 }); const l2 = await admin.issue(b2, { student: S.s3 });
    await admin.one(`update public.library_loans set issued_on = current_date - 20, due_on = current_date - 10 where id = $1`, [l2.id]); await admin.ret(l2.id);
    const c = await settle(fs.map((x) => x.call("library_fine_collection_request_v1", x.A(U.accountant, { p_loan_id: l2.id, p_idempotency_key: admin.key("col") }))));
    expect(ok(c), JSON.stringify(rsInfo(c))).toBe(N);
    expect((await admin.one(`select count(*)::int n from public.library_fine_collections where loan_id = $1 and status in ('queued','claimed','requested')`, [l2.id])).n).toBe(1);
  });

  it("the per-borrower loan limit holds when one student is issued books from different connections", async () => {
    await admin.call("library_policy_update_v1", admin.A(U.principal, { p_patch: { student_max_active_loans: 2 } }));
    try {
      const books = await Promise.all(Array.from({ length: 6 }, () => admin.book({ copies: 1 })));
      const rs = await settle(books.map(async (b, i) => { const acc = (await fs[i]!.accessions(b))[0]!; return fs[i]!.issue(b, { student: kid(8), accession: acc }); }));
      expect(ok(rs), JSON.stringify(rsInfo(rs))).toBe(2);
      expect((await admin.one(`select count(*)::int n from public.library_loans where student_id = $1 and status = 'issued'`, [kid(8)])).n).toBe(2);
    } finally { await admin.call("library_policy_update_v1", admin.A(U.principal, { p_patch: { student_max_active_loans: 20 } })); }
  });

  /** a fine, a queued collection and the adapter switched on */
  async function queuedCollection(student: string) {
    const b = await admin.book({ copies: 1 }); const l = await admin.issue(b, { student });
    await admin.one(`update public.library_loans set issued_on = current_date - 20, due_on = current_date - 10 where id = $1`, [l.id]); await admin.ret(l.id);
    const c = await admin.call("library_fine_collection_request_v1", admin.A(U.accountant, { p_loan_id: l.id, p_idempotency_key: admin.key("col") }));
    return { loanId: l.id as string, c };
  }
  const fee = async (student: string, ref: string, amount = 5000) => (await admin.one(`insert into public.fee_collect_requests (tenant_id, student_id, reference, amount_paise, payable_paise, status, expires_at) values ($1,$2,$3,$4,$4,'open', now() + interval '1 day') returning id`, [TA, student, ref, amount])).id as string;

  it("fee handoff: ten simultaneous claims over four queued collections hand out each exactly once", async () => {
    await admin.setAdapter("fee_collection", "available");
    await admin.one(`update public.library_fine_collections set status = 'cancelled' where status in ('queued','claimed')`);
    const made = []; for (let i = 0; i < 4; i++) made.push(await queuedCollection(kid(i)));
    const rs = await settle(fs.map((x) => x.call("library_fine_collection_claim_v1", x.A(U.accountant))));
    expect(ok(rs), JSON.stringify(rsInfo(rs))).toBe(N);
    const items = rs.flatMap((r) => (r.status === "fulfilled" && (r.value as { item: { collection_id: string } | null }).item ? [(r.value as { item: { collection_id: string } }).item.collection_id] : []));
    expect(items.length).toBe(4); expect(new Set(items).size).toBe(4);
    expect(new Set(items)).toEqual(new Set(made.map((m) => m.c.id)));
    expect((await admin.one(`select count(*)::int n from public.library_fine_collections where id = any($1) and status = 'claimed' and claim_token is not null`, [made.map((m) => m.c.id)])).n).toBe(4);
  });

  it("fee handoff: simultaneous completions of one claim with the right request produce one link; unrelated requests are refused", async () => {
    const { c } = await queuedCollection(kid(5));
    const item = (await admin.call("library_fine_collection_claim_v1", admin.A(U.accountant))).item;
    expect(item.collection_id).toBe(c.id);
    const good = await fee(kid(5), c.correlation_ref); const other = await fee(kid(5), "LIBX-OTHER-" + Date.now());
    const rs = await settle(fs.map((x, i) => x.call("library_fine_collection_complete_v1", x.A(U.accountant, { p_collection_id: c.id, p_claim_token: item.claim_token, p_fee_request_id: i % 3 === 0 ? other : good }))));
    const wins = rs.filter((r) => r.status === "fulfilled" && (r.value as { fee_request_id: string }).fee_request_id === good).length;
    expect(wins, JSON.stringify(rsInfo(rs))).toBe(rs.filter((_, i) => i % 3 !== 0).length);     // every attempt with the exact request succeeds (replays included)
    expect(codes(rs).every((c2) => c2 === "P0409")).toBe(true);                                    // every attempt with the unrelated request is refused
    expect((await admin.one(`select status, fee_request_id from public.library_fine_collections where id = $1`, [c.id]))).toMatchObject({ status: "requested", fee_request_id: good });
  });

  it("fee handoff: a dispute racing a claim - a disputed fine is never left claimed or requested", async () => {
    for (let round = 0; round < 6; round++) {
      await admin.one(`update public.library_fine_collections set status = 'cancelled' where status in ('queued','claimed')`);
      const { loanId, c } = await queuedCollection(kid(6));
      const rs = await settle([fs[0]!.call("library_fine_collection_claim_v1", fs[0]!.A(U.accountant)), fs[1]!.call("library_fine_dispute_open_v1", fs[1]!.A(U.admin, { p_loan_id: loanId, p_reason: "disputed " + round }))]);
      expect(codes(rs).filter((x) => x !== "P0409"), JSON.stringify(rsInfo(rs))).toEqual([]);
      const row = await admin.one(`select status from public.library_fine_collections where id = $1`, [c.id]);
      expect(row.status, "a fine with a pending dispute must not stay claimable or claimed").toBe("cancelled");
      await admin.one(`update public.library_fine_disputes set status = 'superseded', resolved_by = $2, resolved_at = now() where loan_id = $1 and status = 'pending'`, [loanId, U.principal]);
      await admin.one(`update public.library_loans set fine_status = 'waived', fine_waived_by = $2, fine_waived_at = now(), fine_waiver_reason = 'test cleanup' where id = $1`, [loanId, U.principal]).catch(() => undefined);
    }
  });
});
