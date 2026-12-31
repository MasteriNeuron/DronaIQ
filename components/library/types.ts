/** Row shapes the library screens read. Money is integer paise; dates are YYYY-MM-DD; ids are uuids. */
export type Id = string;

export interface Caps {
  userId: string;
  role: string;
  /** Office roles: members, fines, acquisitions, reports. Issue, return and catalogue edits. */
  manage: boolean;
  /** Approve things: waive a fine, resolve a dispute, close an acquisition, audit trail, notices. */
  approve: boolean;
  /** Record fee collections for fines (accountant or principal). */
  record: boolean;
  /** A student, parent or teacher: sees only their own library. */
  self: boolean;
}

export interface CampusChoice { id: Id; code: string; name: string; status: string; is_primary: boolean }
export interface CampusChoices { mode: "school_wide" | "scoped" | "self_only" | "none" | "unresolved"; items: CampusChoice[]; default_campus_id: Id | null }

export interface Book {
  id: Id; isbn: string | null; title: string; author: string; publisher?: string | null; category: string; language: string; shelf_location: string | null;
  total_copies: number; available_copies: number; is_reference_only: boolean; has_digital_resource: boolean; can_borrow: boolean;
  availability_status: "available" | "checked_out" | "reference_only"; campus_id: Id | null; replacement_cost_paise?: number | null; minimum_stock_level?: number;
}
export interface BookDetail {
  book: Book & Record<string, unknown>;
  campus: { id: Id; code: string; name: string } | null;
  copies_by_status: Record<string, number>;
  queue_length: number; active_loans: number;
}
export interface Copy {
  id: Id; accession_no: string; barcode: string | null; status: string; shelf_location: string | null; campus_id: Id | null; last_verified_at: string | null;
  acquisition_receipt_id: Id | null; loan: { id: Id; due_on: string; borrower_type: string } | null;
}
export interface CopyLookup {
  copy_id: Id; accession_no: string; barcode: string | null; status: string; book_id: Id; title: string; author: string; campus_id: Id | null; reference_only: boolean;
  loan: { id: Id; due_on: string; borrower_type: string; student_id: Id | null; staff_id: Id | null; borrower_name: string | null } | null;
}

export interface Loan {
  id: Id; book_id: Id; campus_id: Id | null; borrower_type: "student" | "staff"; student_id: Id | null; staff_id: Id | null; accession_no: string; issued_on: string; due_on: string;
  returned_on: string | null; status: string; renewal_count?: number; fine_paise: number; fine_status: string; title: string; author: string; borrower_name: string | null; admission_no: string | null;
}
export interface Reservation {
  id: Id; book_id: Id; campus_id: Id | null; borrower_type: string; student_id: Id | null; staff_id: Id | null; status: string; reserved_at: string; expires_on: string | null;
  copy_id: Id | null; title: string; author: string; borrower_name: string | null; admission_no: string | null; queue_position: number | null;
}
export interface Member {
  id: Id; full_name: string; admission_no?: string | null; class_label?: string | null; section?: string | null; employee_code?: string | null; campus_id: Id | null;
  active_loans: number; overdue_loans: number; fines_pending_paise: number; reservations: number; loan_limit: number;
}
export interface MemberDetail {
  type: "student" | "staff"; id: Id; name: string; campus_id: Id | null;
  loans: Array<{ id: Id; title: string; accession_no: string; issued_on: string; due_on: string; returned_on: string | null; status: string; fine_paise: number; fine_status: string; campus_id: Id | null }>;
  reservations: Array<{ id: Id; title: string; status: string; reserved_at: string; expires_on: string | null }>;
}
export interface Fine {
  id: Id; campus_id: Id | null; student_id: Id | null; staff_id: Id | null; borrower_type: string; borrower_name: string | null; admission_no: string | null; title: string; accession_no: string;
  due_on: string; returned_on: string | null; status: string; fine_paise: number; fine_status: string; fine_waiver_reason: string | null;
  dispute: { id: Id; status: string; reason: string; created_at: string } | null;
  collection: { id: Id; status: string; correlation_ref: string | null; fee_request_id: Id | null; amount_paise: number; lease_expires_at: string | null } | null;
}
export interface Licence {
  id: Id; license_reference: string; starts_on: string; ends_on: string | null; active: boolean; max_accesses_per_user_day: number; allowed_borrower_types: string[];
  state: "valid" | "inactive" | "expired" | "not_started"; accesses_30d?: number;
}
export interface DigitalResource { book_id: Id; title: string; author: string; campus_id: Id | null; category: string; has_resource: boolean; licenses: Licence[] }

export interface AcquisitionItem {
  id: Id; book_id: Id; title: string; author: string; item_code: string; requested_copies: number; received_copies: number; ordered_qty: number; accepted_qty: number; rejected_qty: number;
}
export interface Acquisition {
  id: Id; status: string; purpose: string | null; created_at: string; campus_id: Id | null; close_reason?: string | null;
  indent: { id: Id; indent_no: string; status: string; estimated_total_paise: number } | null;
  orders: Array<{ id: Id; po_no: string; status: string }>;
  items: AcquisitionItem[];
}
export interface ReceivableLine {
  goods_receipt_line_id: Id; grn_no: string; received_on: string; po_no: string; po_status: string; inspection_status: string; received_qty: number; accepted_qty: number; rejected_qty: number;
  rejection_reason: string | null; library_received: number; remaining: number; receivable: boolean;
}
export interface Receivable { item_id: Id; requested_copies: number; received_copies: number; request_status: string; lines: ReceivableLine[] }

export interface Dashboard {
  titles: number; copies: Record<string, number>; active_loans: number; overdue_loans: number; issued_today: number; returned_today: number; reservations_queued: number; reservations_ready: number;
  fines_pending_paise: number; fines_pending_count: number; disputes_open: number; collections_open: number; acquisitions_open: number; low_stock_titles: number; discrepancies_open: number;
  by_campus: Array<{ campus_id: Id; code: string; name: string; titles: number; copies: number; active_loans: number; overdue_loans: number; fines_pending_paise: number }>;
  scope: string; campus_filter: Id | null;
}
export interface Report { kind: string; from: string; to: string; campus_filter: Id | null; rows: Array<Record<string, unknown>>; totals: Record<string, unknown> | null }
export interface AuditEntry { id: Id; created_at: string; actor_user_id: Id | null; actor_role: string | null; action: string; resource_type: string | null; resource_id: string | null; metadata: Record<string, unknown> | null }
export interface DocLink {
  id: Id; entity_type: string; entity_id: Id; doc_kind: string; label: string; created_at: string; ref_kind: "m25" | "legacy"; available: boolean; reason?: string; can_download?: boolean;
  document_ref?: string; document?: { id?: Id; title?: string; category?: string } | null;
}
export interface Paged<T> { total: number; items: T[] }
export interface Policy {
  student_max_active_loans: number; staff_max_active_loans: number; loan_period_days: number; renewal_period_days: number; max_renewals: number;
  fine_per_day_paise: number; grace_days: number; max_fine_paise: number | null; history_retention_years: number;
}
export interface NotifyRun { overdue: unknown; due_soon: unknown; licences: unknown; reservations_expired: unknown }
export interface Discrepancy { id: Id; book_id: Id; kind?: string; status: string; expected?: unknown; observed?: unknown; created_at: string; campus_id: Id | null; note?: string | null }
export interface Me { role: string; students: Array<{ id: Id; name: string; class_label: string | null; admission_no: string | null }>; staff: { id: Id; name: string } | null }
