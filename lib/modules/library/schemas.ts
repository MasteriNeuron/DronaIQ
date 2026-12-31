import { z } from "zod";
import { isValidStorageKey } from "@/lib/modules/campus-ops/storage-key";

export const BOOK_CATEGORIES = [
  "textbook",
  "fiction",
  "non_fiction",
  "reference",
  "science",
  "periodicals",
  "digital",
] as const;
export type BookCategory = (typeof BOOK_CATEGORIES)[number];

export const BORROWER_TYPES = ["student", "staff"] as const;
export type BorrowerType = (typeof BORROWER_TYPES)[number];

export const LOAN_STATUSES = ["issued", "returned", "lost", "damaged"] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const FINE_STATUSES = ["none", "pending", "paid", "waived"] as const;
export type FineStatus = (typeof FINE_STATUSES)[number];

export const RESERVATION_STATUSES = [
  "queued",
  "ready_for_pickup",
  "fulfilled",
  "cancelled",
  "expired",
] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");

const storageKeyField = z
  .string()
  .trim()
  .refine((v) => isValidStorageKey(v), {
    message: "digital_storage_key must be a safe internal B2 object key (no URLs or path traversal)",
  })
  .nullable()
  .optional();

export const createBookSchema = z
  .object({
    isbn: z.string().trim().max(32).nullable().optional(),
    accession_prefix: z.string().trim().max(24).nullable().optional(),
    title: z.string().trim().min(1).max(300),
    author: z.string().trim().min(1).max(200),
    publisher: z.string().trim().max(200).nullable().optional(),
    category: z.enum(BOOK_CATEGORIES),
    language: z.string().trim().min(2).max(16).default("en"),
    shelf_location: z.string().trim().max(80).nullable().optional(),
    total_copies: z.number().int().min(0).max(50_000).default(1),
    available_copies: z.number().int().min(0).max(50_000).optional(),
    is_reference_only: z.boolean().default(false),
    digital_storage_key: storageKeyField,
  })
  .refine(
    (v) => v.available_copies === undefined || v.available_copies <= v.total_copies,
    { message: "available_copies cannot exceed total_copies", path: ["available_copies"] },
  );

export const patchBookSchema = z
  .object({
    isbn: z.string().trim().max(32).nullable().optional(),
    accession_prefix: z.string().trim().max(24).nullable().optional(),
    title: z.string().trim().min(1).max(300).optional(),
    author: z.string().trim().min(1).max(200).optional(),
    publisher: z.string().trim().max(200).nullable().optional(),
    category: z.enum(BOOK_CATEGORIES).optional(),
    language: z.string().trim().min(2).max(16).optional(),
    shelf_location: z.string().trim().max(80).nullable().optional(),
    total_copies: z.number().int().min(0).max(50_000).optional(),
    available_copies: z.number().int().min(0).max(50_000).optional(),
    is_reference_only: z.boolean().optional(),
    replacement_cost_paise: z.number().int().min(0).max(10_000_000).nullable().optional(),
    digital_storage_key: storageKeyField,
  })
  .refine(
    (v) =>
      v.total_copies === undefined ||
      v.available_copies === undefined ||
      v.available_copies <= v.total_copies,
    { message: "available_copies cannot exceed total_copies", path: ["available_copies"] },
  );

export const issueLoanSchema = z
  .object({
    book_id: z.string().uuid(),
    borrower_type: z.enum(BORROWER_TYPES),
    student_id: z.string().uuid().nullable().optional(),
    staff_id: z.string().uuid().nullable().optional(),
    accession_no: z.string().trim().min(1).max(60).nullable().optional(),
    due_on: dateYmd,
    max_active_loans: z.number().int().min(1).max(20).optional(),
    /** Retrying with the same key returns the same loan instead of issuing a second copy. */
    idempotency_key: z.string().trim().min(1).max(120).optional(),
    /** Collect a copy held for this borrower (ready_for_pickup); then accession_no is not needed. */
    reservation_id: z.string().uuid().nullable().optional(),
  })
  .refine((v) => !!v.accession_no || !!v.reservation_id, { message: "Provide accession_no, or reservation_id for a held copy", path: ["accession_no"] })
  .refine(
    (v) =>
      (v.borrower_type === "student" && !!v.student_id && !v.staff_id) ||
      (v.borrower_type === "staff" && !!v.staff_id && !v.student_id),
    { message: "Must supply student_id for student borrower or staff_id for staff borrower" },
  );

export const returnLoanSchema = z.object({
  return_status: z.enum(["returned", "lost", "damaged"]).default("returned"),
  return_date: dateYmd.optional(),
  // absent = the school's borrowing policy; present = overrides it for this return (the legacy behaviour)
  fine_per_day_paise: z.number().int().min(0).max(100_000).optional(),
  grace_days: z.number().int().min(0).max(30).optional(),
  max_fine_paise: z.number().int().min(0).max(10_000_000).nullable().optional(),
  /** Lost: defaults to the book's replacement cost. Damaged: no charge unless the office assesses one here. */
  replacement_charge_paise: z.number().int().min(0).max(10_000_000).optional(),
});

export const waiveFineSchema = z.object({
  fine_waiver_reason: z.string().trim().min(3, "fine_waiver_reason is required").max(400),
});

export const createReservationSchema = z
  .object({
    book_id: z.string().uuid(),
    borrower_type: z.enum(BORROWER_TYPES),
    student_id: z.string().uuid().nullable().optional(),
    staff_id: z.string().uuid().nullable().optional(),
    expires_on: dateYmd.nullable().optional(),
    idempotency_key: z.string().trim().min(1).max(120).optional(),
  })
  .refine(
    (v) =>
      (v.borrower_type === "student" && !!v.student_id && !v.staff_id) ||
      (v.borrower_type === "staff" && !!v.staff_id && !v.student_id),
    { message: "Must supply student_id for student reservation or staff_id for staff reservation" },
  );
