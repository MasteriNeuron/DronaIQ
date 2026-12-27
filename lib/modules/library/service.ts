import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertStaffStudents } from "@/lib/modules/campus-scope";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import {
  calculateOverdueFinePaise,
  exportOverdueLoansCsv,
  formatOpacBook,
  type OpacBookRow,
} from "./engine";
import { createLibraryCampusGate } from "./campus";
import { mapLibraryRpcError } from "./errors";
import {
  createBookSchema,
  createReservationSchema,
  issueLoanSchema,
  patchBookSchema,
  returnLoanSchema,
  waiveFineSchema,
} from "./schemas";
import { istToday } from "@/lib/admin/format";

/** One row of library_loans_v1 (the fields the legacy callers read). */
interface LoanRow { id: string; due_on: string; accession_no: string; borrower_type: string; student_id: string | null; staff_id: string | null; title?: string; author?: string; [k: string]: unknown }

export function createLibraryService(db: SupabaseClient) {
  const gate = createLibraryCampusGate(db);
  /** The library functions write their own audit rows but cannot see the request, so the IP hash goes in a companion row (dpdp_audit_logs is append-only). */
  async function companion(actor: CampusOpsActor, ipHash: string | undefined, action: string, resourceType: string, resourceId?: string) {
    if (!ipHash) return;
    try { await writeCampusAuditLog(db, { tenantId: actor.tenantId, actorUserId: actor.userId, actorRole: actor.role, action, resourceType, resourceId, ipHash, metadata: { companion: true } }); }
    catch { console.error("library companion audit row was not written", action); }
  }

  return {
    // -----------------------------------------------------------------------
    // OPAC Catalogue
    // -----------------------------------------------------------------------
    async searchBooks(
      actor: { tenantId: string; userId: string },
      filters: { q?: string; category?: string; limit?: number; offset?: number; campus_id?: string } = {},
    ) {
      // Search runs in the database (full text, ISBN, title, author) so it covers the whole catalogue, not a first page filtered in memory.
      const { data, error } = await db.rpc("library_search_v1", {
        p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_query: filters.q ?? null, p_category: filters.category ?? null,
        p_limit: filters.limit ?? 50, p_offset: filters.offset ?? 0, p_campus: filters.campus_id ?? null,
      });
      if (error) throw mapLibraryRpcError(error);
      return ((data ?? []) as OpacBookRow[]).map((b) => formatOpacBook(b));
    },

    /**
     * Books are created through a database function: it checks the person and the campus (Module 28) and writes the audit row. A person who works at
     * several campuses must say which one; a school-wide person may leave it empty for a school-level collection.
     */
    async createBook(actor: CampusOpsActor, input: unknown, ipHash?: string, campusId?: string | null) {
      const parsed = createBookSchema.parse(input);
      const campus = await gate.chooseCampus(actor, campusId ?? null);
      const { data, error } = await db.rpc("library_book_create_v1", {
        p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_campus: campus,
        p_data: { ...parsed, available_copies: parsed.available_copies ?? parsed.total_copies },
      });
      if (error) throw mapLibraryRpcError(error);
      await companion(actor, ipHash, "library.book.create", "library_books", (data as { id?: string } | null)?.id);
      return formatOpacBook(data as OpacBookRow);
    },

    async updateBook(actor: CampusOpsActor, bookId: string, input: unknown, ipHash?: string) {
      const parsed = patchBookSchema.parse(input);
      // Copy counts are derived from the physical copies: changing total_copies adds or retires copies, and available_copies cannot be edited.
      const patch = Object.fromEntries(Object.entries(parsed).filter(([, v]) => v !== undefined));
      const { data, error } = await db.rpc("library_book_update_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_book_id: bookId, p_patch: patch });
      if (error) throw mapLibraryRpcError(error);
      await companion(actor, ipHash, "library.book.update", "library_books", bookId);
      return formatOpacBook(data as OpacBookRow);
    },

    // -----------------------------------------------------------------------
    // Circulation (Issue, Return, Waive Fine, Overdue CSV)
    // -----------------------------------------------------------------------
    async listLoans(
      actor: CampusOpsActor,
      filters: { status?: string; overdue_only?: boolean } = {},
    ) {
      // One database function decides which loans this person may see (office: their campuses; teacher: their own; student and parent: their own and their children's).
      const { data, error } = await db.rpc("library_loans_v1", {
        p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_status: filters.status ?? null, p_overdue: filters.overdue_only ?? false,
        p_q: null, p_campus: null, p_book_id: null, p_limit: 200, p_offset: 0,
      });
      if (error) throw mapLibraryRpcError(error);
      const items = ((data ?? {}) as { items?: LoanRow[] }).items ?? [];
      return items.map((l) => ({ ...l, library_books: { title: l.title, author: l.author } }));
    },

    async exportOverdueCsv(actor: CampusOpsActor, finePerDayPaise = 500): Promise<string> {
      const loans = await this.listLoans(actor, { overdue_only: true });
      const today = istToday();

      const rows = loans.map((l) => {
        const book = (l.library_books as { title?: string } | null) ?? {};
        const fine = calculateOverdueFinePaise({
          dueOn: l.due_on as string,
          returnedOn: today,
          finePerDayPaise,
        });
        return {
          loan_id: l.id as string,
          accession_no: l.accession_no as string,
          book_title: book.title ?? "Unknown",
          borrower_type: l.borrower_type as string,
          borrower_ref: (l.student_id ?? l.staff_id ?? "") as string,
          due_on: l.due_on as string,
          days_overdue: fine.days_late_raw,
          estimated_fine_paise: fine.fine_paise,
        };
      });

      return exportOverdueLoansCsv(rows);
    },

    async issueLoan(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = issueLoanSchema.parse(input);
      // Eligibility (copy state, borrower limits from the school policy, reference-only, active student) is decided inside the transaction.
      const { data, error } = await db.rpc("library_issue_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_book_id: parsed.book_id,
        p_borrower_type: parsed.borrower_type,
        p_student_id: parsed.student_id ?? null,
        p_staff_id: parsed.staff_id ?? null,
        p_accession_no: parsed.accession_no ?? null,
        p_due_on: parsed.due_on,
        p_idempotency_key: parsed.idempotency_key ?? randomUUID(),
        p_reservation_id: parsed.reservation_id ?? null,
        p_max_active_loans: parsed.max_active_loans ?? null,
      });
      if (error) {
        const e = mapLibraryRpcError(error);
        // keep the code existing clients already handle for a refused loan
        if (e.status === 409 && error.code === "P0409") throw new ApiError(409, "loan_not_eligible", error.message ?? undefined);
        throw e;
      }
      await companion(actor, ipHash, "library.loan.issue", "library_loans", (data as { id?: string } | null)?.id);
      return data;
    },

    async returnLoan(actor: CampusOpsActor, loanId: string, input: unknown, ipHash?: string) {
      const parsed = returnLoanSchema.parse(input ?? {});
      const { data, error } = await db.rpc("library_return_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_loan_id: loanId,
        p_return_status: parsed.return_status,
        p_return_date: parsed.return_date ?? null,
        p_fine_per_day_paise: parsed.fine_per_day_paise ?? null,
        p_grace_days: parsed.grace_days ?? null,
        p_max_fine_paise: parsed.max_fine_paise ?? null,
        // an explicit max_fine_paise (including null = no cap) overrides the school policy, as the legacy API did
        p_override_max_fine: parsed.max_fine_paise !== undefined,
        p_replacement_charge_paise: parsed.replacement_charge_paise ?? null,
      });
      if (error) {
        const e = mapLibraryRpcError(error);
        if (error.code === "P0409") throw new ApiError(409, "invalid_transition", error.message ?? undefined);
        throw e;
      }
      await companion(actor, ipHash, "library.loan.return", "library_loans", loanId);
      return data;
    },

    async waiveFine(actor: CampusOpsActor, loanId: string, input: unknown, ipHash?: string) {
      const parsed = waiveFineSchema.parse(input);
      const { data, error } = await db.rpc("library_fine_waive_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_loan_id: loanId, p_reason: parsed.fine_waiver_reason });
      if (error) {
        if (error.code === "P0409") throw new ApiError(409, "invalid_transition", error.message ?? undefined);
        throw mapLibraryRpcError(error);
      }
      await companion(actor, ipHash, "library.fine.waive", "library_loans", loanId);
      return data;
    },

    // -----------------------------------------------------------------------
    // Reservations
    // -----------------------------------------------------------------------
    async listReservations(actor: CampusOpsActor, filters: { book_id?: string; status?: string } = {}) {
      const { data, error } = await db.rpc("library_reservations_v1", {
        p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_status: filters.status ?? null, p_book_id: filters.book_id ?? null, p_campus: null, p_limit: 200, p_offset: 0,
      });
      if (error) throw mapLibraryRpcError(error);
      return ((data ?? {}) as { items?: Array<Record<string, unknown>> }).items ?? [];
    },

    async createReservation(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createReservationSchema.parse(input);
      await assertStaffStudents(db, actor, parsed);
      const { data, error } = await db.rpc("library_reservation_create_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_book_id: parsed.book_id,
        p_borrower_type: parsed.borrower_type,
        p_student_id: parsed.student_id ?? null,
        p_staff_id: parsed.staff_id ?? null,
        p_expires_on: parsed.expires_on ?? null,
        p_idempotency_key: parsed.idempotency_key ?? randomUUID(),
      });
      if (error) {
        if (error.code === "42501") throw new ApiError(403, "forbidden", "You can only reserve books for yourself or your own child");
        if (error.code === "23503") throw new ApiError(422, "invalid_reference");
        throw mapLibraryRpcError(error);
      }
      await companion(actor, ipHash, "library.reservation.create", "library_reservations", (data as { id?: string } | null)?.id);
      return data;
    },

    async cancelReservation(actor: CampusOpsActor, reservationId: string, ipHash?: string) {
      const { data, error } = await db.rpc("library_reservation_cancel_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_reservation_id: reservationId });
      if (error) {
        // a reservation that is not yours looks exactly like one that does not exist
        if (error.code === "42501" || error.code === "P0409") throw new ApiError(404, "not_found");
        throw mapLibraryRpcError(error);
      }
      await companion(actor, ipHash, "library.reservation.cancel", "library_reservations", reservationId);
      return data;
    },
  };
}
