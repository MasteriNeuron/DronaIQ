import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { S, TA, U, lib, seedLib, type Exec } from "./lib-fixture";

/**
 * Lock-order regression for Module 16 (real PostgreSQL, separate connections).
 * The original defect: cancelling a reservation locked the reservation first and the book second, while issuing from the same reservation
 * locked the book first and the reservation second. Racing the two deadlocked (SQLSTATE 40P01).
 *
 * The first test runs the race against the committed functions and requires zero deadlocks and a consistent end state.
 * The second test is a negative control: in a second database it re-creates the cancel function with the ORIGINAL order (plus a short pause between
 * the two locks so the race is reproducible) and requires the same race to deadlock. That proves the first test is able to fail.
 */
const MIG = join(process.cwd(), "supabase", "migrations");
const code = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? ((r.reason as { code?: string }).code ?? String(r.reason)) : null);

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); await seedLib(first);
  const admin = lib(first);
  const workers = [lib(await mk()), lib(await mk()), lib(await mk())];
  return { real, admin, workers, first };
}

/** One race: issue-from-reservation vs cancel vs expiry, all on the same ready-for-pickup reservation. */
async function race(w: Awaited<ReturnType<typeof world>>, i: number, cancelFirst = false) {
  const { admin, workers, first } = w;
  const b = await admin.book({ copies: 1 });
  const loan = await admin.issue(b, { student: S.s1 });
  await admin.call("library_reservation_create_v1", admin.A(U.admin, { p_book_id: b, p_borrower_type: "student", p_student_id: S.s2, p_staff_id: null, p_expires_on: null, p_idempotency_key: admin.key("rsv") }));
  await admin.ret(loan.id);                                                     // promotes the waiting reservation: ready_for_pickup with a held copy
  const res = (await first.q<{ id: string; accession_no: string }>(`select r.id, c.accession_no from public.library_reservations r join public.library_copies c on c.id = r.copy_id where r.book_id = $1 and r.status = 'ready_for_pickup'`, [b]))[0]!;
  await first.q(`update public.library_reservations set expires_on = current_date - 1 where id = $1`, [res.id]);
  const [a, c, e] = workers;
  const issue = () => a!.issue(b, { student: S.s2, accession: res.accession_no, reservation: res.id });
  const cancel = () => c!.call("library_reservation_cancel_v1", c!.A(U.admin, { p_reservation_id: res.id }));
  const expire = () => e!.call("library_expire_reservations_v1", { p_tenant_id: TA });
  let rs: PromiseSettledResult<unknown>[];
  if (cancelFirst) {
    // Force the interleaving instead of hoping for it: start the cancel, wait until it is inside its pause (first lock held), then issue.
    const cancelled = Promise.allSettled([cancel()]);
    for (let n = 0; ; n++) {
      if ((await first.q(`select 1 from pg_stat_activity where datname = current_database() and wait_event = 'PgSleep'`)).length > 0) break;
      if (n > 500) throw new Error("the cancel never reached its pause");
      await new Promise((r) => setTimeout(r, 10));
    }
    rs = [...(await Promise.allSettled([issue()])), ...(await cancelled)];
  } else {
    rs = await Promise.allSettled([issue(), cancel(), expire()]);
  }
  const state = (await first.q<{ status: string }>(`select status from public.library_reservations where id = $1`, [res.id]))[0]!.status;
  const book = (await first.q<{ available_copies: number; total_copies: number }>(`select available_copies, total_copies from public.library_books where id = $1`, [b]))[0]!;
  const avail = (await first.q<{ n: number }>(`select count(*)::int n from public.library_copies where book_id = $1 and status = 'available'`, [b]))[0]!.n;
  const open = (await first.q<{ n: number }>(`select count(*)::int n from public.library_loans where book_id = $1 and status = 'issued'`, [b]))[0]!.n;
  return { i, codes: rs.map(code), state, book, avail, open };
}

describe.skipIf(!pgEnabled)("Module 16 lock-order regression (real PostgreSQL)", () => {
  const worlds: Awaited<ReturnType<typeof world>>[] = [];
  afterAll(async () => { for (const w of worlds) await w.real.drop().catch(() => undefined); }, 120_000);
  const ROUNDS = 30;

  it("issue from a reservation racing cancel and expiry: no deadlock, and the book, copies, reservation and loan always agree", async () => {
    const w = await world(); worlds.push(w);
    const results = [];
    for (let i = 0; i < ROUNDS; i++) results.push(await race(w, i));
    expect(results.flatMap((r) => r.codes).filter((c) => c === "40P01"), "deadlocks").toEqual([]);
    for (const r of results) {
      expect(r.codes.filter((c) => c !== null && c !== "P0409" && c !== "P0404"), JSON.stringify(r)).toEqual([]);
      expect(["fulfilled", "cancelled", "expired"], JSON.stringify(r)).toContain(r.state);
      expect(r.book.available_copies, JSON.stringify(r)).toBe(r.avail);                 // counter equals the real copy state
      if (r.state === "fulfilled") { expect(r.open).toBe(1); expect(r.avail).toBe(0); }
      else { expect(r.open).toBe(0); expect(r.avail).toBe(1); }                          // a cancelled or expired reservation frees its copy exactly once
    }
  }, 300_000);

  it("negative control: with the original lock order restored the same race deadlocks", async () => {
    const w = await world(); worlds.push(w);
    const sql = readFileSync(join(MIG, "20261219016001_library_management_completion.sql"), "utf8").replace(/\r\n/g, "\n");
    const start = sql.indexOf("create function public.library_reservation_cancel_v1");
    const end = sql.indexOf("end $$;", start) + "end $$;".length;
    let fn = sql.slice(start, end);
    const bookLock = fn.split("\n").find((l) => l.includes("-- lock 1: book (same order as issue)"))!;
    const resLock = fn.split("\n").find((l) => l.includes("-- lock 3: reservation"))!;
    expect(bookLock && resLock, "the committed function no longer has the expected lock lines").toBeTruthy();
    // original order: reservation first, then (after a pause that makes the race reproducible) the book
    fn = fn.replace(bookLock, () => `  perform pg_sleep(0);`).replace(resLock, () => `  select * into v_res from public.library_reservations where tenant_id = p_tenant_id and id = p_reservation_id for update;\n  perform pg_sleep(1.0);\n  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;`);
    await w.first.q(fn.replace("create function", "create or replace function"));
    let deadlocks = 0;
    for (let i = 0; i < ROUNDS && deadlocks === 0; i++) deadlocks += (await race(w, i, true)).codes.filter((c) => c === "40P01").length;
    expect(deadlocks, "the old lock order must be caught by this test").toBeGreaterThan(0);
  }, 300_000);
});
