/**
 * Pure helpers behind the inventory and procurement screens (no React, no I/O), so the rules the screens apply are unit-tested.
 * The database stays the authority for every rule here; these only help a person avoid a refusal and read a refusal when it comes.
 */

export interface ApiFailure { status: number; code: string; message?: string }

const FRIENDLY: Record<string, string> = {
  unauthenticated: "Your session has expired. Please sign in again.",
  forbidden: "You are not allowed to do this. Check your role, and remember that a request cannot be approved by the person who made it.",
  not_found: "That record was not found. It may have been removed or belongs to another school.",
  conflict: "That has already been done, or something changed while you were working. Reload and check the current state.",
  insufficient_stock: "There is not enough stock for that, or the record is no longer in the state the action needs. Reload and check.",
  invalid_value: "One of the values was not accepted. Check the quantities, dates and amounts, then try again.",
  invalid_request: "Some fields are missing or in the wrong format.",
  budget_shortfall: "The budget does not cover this purchase. A principal can approve it with a written reason.",
  period_closed: "That accounting period is closed.",
  tenant_required: "Choose which school you are working in, then try again.",
  server_error: "Something went wrong on our side. Nothing was changed. Try again in a moment.",
  network_error: "Could not reach the server. Check your connection and try again.",
  payload_too_large: "That request was too large.",
  campus_suspended: "That campus is suspended. You can look at its records but not change them until it is reopened.",
  campus_required: "You work at more than one campus. Choose which campus this is for.",
  dependency_unavailable: "That part of the school system is not switched on yet, so nothing was changed. Ask your administrator.",
  concurrent_update: "Someone else changed this at the same moment. Reload and try again.",
  invalid_reference: "That refers to a record that does not exist or is not available to you.",
  document_unavailable: "That document does not exist or you may not use it.",
};

export function friendlyError(f: Partial<ApiFailure> | null | undefined, fallback = "That did not work. Nothing was changed."): string {
  if (!f) return fallback;
  if (f.message && f.code === "invalid_csv") return f.message;
  return FRIENDLY[f.code ?? ""] ?? (f.status && f.status >= 500 ? FRIENDLY.server_error! : fallback);
}

/** True when this person raised the request, so a second person has to decide it. Mirrors the database rule; the database still enforces it. */
export const isOwnRequest = (requestedBy: string | null | undefined, me: string | null | undefined): boolean => !!requestedBy && !!me && requestedBy === me;

export interface Paged<T> { rows: T[]; page: number; pages: number; total: number; from: number; to: number }
export function paginate<T>(all: readonly T[], page: number, size: number): Paged<T> {
  const total = all.length, pages = Math.max(1, Math.ceil(total / size)), p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const start = (p - 1) * size;
  return { rows: all.slice(start, start + size), page: p, pages, total, from: total === 0 ? 0 : start + 1, to: Math.min(total, start + size) };
}

/** Case-insensitive "contains all words" over the chosen fields. An empty query keeps every row. */
export function matchesQuery(row: Record<string, unknown>, query: string, fields: readonly string[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = fields.map((f) => String(row[f] ?? "")).join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}

export const num = (v: unknown): number => { const n = typeof v === "number" ? v : Number(v); return Number.isFinite(n) ? n : 0; };

/** Quantities are shown without trailing zeros: 10, 2.5, 0.25. */
export const fmtQty = (v: unknown): string => { const n = Math.round(num(v) * 100) / 100; return Number.isInteger(n) ? String(n) : String(n); };

export interface StockItem { current_qty: unknown; unit_cost_paise: unknown; reorder_level?: unknown; is_active?: boolean }
export const stockValuePaise = (items: readonly StockItem[]): number => items.reduce((s, i) => s + Math.round(num(i.current_qty) * num(i.unit_cost_paise)), 0);
export const isLowStock = (i: Omit<StockItem, "unit_cost_paise">): boolean => i.is_active !== false && num(i.reorder_level) > 0 && num(i.current_qty) <= num(i.reorder_level);

export interface PoLineView { id: string; ordered_qty: unknown; accepted_qty?: unknown; received_qty?: unknown }
/** What is still owed on a purchase order line: ordered minus what was ACCEPTED (a rejected delivery does not count, so a replacement is expected). */
export const outstandingQty = (l: PoLineView): number => Math.max(0, Math.round((num(l.ordered_qty) - num(l.accepted_qty)) * 100) / 100);

export interface GrnLineDraft { po_line_id: string; received_qty: string; accepted_qty: string; rejected_qty: string; rejection_reason: string }
export interface GrnCheck { ok: boolean; errors: string[]; lines: Array<{ po_line_id: string; received_qty: number; accepted_qty: number; rejected_qty: number; rejection_reason?: string }> }
/** Builds the request body for a goods receipt and says what is wrong with it before the server has to. Lines with nothing entered are left out. */
export function checkGrnDraft(drafts: readonly GrnLineDraft[], outstanding: ReadonlyMap<string, number>): GrnCheck {
  const errors: string[] = [], lines: GrnCheck["lines"] = [];
  for (const d of drafts) {
    const blank = [d.received_qty, d.accepted_qty, d.rejected_qty].every((x) => x.trim() === "");
    if (blank) continue;
    const recv = num(d.received_qty), acc = num(d.accepted_qty), rej = num(d.rejected_qty);
    if ([d.received_qty, d.accepted_qty, d.rejected_qty].some((x) => x.trim() !== "" && !(Number(x) >= 0))) { errors.push("Quantities cannot be negative or text."); continue; }
    if (Math.round((acc + rej) * 100) !== Math.round(recv * 100)) errors.push("On every line, accepted plus rejected must equal received.");
    if (rej > 0 && d.rejection_reason.trim().length < 3) errors.push("Give a reason for every rejected quantity.");
    if (acc > (outstanding.get(d.po_line_id) ?? 0) + 1e-9) errors.push("You cannot accept more than is still outstanding on the order.");
    lines.push({ po_line_id: d.po_line_id, received_qty: recv, accepted_qty: acc, rejected_qty: rej, ...(rej > 0 ? { rejection_reason: d.rejection_reason.trim() } : {}) });
  }
  if (lines.length === 0) errors.push("Enter the quantities for at least one line.");
  return { ok: errors.length === 0, errors: [...new Set(errors)], lines };
}

/** Stable key so a double-click or a retry of one goods receipt form posts once. A new form gets a new key. */
export function newIdempotencyKey(prefix = "ui"): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const id = c?.randomUUID ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${id}`.slice(0, 200);
}

/** Spreadsheet-safe CSV: a leading = + - @ is neutralised so a typed item name cannot run as a formula when opened. */
export function toCsv(headers: readonly string[], rows: ReadonlyArray<ReadonlyArray<unknown>>): string {
  const cell = (v: unknown) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

export type Tone = "success" | "warning" | "danger" | "neutral" | "info";
const TONES: Record<string, Tone> = {
  approved: "success", fully_received: "success", matched: "success", paid: "success", active: "success", passed: "success", stocked: "success", closed: "neutral", override_approved: "warning",
  pending: "warning", pending_approval: "warning", partially_received: "info", partial_reject: "warning", approved_for_payment: "info", unpaid: "warning", discrepancy: "danger", disputed: "danger",
  rejected: "danger", cancelled: "neutral", draft: "neutral", converted_to_po: "info", suspended: "warning", blacklisted: "danger", not_stocked: "neutral", disposed: "neutral",
  under_maintenance: "warning", disposal_pending: "warning", missing: "danger",
  issued: "info", returned: "success", lost: "danger", damaged: "danger", overdue: "danger", queued: "warning", ready_for_pickup: "info", fulfilled: "success", expired: "neutral", waived: "neutral",
  available: "success", valid: "success", inactive: "neutral", not_started: "neutral", requested: "info", claimed: "info", received: "success", open: "warning", resolved: "success", acknowledged: "neutral",
  reserved: "info", retired: "neutral", accepted: "success",
};
export const toneFor = (status: string | null | undefined): Tone => TONES[status ?? ""] ?? "neutral";
export const labelFor = (s: string | null | undefined): string => (s ? s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "—");

/** Where a person can go next from a record, so no screen is a dead end. */
export const PROCUREMENT_FLOW = ["Indent", "Quotations", "Purchase order", "Goods receipt", "Invoice and match", "Payment", "Asset register"] as const;
