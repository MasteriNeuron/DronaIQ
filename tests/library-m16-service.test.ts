import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createLibraryService } from "@/lib/modules/library/service";
import { createLibraryWorkflows } from "@/lib/modules/library/workflows";
import { mapLibraryRpcError } from "@/lib/modules/library/errors";
import { formatOpacBook } from "@/lib/modules/library/engine";
import { returnLoanSchema, issueLoanSchema } from "@/lib/modules/library/schemas";
import type { CampusOpsActor } from "@/lib/modules/campus-ops/shared";

const T = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const actor = (role: CampusOpsActor["role"], n = 900): CampusOpsActor => ({ tenantId: T, userId: id(n), role });
const admin = actor("admin_staff", 901), principal = actor("principal", 902), parent = actor("parent", 904), student = actor("student", 906);

type Reply = { data?: unknown; error?: { code?: string; message?: string } | null };
/** A stand-in client: every rpc is recorded and answered from `replies`; table reads return the configured rows. */
function mockDb(replies: Record<string, Reply> = {}, tables: Record<string, unknown[]> = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const chain = (rows: unknown[]) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "lt", "order", "limit"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: rows[0] ?? null, error: null });
    q.then = (res: (v: unknown) => unknown) => res({ data: rows, error: null });
    return q;
  };
  const db = {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return { data: null, error: null, ...(replies[fn] ?? {}) }; }),
    from: vi.fn((t: string) => chain(tables[t] ?? [])),
  } as unknown as SupabaseClient;
  return { db, calls };
}

describe("mapLibraryRpcError", () => {
  it.each([
    ["P0404", 404, "not_found"], ["P0409", 409, "conflict"], ["23505", 409, "conflict"], ["42501", 403, "forbidden"], ["P0503", 503, "dependency_unavailable"],
    ["22023", 422, "invalid_value"], ["22P02", 422, "invalid_value"], ["23503", 422, "invalid_reference"], ["23514", 422, "invalid_value"],
    ["40P01", 409, "concurrent_update"], ["40001", 409, "concurrent_update"], ["XX000", 500, "server_error"], [undefined, 500, "server_error"],
  ])("%s -> %i %s", (code, status, name) => {
    expect(mapLibraryRpcError({ code, message: "x" })).toMatchObject({ status, code: name });
  });
  it("never leaks the database message of an unexpected failure", () => {
    expect(mapLibraryRpcError({ code: "XX000", message: "relation secret_table does not exist" }).message).toBe("server_error");
  });
});

describe("library service: existing API behaviour is preserved", () => {
  it("issueLoan calls the v1 function with the actor, a generated idempotency key, and keeps the loan_not_eligible code", async () => {
    const ok = mockDb({ library_issue_v1: { data: { id: id(1), status: "issued" } } });
    const r = await createLibraryService(ok.db).issueLoan(admin, { book_id: id(2), borrower_type: "student", student_id: id(3), accession_no: "ACC-1", due_on: "2030-01-10" });
    expect(r).toMatchObject({ status: "issued" });
    expect(ok.calls[0]!.args).toMatchObject({ p_tenant_id: T, p_actor_id: admin.userId, p_accession_no: "ACC-1", p_max_active_loans: null });
    expect(String(ok.calls[0]!.args.p_idempotency_key).length).toBeGreaterThan(10);
    const bad = mockDb({ library_issue_v1: { error: { code: "P0409", message: "requested copy is unavailable" } } });
    await expect(createLibraryService(bad.db).issueLoan(admin, { book_id: id(2), borrower_type: "student", student_id: id(3), accession_no: "ACC-1", due_on: "2030-01-10" })).rejects.toMatchObject({ status: 409, code: "loan_not_eligible" });
  });
  it("issueLoan forwards a caller's idempotency key and an explicit loan limit, and accepts a reservation instead of an accession", async () => {
    const m = mockDb();
    await createLibraryService(m.db).issueLoan(admin, { book_id: id(2), borrower_type: "staff", staff_id: id(4), reservation_id: id(9), due_on: "2030-01-10", max_active_loans: 2, idempotency_key: "retry-1" });
    expect(m.calls[0]!.args).toMatchObject({ p_idempotency_key: "retry-1", p_max_active_loans: 2, p_reservation_id: id(9), p_accession_no: null });
    expect(() => issueLoanSchema.parse({ book_id: id(2), borrower_type: "staff", staff_id: id(4), due_on: "2030-01-10" })).toThrow();
  });
  it("returnLoan: absent fine settings fall back to the policy; an explicit cap (even null) overrides it", async () => {
    const a = mockDb(); await createLibraryService(a.db).returnLoan(admin, id(5), {});
    expect(a.calls[0]!.args).toMatchObject({ p_fine_per_day_paise: null, p_grace_days: null, p_max_fine_paise: null, p_override_max_fine: false });
    const b = mockDb(); await createLibraryService(b.db).returnLoan(admin, id(5), { fine_per_day_paise: 200, grace_days: 2, max_fine_paise: 500 });
    expect(b.calls[0]!.args).toMatchObject({ p_fine_per_day_paise: 200, p_grace_days: 2, p_max_fine_paise: 500, p_override_max_fine: true });
    const c = mockDb(); await createLibraryService(c.db).returnLoan(admin, id(5), { max_fine_paise: null });
    expect(c.calls[0]!.args).toMatchObject({ p_max_fine_paise: null, p_override_max_fine: true });
    expect(returnLoanSchema.parse({}).return_status).toBe("returned");
  });
  it("returnLoan maps a closed loan to invalid_transition and keeps other codes mapped (no more blanket 500)", async () => {
    const closed = mockDb({ library_return_v1: { error: { code: "P0409", message: "loan is already closed" } } });
    await expect(createLibraryService(closed.db).returnLoan(admin, id(5), {})).rejects.toMatchObject({ status: 409, code: "invalid_transition" });
    for (const [code, status] of [["42501", 403], ["P0503", 503], ["22P02", 422], ["40P01", 409]] as const) {
      const m = mockDb({ library_return_v1: { error: { code, message: "x" } } });
      await expect(createLibraryService(m.db).returnLoan(admin, id(5), {})).rejects.toMatchObject({ status });
    }
  });
  it("waiveFine goes through the fine-history function instead of updating the table", async () => {
    const m = mockDb({ library_fine_waive_v1: { data: { fine_status: "waived" } } });
    await createLibraryService(m.db).waiveFine(principal, id(5), { fine_waiver_reason: "Hardship" });
    expect(m.calls.map((c) => c.fn)).toEqual(["library_fine_waive_v1"]);
    expect(m.db.from).not.toHaveBeenCalled();
    const bad = mockDb({ library_fine_waive_v1: { error: { code: "P0409", message: "only a pending fine can be waived" } } });
    await expect(createLibraryService(bad.db).waiveFine(principal, id(5), { fine_waiver_reason: "Hardship" })).rejects.toMatchObject({ status: 409, code: "invalid_transition" });
  });
  it("updateBook sends a typed patch to the function; direct available_copies edits are refused by the database", async () => {
    const m = mockDb({ library_book_update_v1: { data: { id: id(2), title: "T", author: "A", total_copies: 3, available_copies: 3, category: "fiction", is_reference_only: false } } });
    await createLibraryService(m.db).updateBook(admin, id(2), { title: "T", total_copies: 3 });
    expect(m.calls[0]).toMatchObject({ fn: "library_book_update_v1", args: { p_patch: { title: "T", total_copies: 3 } } });
    const bad = mockDb({ library_book_update_v1: { error: { code: "22023", message: "available copies are managed by copy and stocktake workflows" } } });
    await expect(createLibraryService(bad.db).updateBook(admin, id(2), { available_copies: 1 })).rejects.toMatchObject({ status: 422 });
  });
  it("reservations: create and cancel use the transactional functions; a stranger's cancel looks like not found; a parent create is a 403", async () => {
    const m = mockDb({ library_reservation_create_v1: { data: { id: id(7), status: "queued" } } });
    expect(await createLibraryService(m.db).createReservation(student, { book_id: id(2), borrower_type: "student", student_id: id(3) })).toMatchObject({ status: "queued" });
    expect(m.calls[0]!.fn).toBe("library_reservation_create_v1");
    const denied = mockDb({ library_reservation_create_v1: { error: { code: "42501", message: "outside scope" } } });
    await expect(createLibraryService(denied.db).createReservation(parent, { book_id: id(2), borrower_type: "student", student_id: id(3) })).rejects.toMatchObject({ status: 403, code: "forbidden" });
    const cancel = mockDb({ library_reservation_cancel_v1: { error: { code: "42501", message: "outside scope" } } });
    await expect(createLibraryService(cancel.db).cancelReservation(parent, id(7))).rejects.toMatchObject({ status: 404, code: "not_found" });
  });
  it("loans and reservations come from the database's own role-aware functions (the service reads no guardian table)", async () => {
    const none = mockDb({ library_loans_v1: { data: { items: [], total: 0 } } });
    expect(await createLibraryService(none.db).listLoans(parent)).toEqual([]);
    const some = mockDb({ library_loans_v1: { data: { items: [{ id: id(1), title: "T", author: "A", due_on: "2026-01-01", accession_no: "a1", borrower_type: "student", student_id: id(3), staff_id: null }], total: 1 } } });
    const loans = await createLibraryService(some.db).listLoans(parent);
    expect(loans).toHaveLength(1);
    expect(loans[0]).toMatchObject({ id: id(1), library_books: { title: "T", author: "A" } });
    const tables = (some.db.from as unknown as { mock: { calls: string[][] } }).mock.calls.map((c) => c[0]);
    expect(tables).not.toContain("student_guardians"); expect(tables).not.toContain("guardians");
    expect(none.calls[0]).toMatchObject({ fn: "library_loans_v1", args: { p_actor_id: parent.userId } });
    const res = mockDb({ library_reservations_v1: { data: { items: [], total: 0 } } });
    expect(await createLibraryService(res.db).listReservations(parent)).toEqual([]);
    expect(res.calls[0]).toMatchObject({ fn: "library_reservations_v1" });
  });
});

describe("library workflows service", () => {
  it("validates input before calling the database", async () => {
    const m = mockDb(); const w = createLibraryWorkflows(m.db);
    await expect(async () => w.updatePolicy(principal, {})).rejects.toThrow();
    await expect(async () => w.updatePolicy(principal, { loan_period_days: 9999 })).rejects.toThrow();
    await expect(async () => w.updatePolicy(principal, { bogus: 1 })).rejects.toThrow();
    await expect(async () => w.openDispute(admin, id(1), { reason: "x" })).rejects.toThrow();
    await expect(async () => w.receiveAcquisition(admin, id(1), { goods_receipt_line_id: id(2), copies: 2, accession_numbers: ["a"] })).rejects.toThrow();
    await expect(async () => w.stocktake(admin, id(1), { observed_accessions: ["a", "a"] })).rejects.toThrow();
    await expect(async () => w.setAdapter(principal, "storage", { status: "available", contract_version: "2" })).rejects.toThrow();
    expect(m.calls).toEqual([]);
  });
  it("maps each workflow to its function with the verified actor, never a body-supplied identity", async () => {
    const m = mockDb(); const w = createLibraryWorkflows(m.db);
    await w.openDispute(student, id(1), { reason: "Returned on time" });
    await w.resolveDispute(principal, id(2), { accept: true, note: "verified" });
    await w.requestCollection(admin, id(1), "key-1");
    await w.completeCollection(admin, id(3), { fee_request_id: id(4), claim_token: id(13) });
    await w.noDues(admin, id(5));
    await w.accessDigital(student, id(6)).catch(() => undefined);   // the mock returns no storage key, so access fails closed
    await w.requestAcquisition(admin, { indent_id: id(7), items: [{ book_id: id(8), indent_line_id: id(9), copies: 2 }] });
    await w.receiveAcquisition(admin, id(10), { goods_receipt_line_id: id(11), copies: 2 });
    await w.renewLoan(student, id(12), "renew-1");
    expect(m.calls.map((c) => c.fn)).toEqual(["library_fine_dispute_open_v1", "library_fine_dispute_resolve_v1", "library_fine_collection_request_v1", "library_fine_collection_complete_v1",
      "library_no_dues_v1", "library_digital_access_v1", "library_acquisition_request_v1", "library_acquisition_receive_v1", "library_renew_v1"]);
    for (const c of m.calls) expect(c.args.p_tenant_id).toBe(T);
    expect(m.calls[0]!.args.p_actor_id).toBe(student.userId);
    expect(m.calls[2]!.args.p_idempotency_key).toBe("key-1");
    expect(m.calls[8]!.args.p_idempotency_key).toBe("renew-1");
  });
  it("surfaces an unavailable adapter as 503 and a denied actor as 403", async () => {
    const m = mockDb({ library_fine_collection_complete_v1: { error: { code: "P0503", message: "fee collection adapter is unavailable" } }, library_policy_update_v1: { error: { code: "42501", message: "x" } } });
    const w = createLibraryWorkflows(m.db);
    await expect(async () => w.completeCollection(admin, id(3), { fee_request_id: id(4), claim_token: id(13) })).rejects.toMatchObject({ status: 503, code: "dependency_unavailable" });
    await expect(async () => w.updatePolicy(admin, { max_renewals: 2 })).rejects.toMatchObject({ status: 403 });
  });
});

describe("final remediation: digital access, error text and IP-hash audit", () => {
  const KEY = "tenant-a/ebooks/synthetic.pdf";
  it("returns a short-lived signed URL and never the storage key", async () => {
    const m = mockDb({ library_digital_access_v1: { data: { book_id: id(6), license_id: id(7), storage_key: KEY, storage_adapter: "available" } } });
    const sign = vi.fn(async (k: string, ttl: number) => `https://signed.example/${encodeURIComponent(k)}?ttl=${ttl}`);
    const out = await createLibraryWorkflows(m.db, { signUrl: sign }).accessDigital(student, id(6));
    expect(sign).toHaveBeenCalledWith(KEY, 120);
    expect(out).toMatchObject({ book_id: id(6), license_id: id(7), expires_in: 120 });
    expect(JSON.stringify(out)).not.toContain("storage_key"); expect(Object.keys(out)).toEqual(["book_id", "license_id", "url", "expires_in"]);
  });
  it("fails closed with 503 when signing is unavailable, throws, or no storage key exists", async () => {
    const ok = { library_digital_access_v1: { data: { book_id: id(6), license_id: id(7), storage_key: KEY } } };
    for (const signUrl of [async () => null, async () => { throw new Error("boom"); }]) {
      await expect(createLibraryWorkflows(mockDb(ok).db, { signUrl }).accessDigital(student, id(6))).rejects.toMatchObject({ status: 503, code: "dependency_unavailable" });
    }
    await expect(createLibraryWorkflows(mockDb({ library_digital_access_v1: { data: { book_id: id(6), license_id: id(7), storage_key: null } } }).db, { signUrl: async () => "x" }).accessDigital(student, id(6))).rejects.toMatchObject({ status: 503 });
    delete process.env.LIBRARY_STORAGE_BUCKET;
    await expect(createLibraryWorkflows(mockDb(ok).db).accessDigital(student, id(6))).rejects.toMatchObject({ status: 503 });   // default signer without a bucket
  });
  it("the catalogue formatter drops the storage key and the counter, and reports only whether a digital resource exists", () => {
    const row = { id: id(1), title: "T", author: "A", isbn: null, category: "digital", language: "en", shelf_location: null, total_copies: 0, available_copies: 0, is_reference_only: false, digital_storage_key: KEY, next_copy_seq: 9 };
    const out = formatOpacBook(row) as Record<string, unknown>;
    expect(out).not.toHaveProperty("digital_storage_key"); expect(out).not.toHaveProperty("next_copy_seq"); expect(out.has_digital_resource).toBe(true);
    expect(JSON.stringify(out)).not.toContain(KEY);
    expect(formatOpacBook({ ...row, digital_storage_key: null }).has_digital_resource).toBe(false);
  });
  it("does not pass PostgreSQL constraint or cast text to the caller, but keeps the library's own messages", () => {
    const leak = 'duplicate key value violates unique constraint "library_books_isbn_key" Key (isbn)=(978) already exists';
    for (const code of ["23505", "23503", "23514", "22P02", "22007", "22008"]) expect(JSON.stringify(mapLibraryRpcError({ code, message: leak }))).not.toContain("isbn");
    expect(mapLibraryRpcError({ code: "P0409", message: "no copy is available" }).message).toBe("no copy is available");
  });
  it("writes a companion audit row with the IP hash after a write, none after a read, and none when the call fails", async () => {
    const inserts: Record<string, unknown>[] = [];
    const m = mockDb({ library_fine_waive_v1: { data: { ok: 1 } }, library_policy_update_v1: { error: { code: "42501", message: "x" } } });
    (m.db as unknown as { from: unknown }).from = vi.fn(() => ({ insert: async (r: Record<string, unknown>) => { inserts.push(r); return { error: null }; } }));
    const w = createLibraryWorkflows(m.db, { ipHash: "ab".repeat(32) });
    await w.openDispute(student, id(1), { reason: "Returned on time" });
    await w.noDues(admin, id(5)); await w.getPolicy(admin);
    await expect(async () => w.updatePolicy(admin, { max_renewals: 2 })).rejects.toMatchObject({ status: 403 });
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({ ip_hash: "ab".repeat(32), tenant_id: T, actor_user_id: student.userId, action: "library.rpc.fine_dispute_open", metadata: { rpc: "library_fine_dispute_open_v1", companion: true } });
  });
});
