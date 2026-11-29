import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import {
  calculateOverdueFinePaise,
  checkLoanEligibility,
  exportOverdueLoansCsv,
  formatOpacBook,
  type OpacBookRow,
} from "./engine";
import {
  createBookSchema,
  createReservationSchema,
  issueLoanSchema,
  patchBookSchema,
  returnLoanSchema,
  waiveFineSchema,
  type BorrowerType,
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


  /** Which borrower records this caller may act for: themselves, or (for a parent) their linked children. */
  async function ownBorrowerIds(actor: CampusOpsActor): Promise<{ studentIds: string[]; staffId: string | null }> {
    if (actor.role === "student") {
      const { data } = await db.from("students").select("id").eq("tenant_id", actor.tenantId).eq("user_id", actor.userId).maybeSingle();
      return { studentIds: data ? [data.id as string] : [], staffId: null };
    }
    if (actor.role === "parent") {
      const { data: guardian } = await db.from("guardians").select("id").eq("tenant_id", actor.tenantId).eq("user_id", actor.userId).maybeSingle();
      if (!guardian) return { studentIds: [], staffId: null };
      const { data: links } = await db.from("student_guardians").select("student_id").eq("tenant_id", actor.tenantId).eq("guardian_id", guardian.id as string);
      return { studentIds: (links ?? []).map((l) => l.student_id as string), staffId: null };
    }
    return { studentIds: [], staffId: await resolveStaffIdForUser(actor.tenantId, actor.userId) };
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

    async updateBook(actor: CampusOpsActor, bookId: string, input: unknown, ipHash?: string) {
      const parsed = patchBookSchema.parse(input);

      const { data: current, error: fetchErr } = await db
        .from("library_books")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", bookId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");

      const nextTotal = parsed.total_copies ?? Number(current.total_copies);
      const nextAvail = parsed.available_copies ?? Number(current.available_copies);
      if (nextAvail > nextTotal) {
        throw new ApiError(422, "invalid_value", "available_copies cannot exceed total_copies");
      }

      const { data, error } = await db
        .from("library_books")
        .update({ ...parsed, updated_at: new Date().toISOString() })
        .eq("tenant_id", actor.tenantId)
        .eq("id", bookId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "library.book.updated",
        resourceType: "library_books",
        resourceId: bookId,
        ipHash,
      });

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
        } else if (actor.role === "parent") {
          const { data: guardian } = await db
            .from("guardians")
            .select("id")
            .eq("tenant_id", actor.tenantId)
            .eq("user_id", actor.userId)
            .maybeSingle();
          if (!guardian) return [];
          const { data: links } = await db
            .from("student_guardians")
            .select("student_id")
            .eq("tenant_id", actor.tenantId)
            .eq("guardian_id", guardian.id as string);
          const wardIds = (links ?? []).map((l) => l.student_id as string);
          if (wardIds.length === 0) return [];
          query = query.in("student_id", wardIds);
        } else if (actor.role === "student") {
          const { data: student } = await db
            .from("students")
            .select("id")
            .eq("tenant_id", actor.tenantId)
            .eq("user_id", actor.userId)
            .maybeSingle();
          if (!student) return [];
          query = query.eq("student_id", student.id as string);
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

      // Pre-check eligibility cleanly before calling RPC
      const { data: book, error: bookErr } = await db
        .from("library_books")
        .select("id, is_reference_only, available_copies")
        .eq("tenant_id", actor.tenantId)
        .eq("id", parsed.book_id)
        .maybeSingle();

      if (bookErr) throw new ApiError(500, "server_error");
      if (!book) throw new ApiError(404, "not_found", "Book not found");

      const activeQuery = db
        .from("library_loans")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", actor.tenantId)
        .eq("status", "issued");

      const { count } =
        parsed.borrower_type === "student"
          ? await activeQuery.eq("student_id", parsed.student_id!)
          : await activeQuery.eq("staff_id", parsed.staff_id!);

      const eligibility = checkLoanEligibility({
        isReferenceOnly: Boolean(book.is_reference_only),
        availableCopies: Number(book.available_copies),
        borrowerType: parsed.borrower_type as BorrowerType,
        activeLoanCount: count ?? 0,
        maxLoansOverride: parsed.max_active_loans,
      });

      if (!eligibility.ok) {
        throw new ApiError(409, "loan_not_eligible", eligibility.reason);
      }

      const { data, error } = await db.rpc("issue_library_book", {
        p_tenant_id: actor.tenantId,
        p_book_id: parsed.book_id,
        p_borrower_type: parsed.borrower_type,
        p_student_id: parsed.student_id ?? null,
        p_staff_id: parsed.staff_id ?? null,
        p_accession_no: parsed.accession_no,
        p_due_on: parsed.due_on,
        p_max_active_loans: eligibility.limit,
        p_issued_by: actor.userId,
      });

      if (error) {
        if (error.code === "P0404") throw new ApiError(404, "not_found", error.message);
        if (error.code === "P0409" || error.code === "23505") {
          throw new ApiError(409, "conflict", error.message);
        }
        if (error.code === "22023" || error.code === "23503") {
          throw new ApiError(422, "invalid_value", error.message);
        }
        throw new ApiError(500, "server_error");
      }

      return data;
    },

    async returnLoan(actor: CampusOpsActor, loanId: string, input: unknown) {
      const parsed = returnLoanSchema.parse(input ?? {});

      const { data, error } = await db.rpc("return_library_book", {
        p_tenant_id: actor.tenantId,
        p_loan_id: loanId,
        p_return_status: parsed.return_status,
        p_return_date: parsed.return_date ?? null,
        p_fine_per_day_paise: parsed.fine_per_day_paise,
        p_grace_days: parsed.grace_days,
        p_max_fine_paise: parsed.max_fine_paise ?? null,
        p_returned_to: actor.userId,
      });

      if (error) {
        if (error.code === "P0404") throw new ApiError(404, "not_found", error.message);
        if (error.code === "P0409") throw new ApiError(409, "invalid_transition", error.message);
        if (error.code === "22023") throw new ApiError(422, "invalid_value", error.message);
        throw new ApiError(500, "server_error");
      }

      return data;
    },

    async waiveFine(actor: CampusOpsActor, loanId: string, input: unknown, ipHash?: string) {
      const parsed = waiveFineSchema.parse(input);

      const { data: loan, error: fetchErr } = await db
        .from("library_loans")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", loanId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!loan) throw new ApiError(404, "not_found");
      if (loan.fine_status !== "pending") {
        throw new ApiError(
          409,
          "invalid_transition",
          `Fine status is '${loan.fine_status}', expected 'pending'`,
        );
      }

      const { data, error } = await db
        .from("library_loans")
        .update({
          fine_status: "waived",
          fine_waived_by: actor.userId,
          fine_waiver_reason: parsed.fine_waiver_reason,
          updated_at: new Date().toISOString(),
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", loanId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "library.fine.waived",
        resourceType: "library_loans",
        resourceId: loanId,
        ipHash,
        metadata: { fine_paise: loan.fine_paise, fine_waiver_reason: parsed.fine_waiver_reason },
      });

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

    async createReservation(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createReservationSchema.parse(input);

      if (!LIBRARY_OFFICE_ROLES.has(actor.role)) {
        const own = await ownBorrowerIds(actor);
        const allowed = parsed.borrower_type === "student" ? !!parsed.student_id && own.studentIds.includes(parsed.student_id) : own.staffId !== null && parsed.staff_id === own.staffId;
        if (!allowed) throw new ApiError(403, "forbidden", "You can only reserve books for yourself or your own child");
      }

      const { data, error } = await db
        .from("library_reservations")
        .insert({
          tenant_id: actor.tenantId,
          book_id: parsed.book_id,
          borrower_type: parsed.borrower_type,
          student_id: parsed.student_id ?? null,
          staff_id: parsed.staff_id ?? null,
          status: "queued",
          expires_on: parsed.expires_on ?? null,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23503") throw new ApiError(422, "invalid_reference");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "library.reservation.created",
        resourceType: "library_reservations",
        resourceId: data.id as string,
        ipHash,
      });

      return data;
    },

    async cancelReservation(actor: CampusOpsActor, reservationId: string, ipHash?: string) {
      if (!LIBRARY_OFFICE_ROLES.has(actor.role)) {
        const { data: current } = await db.from("library_reservations").select("student_id, staff_id").eq("tenant_id", actor.tenantId).eq("id", reservationId).maybeSingle();
        if (!current) throw new ApiError(404, "not_found");
        const own = await ownBorrowerIds(actor);
        const mine = (current.student_id !== null && own.studentIds.includes(current.student_id as string)) || (current.staff_id !== null && own.staffId !== null && current.staff_id === own.staffId);
        // a reservation that is not yours looks exactly like one that does not exist
        if (!mine) throw new ApiError(404, "not_found");
      }

      const { data, error } = await db
        .from("library_reservations")
        .update({ status: "cancelled" })
        .eq("tenant_id", actor.tenantId)
        .eq("id", reservationId)
        .in("status", ["queued", "ready_for_pickup"])
        .select("*")
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "library.reservation.cancelled",
        resourceType: "library_reservations",
        resourceId: reservationId,
        ipHash,
      });

      return data;
    },
  };
}
