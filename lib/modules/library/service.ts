import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import {
  calculateOverdueFinePaise,
  exportOverdueLoansCsv,
  formatOpacBook,
  type OpacBookRow,
} from "./engine";
import { mapLibraryRpcError } from "./errors";
import {
  createBookSchema,
  createReservationSchema,
  issueLoanSchema,
  patchBookSchema,
  returnLoanSchema,
  waiveFineSchema,
} from "./schemas";

const LIBRARY_OFFICE_ROLES = new Set(["super_admin", "principal", "admin_staff", "accountant"]);

export function createLibraryService(db: SupabaseClient) {
  async function resolveStaffIdForUser(tenantId: string, userId: string): Promise<string | null> {
    const { data } = await db
      .from("staff_profiles")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .maybeSingle();
    return (data?.id as string | undefined) ?? null;
  }


  /**
   * Which borrower records this caller may act for. A parent's children come from the database's verified guardian check
   * (active parent, linked guardian record AND the Module 4 access contract); a bare family link is never enough.
   */
  async function ownBorrowerIds(actor: CampusOpsActor): Promise<{ studentIds: string[]; staffId: string | null }> {
    const { data, error } = await db.rpc("library_my_borrowers_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId });
    if (error) throw mapLibraryRpcError(error);
    const r = (data ?? {}) as { student_ids?: string[]; staff_id?: string | null };
    return { studentIds: r.student_ids ?? [], staffId: r.staff_id ?? null };
  }

  return {
    // -----------------------------------------------------------------------
    // OPAC Catalogue
    // -----------------------------------------------------------------------
    async searchBooks(
      tenantId: string,
      filters: { q?: string; category?: string } = {},
    ) {
      let query = db
        .from("library_books")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("title", { ascending: true })
        .limit(200);

      if (filters.category) query = query.eq("category", filters.category);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");

      let rows = (data ?? []) as OpacBookRow[];
      if (filters.q) {
        const needle = filters.q.trim().toLowerCase();
        rows = rows.filter(
          (b) =>
            b.title.toLowerCase().includes(needle) ||
            b.author.toLowerCase().includes(needle) ||
            (b.isbn ?? "").toLowerCase().includes(needle),
        );
      }

      return rows.map((b) => formatOpacBook(b));
    },

    async createBook(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createBookSchema.parse(input);
      const available = parsed.available_copies ?? parsed.total_copies;

      const { data, error } = await db
        .from("library_books")
        .insert({
          tenant_id: actor.tenantId,
          isbn: parsed.isbn ?? null,
          accession_prefix: parsed.accession_prefix ?? null,
          title: parsed.title,
          author: parsed.author,
          publisher: parsed.publisher ?? null,
          category: parsed.category,
          language: parsed.language,
          shelf_location: parsed.shelf_location ?? null,
          total_copies: parsed.total_copies,
          available_copies: available,
          is_reference_only: parsed.is_reference_only,
          digital_storage_key: parsed.digital_storage_key ?? null,
        })
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "library.book.created",
        resourceType: "library_books",
        resourceId: data.id as string,
        ipHash,
      });

      return formatOpacBook(data as OpacBookRow);
    },

    async updateBook(actor: CampusOpsActor, bookId: string, input: unknown, _ipHash?: string) {

      const parsed = patchBookSchema.parse(input);
      // Copy counts are derived from the physical copies: changing total_copies adds or retires copies, and available_copies cannot be edited.
      void _ipHash;
      const patch = Object.fromEntries(Object.entries(parsed).filter(([, v]) => v !== undefined));
      const { data, error } = await db.rpc("library_book_update_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_book_id: bookId, p_patch: patch });
      if (error) throw mapLibraryRpcError(error);
      return formatOpacBook(data as OpacBookRow);
    },

    // -----------------------------------------------------------------------
    // Circulation (Issue, Return, Waive Fine, Overdue CSV)
    // -----------------------------------------------------------------------
    async listLoans(
      actor: CampusOpsActor,
      filters: { status?: string; overdue_only?: boolean } = {},
    ) {
      let query = db
        .from("library_loans")
        .select("*, library_books(title, author)")
        .eq("tenant_id", actor.tenantId)
        .order("due_on", { ascending: true })
        .limit(200);

      if (!LIBRARY_OFFICE_ROLES.has(actor.role)) {
        if (actor.role === "teacher") {
          const staffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
          if (!staffId) return [];
          query = query.eq("staff_id", staffId);
        } else if (actor.role === "parent" || actor.role === "student") {
          const own = await ownBorrowerIds(actor);
          if (own.studentIds.length === 0) return [];
          query = query.in("student_id", own.studentIds);
        } else {
          throw new ApiError(403, "forbidden");
        }
      }

      if (filters.status) query = query.eq("status", filters.status);
      if (filters.overdue_only) {
        const today = new Date().toISOString().slice(0, 10);
        query = query.eq("status", "issued").lt("due_on", today);
      }

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async exportOverdueCsv(actor: CampusOpsActor, finePerDayPaise = 500): Promise<string> {
      const loans = await this.listLoans(actor, { overdue_only: true });
      const today = new Date().toISOString().slice(0, 10);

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

    async issueLoan(actor: CampusOpsActor, input: unknown) {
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
      return data;
    },

    async returnLoan(actor: CampusOpsActor, loanId: string, input: unknown) {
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
      return data;
    },

    async waiveFine(actor: CampusOpsActor, loanId: string, input: unknown, _ipHash?: string) {
      void _ipHash;
      const parsed = waiveFineSchema.parse(input);
      const { data, error } = await db.rpc("library_fine_waive_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_loan_id: loanId, p_reason: parsed.fine_waiver_reason });
      if (error) {
        if (error.code === "P0409") throw new ApiError(409, "invalid_transition", error.message ?? undefined);
        throw mapLibraryRpcError(error);
      }
      return data;
    },

    // -----------------------------------------------------------------------
    // Reservations
    // -----------------------------------------------------------------------
    async listReservations(actor: CampusOpsActor, filters: { book_id?: string; status?: string } = {}) {
      let query = db
        .from("library_reservations")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .order("reserved_at", { ascending: true })
        .limit(200);

      if (!LIBRARY_OFFICE_ROLES.has(actor.role)) {
        if (actor.role === "teacher") {
          const staffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
          if (!staffId) return [];
          query = query.eq("staff_id", staffId);
        } else if (actor.role === "student" || actor.role === "parent") {
          const own = await ownBorrowerIds(actor);
          if (own.studentIds.length === 0) return [];
          query = query.in("student_id", own.studentIds);
        } else {
          throw new ApiError(403, "forbidden");
        }
      }

      if (filters.book_id) query = query.eq("book_id", filters.book_id);
      if (filters.status) query = query.eq("status", filters.status);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createReservation(actor: CampusOpsActor, input: unknown, _ipHash?: string) {
      void _ipHash;
      const parsed = createReservationSchema.parse(input);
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
      return data;
    },

    async cancelReservation(actor: CampusOpsActor, reservationId: string, _ipHash?: string) {
      void _ipHash;
      const { data, error } = await db.rpc("library_reservation_cancel_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_reservation_id: reservationId });
      if (error) {
        // a reservation that is not yours looks exactly like one that does not exist
        if (error.code === "42501" || error.code === "P0409") throw new ApiError(404, "not_found");
        throw mapLibraryRpcError(error);
      }
      return data;
    },
  };
}
