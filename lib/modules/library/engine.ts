import { toCsv } from "@/lib/modules/bulk-import/csv";
import type { BorrowerType } from "./schemas";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_MAX_LOANS_STUDENT = 3;
export const DEFAULT_MAX_LOANS_STAFF = 5;

// ---------------------------------------------------------------------------
// Overdue fine calculator (integer paise)
// ---------------------------------------------------------------------------

export interface OverdueFineResult {
  days_late_raw: number;
  chargeable_days: number;
  fine_paise: number;
}

/**
 * Computes overdue library fine in integer paise with optional grace days and max cap.
 */
export function calculateOverdueFinePaise(params: {
  dueOn: string;
  returnedOn: string;
  finePerDayPaise: number;
  graceDays?: number;
  maxFinePaise?: number | null;
}): OverdueFineResult {
  const dueMs = Date.parse(`${params.dueOn}T00:00:00Z`);
  const retMs = Date.parse(`${params.returnedOn}T00:00:00Z`);

  if (Number.isNaN(dueMs) || Number.isNaN(retMs) || retMs <= dueMs) {
    return { days_late_raw: 0, chargeable_days: 0, fine_paise: 0 };
  }

  const daysLateRaw = Math.floor((retMs - dueMs) / MS_PER_DAY);
  const grace = Math.max(0, Math.floor(params.graceDays ?? 0));
  const chargeableDays = Math.max(0, daysLateRaw - grace);
  const perDay = Math.max(0, Math.round(params.finePerDayPaise));
  let fine = chargeableDays * perDay;

  if (params.maxFinePaise != null && params.maxFinePaise >= 0) {
    fine = Math.min(fine, Math.round(params.maxFinePaise));
  }

  return {
    days_late_raw: daysLateRaw,
    chargeable_days: chargeableDays,
    fine_paise: fine,
  };
}

// ---------------------------------------------------------------------------
// Borrower loan eligibility guard
// ---------------------------------------------------------------------------

export function checkLoanEligibility(params: {
  isReferenceOnly: boolean;
  availableCopies: number;
  borrowerType: BorrowerType;
  activeLoanCount: number;
  maxLoansOverride?: number;
}): { ok: true; limit: number } | { ok: false; reason: string } {
  if (params.isReferenceOnly) {
    return { ok: false, reason: "Reference-only books cannot be issued outside the library" };
  }
  if (params.availableCopies <= 0) {
    return { ok: false, reason: "No available copies left for issue" };
  }
  const limit =
    params.maxLoansOverride ??
    (params.borrowerType === "student" ? DEFAULT_MAX_LOANS_STUDENT : DEFAULT_MAX_LOANS_STAFF);

  if (params.activeLoanCount >= limit) {
    return {
      ok: false,
      reason: `Borrower active loan limit reached (${params.activeLoanCount}/${limit})`,
    };
  }

  return { ok: true, limit };
}

// ---------------------------------------------------------------------------
// OPAC formatter
// ---------------------------------------------------------------------------

export interface OpacBookRow {
  id: string;
  isbn: string | null;
  title: string;
  author: string;
  category: string;
  language: string;
  shelf_location: string | null;
  total_copies: number;
  available_copies: number;
  is_reference_only: boolean;
  digital_storage_key: string | null;
  [key: string]: unknown;
}

export function formatOpacBook<T extends OpacBookRow>(book: T) {
  const canBorrow = !book.is_reference_only && book.available_copies > 0;
  let availabilityStatus: "available" | "checked_out" | "reference_only";
  if (book.is_reference_only) availabilityStatus = "reference_only";
  else if (book.available_copies > 0) availabilityStatus = "available";
  else availabilityStatus = "checked_out";

  // The private storage key and the accession counter never leave the server: only whether a digital resource exists.
  const { digital_storage_key, next_copy_seq: _seq, ...publicBook } = book as OpacBookRow & { next_copy_seq?: unknown };
  void _seq;
  return {
    ...publicBook,
    has_digital_resource: Boolean(digital_storage_key),
    can_borrow: canBorrow,
    availability_status: availabilityStatus,
  };
}

// ---------------------------------------------------------------------------
// Formula-defused overdue CSV export
// ---------------------------------------------------------------------------

export interface OverdueLoanCsvRow {
  loan_id: string;
  accession_no: string;
  book_title: string;
  borrower_type: BorrowerType | string;
  borrower_ref: string;
  due_on: string;
  days_overdue: number;
  estimated_fine_paise: number;
}

export function exportOverdueLoansCsv(rows: readonly OverdueLoanCsvRow[]): string {
  const headers = [
    "loan_id",
    "accession_no",
    "book_title",
    "borrower_type",
    "borrower_ref",
    "due_on",
    "days_overdue",
    "estimated_fine_rupees",
  ];

  const data = rows.map((r) => [
    r.loan_id,
    r.accession_no,
    r.book_title,
    r.borrower_type,
    r.borrower_ref,
    r.due_on,
    r.days_overdue,
    (r.estimated_fine_paise / 100).toFixed(2),
  ]);

  return toCsv(headers, data);
}
