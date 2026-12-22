/**
 * Pure helpers behind the library screens (no React, no I/O), so the rules the screens apply are tested. The database stays the authority for every
 * rule here (limits, fines, campus scope); these only help a person avoid a refusal and read one when it comes.
 */

export const BOOK_CATEGORY_OPTIONS = [
  { value: "textbook", label: "Textbook" }, { value: "fiction", label: "Fiction" }, { value: "non_fiction", label: "Non-fiction" }, { value: "reference", label: "Reference" },
  { value: "science", label: "Science" }, { value: "periodicals", label: "Periodicals" }, { value: "digital", label: "Digital resource" },
] as const;

/** Money is shown from integer paise by the portal's own formatter. */
export { formatInrFromPaise as rupees } from "@/lib/portal/format";

/** "125", "125.5", "125.50" -> paise; anything else -> null (so a form can say it is not an amount). */
export function parseRupees(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  const [w, f = ""] = t.split(".");
  return Number(w) * 100 + Number(f.padEnd(2, "0"));
}

const ymd = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
/** Today's date in India, as YYYY-MM-DD (the school's day, whatever the browser's clock zone is). */
export const todayIst = (now: Date = new Date()): string => ymd(new Date(now.getTime() + 330 * 60_000));
export const addDays = (isoDay: string, days: number): string => { const d = new Date(`${isoDay}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return ymd(d); };
export const daysBetween = (fromDay: string, toDay: string): number => Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86_400_000);

export interface LoanLike { status: string; due_on: string; returned_on?: string | null }
/** The state a person reads: an issued loan past its due date is "overdue". */
export function loanState(l: LoanLike, today: string = todayIst()): string {
  if (l.status === "issued" && l.due_on < today) return "overdue";
  return l.status;
}
export const daysOverdue = (l: LoanLike, today: string = todayIst()): number => (l.status === "issued" && l.due_on < today ? daysBetween(l.due_on, today) : 0);

/** The fine a late return would carry under a policy, so the desk can warn before the return. The database computes the real one. */
export function estimateFine(due: string, returnedOn: string, p: { fine_per_day_paise: number; grace_days: number; max_fine_paise: number | null }): number {
  const late = daysBetween(due, returnedOn) - p.grace_days;
  if (late <= 0) return 0;
  const raw = late * p.fine_per_day_paise;
  return p.max_fine_paise == null ? raw : Math.min(raw, p.max_fine_paise);
}

export type Borrower = { type: "student" | "staff"; id: string };
export interface IssueDraft { book_id: string; borrower: Borrower | null; accession_no: string; due_on: string; reservation_id?: string | null }
export interface IssueCheck { ok: boolean; errors: string[]; body: Record<string, unknown> | null }
/** What is wrong with an issue form, before the server has to say so. */
export function checkIssueDraft(d: IssueDraft, today: string = todayIst()): IssueCheck {
  const errors: string[] = [];
  if (!d.book_id) errors.push("Choose the book.");
  if (!d.borrower) errors.push("Choose who is borrowing.");
  if (!d.accession_no.trim() && !d.reservation_id) errors.push("Scan or type the copy's barcode or accession number.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.due_on)) errors.push("Choose a due date.");
  else if (d.due_on <= today) errors.push("The due date must be after today.");
  if (errors.length || !d.borrower) return { ok: false, errors, body: null };
  return {
    ok: true, errors,
    body: { book_id: d.book_id, borrower_type: d.borrower.type, student_id: d.borrower.type === "student" ? d.borrower.id : null, staff_id: d.borrower.type === "staff" ? d.borrower.id : null,
            accession_no: d.accession_no.trim() || null, due_on: d.due_on, ...(d.reservation_id ? { reservation_id: d.reservation_id } : {}) },
  };
}

export interface ReceivableLine { goods_receipt_line_id?: string; accepted_qty: unknown; rejected_qty?: unknown; already_received?: unknown; received_qty?: unknown; remaining?: unknown }
const n0 = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
/** Copies that may still be added from one delivery line: what was accepted, minus what is already in stock. Rejected goods never count. */
export function receivableNow(l: ReceivableLine): number {
  if (l.remaining !== undefined && l.remaining !== null) return Math.max(0, Math.floor(n0(l.remaining)));
  return Math.max(0, Math.floor(n0(l.accepted_qty) - n0(l.already_received ?? l.received_qty)));
}
export function checkReceiveDraft(copies: string, line: ReceivableLine): { ok: boolean; error: string; copies: number } {
  const c = Number(copies), max = receivableNow(line);
  if (!/^\d+$/.test(copies.trim()) || c < 1) return { ok: false, error: "Enter how many copies arrived in good condition.", copies: 0 };
  if (c > max) return { ok: false, error: max === 0 ? "Nothing more is accepted on this delivery line." : `Only ${max} accepted ${max === 1 ? "copy is" : "copies are"} left on this line. Rejected goods are never added.`, copies: c };
  return { ok: true, error: "", copies: c };
}

export interface ProposeItemDraft { book_id: string; copies: string; price: string }
export function checkProposeDraft(items: readonly ProposeItemDraft[], purpose: string): { ok: boolean; errors: string[]; items: Array<{ book_id: string; copies: number; unit_price_paise: number }> } {
  const errors: string[] = [], out: Array<{ book_id: string; copies: number; unit_price_paise: number }> = [];
  if (purpose.trim().length < 3) errors.push("Say what the purchase is for.");
  const seen = new Set<string>();
  for (const i of items) {
    if (!i.book_id) { errors.push("Choose a book on every line."); continue; }
    if (seen.has(i.book_id)) errors.push("Each book can appear once."); seen.add(i.book_id);
    const c = Number(i.copies), p = parseRupees(i.price);
    if (!/^\d+$/.test(i.copies.trim()) || c < 1) errors.push("Copies must be a whole number of at least 1.");
    else if (p === null) errors.push("Enter the price as an amount in rupees, like 250 or 249.50.");
    else out.push({ book_id: i.book_id, copies: c, unit_price_paise: p });
  }
  if (items.length === 0) errors.push("Add at least one book.");
  return { ok: errors.length === 0, errors: [...new Set(errors)], items: out };
}

export const availabilityLabel = (b: { availability_status?: string; available_copies?: number; total_copies?: number }): string =>
  b.availability_status === "reference_only" ? "Reference only" : b.availability_status === "available" ? `${b.available_copies ?? 0} of ${b.total_copies ?? 0} available` : "All copies out";

/** Spreadsheet-safe CSV (see inventory's toCsv): a leading = + - @ is neutralised. */
export { toCsv } from "@/lib/modules/inventory-procurement/ui-logic";
