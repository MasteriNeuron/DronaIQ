"use client";

/**
 * DronaIQ Module 32 — Cafeteria / Mess & POS Frontend API Client & Pure Helpers
 *
 * Strictly wired to the 63 verified backend route files under /api/v1/cafeteria/**
 * plus the M31 hostel mess-roster read contract (/api/v1/hostel/hostels & mess-roster).
 * Backend cron routes are never exposed. Never sends tenant_id or unknown fields.
 */

export type CafeteriaCapability =
  | "manage"
  | "setup"
  | "menu"
  | "kitchen"
  | "serve"
  | "pos"
  | "approve"
  | "stock"
  | "view"
  | "report"
  | "audit"
  | "settle";

export type FacilityKind = "cafeteria" | "mess" | "snack_counter";
export type FacilityStatus = "active" | "suspended" | "closed";
export type CounterKind = "pos" | "kitchen" | "serving";
export type StaffRole = "manager" | "mess_manager" | "kitchen" | "cashier" | "inventory" | "auditor";
export type DietKind = "veg" | "non_veg" | "egg" | "vegan" | "jain" | "other";
export type ItemStatus = "active" | "disabled" | "archived";
export type MenuEntryStatus = "available" | "sold_out" | "cancelled";
export type RecipeUnit = "pcs" | "box" | "kg" | "liter" | "pack" | "set";
export type ProductionStatus = "planned" | "in_preparation" | "ready" | "serving" | "closed" | "cancelled";
export type MealPlanKind = "hostel" | "day_scholar" | "staff" | "guest" | "sponsored" | "subsidised";
export type SubjectKind = "student" | "staff" | "guest";
export type EnrollmentStatus = "active" | "suspended" | "cancelled" | "expired";
export type PaymentMethod = "cash" | "upi_manual" | "student_charge";
export type RefundStatus = "requested" | "approved" | "rejected" | "completed";
export type DocumentKind = "licence" | "food_safety" | "inspection" | "pest_control" | "other";
export type NoticeKind = "menu" | "plan_reminder" | "service_change";
export type NoticeAudience = "enrolled" | "expiring" | "staff";
export type SalesGroupBy = "day" | "month" | "campus" | "facility" | "counter" | "window" | "method";

export const REPORT_KINDS = [
  "sales",
  "popular_items",
  "entitlement_utilisation",
  "hostel_mess",
  "customer_mix",
  "production",
  "waste",
  "ingredient_consumption",
  "food_cost_margin",
  "shifts",
  "refunds_voids",
  "campus_performance",
] as const;

export type ReportKind = (typeof REPORT_KINDS)[number];

export interface CafeteriaFacility {
  id: string;
  code: string;
  name: string;
  kind: FacilityKind;
  campus_id?: string | null;
  status: FacilityStatus;
  version: number;
  settings?: {
    max_cashier_discount_bps?: number;
    allow_student_charge?: boolean;
  } | null;
  my_capabilities?: CafeteriaCapability[];
  counters?: CafeteriaCounter[];
  windows?: CafeteriaWindow[];
  closures?: CafeteriaClosure[];
  staff?: CafeteriaStaff[];
}

export interface CafeteriaCounter {
  id: string;
  facility_id?: string;
  code: string;
  name: string;
  kind: CounterKind;
  status: "active" | "closed";
}

export interface CafeteriaWindow {
  id: string;
  facility_id?: string;
  code: string;
  name: string;
  starts_at: string;
  ends_at: string;
  days: number[];
  status: "active" | "closed";
}

export interface CafeteriaClosure {
  id?: string;
  closed_on?: string;
  on?: string;
  reason: string;
}

export interface CafeteriaStaff {
  id: string;
  user_id: string;
  role: StaffRole;
  valid_from?: string | null;
  valid_to?: string | null;
  ended_at?: string | null;
}

export interface CafeteriaDocument {
  id?: string;
  document_id: string;
  kind: DocumentKind;
  valid_until?: string | null;
  title?: string | null;
  created_at?: string;
}

export interface CafeteriaCategory {
  id: string;
  code: string;
  name: string;
  sort_order: number;
  status: ItemStatus;
}

export interface CafeteriaVariant {
  id: string;
  item_id?: string;
  code: string;
  label: string;
  price_paise: number;
  status: ItemStatus;
}

export interface CafeteriaItem {
  id: string;
  code: string;
  name: string;
  category_id?: string | null;
  facility_id?: string | null;
  recipe_id?: string | null;
  diet: DietKind;
  allergens?: string[];
  allergen_notice?: string;
  nutrition?: Record<string, number>;
  tax_bps: number;
  tax_inclusive: boolean;
  tax_label?: string;
  status: ItemStatus;
  version: number;
  variants?: CafeteriaVariant[];
}

export interface CafeteriaMenuEntry {
  id: string;
  facility_id?: string;
  window_id: string;
  window_name?: string;
  menu_date: string;
  item_id: string;
  item_name?: string;
  item_code?: string;
  diet?: DietKind;
  allergens?: string[];
  allergen_notice?: string;
  planned_qty?: number | null;
  status: MenuEntryStatus;
  variants?: CafeteriaVariant[];
}

export interface RecipeLine {
  id?: string;
  ingredient_name: string;
  inventory_item_id?: string | null;
  qty_per_serving: number;
  unit: RecipeUnit;
}

export interface CafeteriaRecipe {
  id: string;
  code: string;
  name: string;
  facility_id?: string | null;
  yield_servings: number;
  status: "active" | "retired";
  version: number;
  lines?: RecipeLine[];
}

export interface RecipeScaleLine {
  ingredient_name: string;
  inventory_item_id?: string | null;
  unit: RecipeUnit;
  required_qty: number;
  available_qty?: number | null;
  short_qty?: number | null;
  in_stock?: boolean | null;
  stock_status?: string;
}

export interface CafeteriaProduction {
  id: string;
  facility_id: string;
  item_id: string;
  item_name?: string;
  window_id?: string | null;
  window_name?: string | null;
  prod_date: string;
  status: ProductionStatus;
  planned_servings: number;
  produced_servings?: number | null;
  served_servings?: number | null;
  leftover_servings?: number | null;
  wasted_servings?: number | null;
  waste_reason?: string | null;
  notes?: string | null;
  inventory_ref?: string | null;
  movements?: Array<Record<string, unknown>>;
}

export interface CafeteriaMealPlan {
  id: string;
  facility_id: string;
  code: string;
  name: string;
  kind: MealPlanKind;
  window_ids: string[];
  days: number[];
  fee_structure_id?: string | null;
  allow_charge: boolean;
  status: "active" | "retired";
}

export interface CafeteriaEnrollment {
  id: string;
  facility_id: string;
  plan_id: string;
  plan_name?: string;
  subject_kind: SubjectKind;
  student_id?: string | null;
  staff_user_id?: string | null;
  guest_name?: string | null;
  hostel_id?: string | null;
  valid_from: string;
  valid_to?: string | null;
  charge_limit_paise: number;
  sponsor_note?: string | null;
  status: EnrollmentStatus;
  billing_state?: string | null;
  invoice_id?: string | null;
  version: number;
}

export interface CafeteriaMealIssue {
  id: string;
  facility_id: string;
  window_id: string;
  window_name?: string;
  service_date: string;
  subject_kind: SubjectKind;
  student_id?: string | null;
  staff_user_id?: string | null;
  guest_name?: string | null;
  kind: "entitlement" | "exception";
  reason?: string | null;
  status: string;
  issued_at?: string;
  voided_at?: string | null;
}

export interface CafeteriaShift {
  id: string;
  facility_id: string;
  counter_id: string;
  counter_name?: string;
  cashier_user_id?: string;
  status: "open" | "closed";
  opened_at: string;
  closed_at?: string | null;
  opening_cash_paise: number;
  expected_cash_paise?: number | null;
  counted_cash_paise?: number | null;
  variance_paise?: number | null;
  close_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  review_note?: string | null;
  totals?: Record<string, unknown>;
}

export interface CafeteriaOrderLine {
  id?: string;
  variant_id: string;
  item_name?: string;
  variant_label?: string;
  qty: number;
  unit_price_paise: number;
  line_subtotal_paise?: number;
  discount_paise?: number;
  tax_paise?: number;
  line_total_paise?: number;
}

export interface CafeteriaOrder {
  id: string;
  order_no?: string;
  facility_id: string;
  shift_id?: string | null;
  counter_id?: string | null;
  customer_kind: SubjectKind;
  student_id?: string | null;
  staff_user_id?: string | null;
  guest_name?: string | null;
  status: string;
  subtotal_paise: number;
  discount_paise: number;
  tax_paise: number;
  total_paise: number;
  payment_method?: PaymentMethod | null;
  payment_reference?: string | null;
  payment_verified?: boolean | null;
  accounting_state?: string | null;
  created_at: string;
  lines?: CafeteriaOrderLine[];
}

export interface CafeteriaRefund {
  id: string;
  order_id: string;
  order_no?: string;
  facility_id?: string;
  amount_paise: number;
  reason: string;
  status: RefundStatus;
  requested_by?: string;
  requested_at?: string;
  decided_by?: string | null;
  decided_at?: string | null;
  decision_note?: string | null;
  completed_by?: string | null;
  completed_at?: string | null;
  payout_reference?: string | null;
}

export interface CafeteriaStudentCharge {
  id: string;
  facility_id: string;
  student_id: string;
  order_id?: string;
  order_no?: string;
  amount_paise: number;
  status: string;
  invoice_id?: string | null;
  created_at: string;
  settled_at?: string | null;
}

export interface CafeteriaAuditEntry {
  id: string;
  facility_id?: string | null;
  actor_id?: string | null;
  action: string;
  entity_type?: string | null;
  entity_id?: string | null;
  detail?: Record<string, unknown> | null;
  created_at: string;
}

export class CafeteriaApiError extends Error {
  status: number;
  code: string;
  detail?: string;

  constructor(status: number, code: string, message: string, detail?: string) {
    super(message);
    this.name = "CafeteriaApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

let idemCounter = 0;

/**
 * Generates a deterministic-safe unique idempotency key (8–100 chars) without Math.random().
 */
export function makeIdempotencyKey(prefix: string): string {
  idemCounter += 1;
  const clean = prefix.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "caf";
  return `${clean}-${Date.now()}-${idemCounter}`;
}

/**
 * Formats integer paise into INR currency string (e.g. 12550 -> "₹125.50").
 */
export function formatPaise(paise: number | null | undefined): string {
  if (typeof paise !== "number" || !Number.isFinite(paise)) return "₹0.00";
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(Math.round(paise));
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}₹${rupees.toLocaleString("en-IN")}.${String(rem).padStart(2, "0")}`;
}

/**
 * Parses a decimal rupee input string into non-negative integer paise.
 */
export function parseRupeesToPaise(input: string): number {
  const cleaned = input.replace(/[₹,\s]/g, "").trim();
  if (!cleaned) return 0;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

/**
 * Returns today's date in YYYY-MM-DD anchored to Asia/Kolkata (IST).
 */
export function todayIstDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

export function daysAgoIstDate(daysAgo: number, now: Date = new Date()): string {
  const shifted = new Date(now.getTime() - daysAgo * 86_400_000);
  return todayIstDate(shifted);
}

export function formatDateTimeIst(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

export function hasCapability(
  capabilities: readonly CafeteriaCapability[] | undefined | null,
  required: CafeteriaCapability | readonly CafeteriaCapability[],
): boolean {
  if (!capabilities || capabilities.length === 0) return false;
  if (capabilities.includes("manage")) return true;
  if (Array.isArray(required)) {
    return required.some((cap) => capabilities.includes(cap));
  }
  return capabilities.includes(required as CafeteriaCapability);
}

export function isValidUpiReference(ref: string): boolean {
  return /^[A-Za-z0-9-]{4,40}$/.test(ref.trim());
}

const ELIGIBILITY_MESSAGES: Record<string, string> = {
  no_plan: "No active meal plan enrollment found for this person at this facility.",
  suspended: "This meal plan enrollment is currently suspended.",
  expired: "This meal plan enrollment has expired.",
  window_not_in_plan: "The selected service window is not included in the person's meal plan.",
  day_not_in_plan: "Today's day of week is not covered by this meal plan.",
  window_closed: "The selected service window is closed or outside its active schedule.",
  closed_today: "This cafeteria/mess facility is marked closed today.",
  already_issued: "A meal has already been issued for this person in this service window today.",
  not_resident: "Student is not currently an active resident in the linked hostel.",
  away: "Student is currently marked away/on leave in the M31 Hostel Mess Roster.",
  hostel_unavailable: "Hostel module (M31) could not be reached to verify boarding status. Do not guess — retry or use manager exception if authorized.",
  plan_retired: "The meal plan linked to this enrollment has been retired.",
  window_not_today: "This service window is not scheduled to operate today.",
  facility_not_active: "This facility is not currently active.",
};

export function mapEligibilityReason(reasonCode: string | null | undefined): string {
  if (!reasonCode) return "Not eligible for this meal window.";
  const normalized = reasonCode.replace(/^not_eligible:/, "").trim();
  return ELIGIBILITY_MESSAGES[normalized] ?? `Not eligible (${normalized}).`;
}

export function mapCafeteriaError(raw: unknown): string {
  if (raw instanceof CafeteriaApiError) {
    const token = `${raw.code} ${raw.detail ?? ""} ${raw.message}`.toLowerCase();
    if (token.includes("discount_over_limit")) {
      return "Discount exceeds the facility's cashier discount limit. A manager must approve or reduce the discount.";
    }
    if (token.includes("self_decision")) {
      return "Separation of duties enforced: you cannot approve, review, or decide on your own request or shift.";
    }
    if (token.includes("void_needs_manager")) {
      return "Voiding a paid order requires a manager with approval authority (different from the cashier).";
    }
    if (token.includes("exception_meal_needs_manager")) {
      return "Issuing an exception meal requires manager approval capability.";
    }
    if (token.includes("hostel_unavailable")) {
      return ELIGIBILITY_MESSAGES.hostel_unavailable ?? "Hostel module unavailable.";
    }
    if (token.includes("version_conflict") || token.includes("expected_version")) {
      return "This record was modified by another user. Refresh to load the latest version and try again.";
    }
    if (raw.status === 409) {
      // The server gives a plain reason for duplicates and linked records; without one it is a stale version.
      return raw.message && !/^Request failed \(\d+\)$/.test(raw.message)
        ? raw.message
        : "This record was modified by another user. Refresh to load the latest version and try again.";
    }
    const eligMatch = token.match(/not_eligible:([a-z_]+)/);
    if (eligMatch && eligMatch[1]) {
      return mapEligibilityReason(eligMatch[1]);
    }
    return raw.message;
  }
  if (raw instanceof Error) return raw.message;
  return "An unexpected error occurred.";
}

export interface PosCartLineInput {
  variant_id: string;
  unit_price_paise: number;
  qty: number;
  tax_bps: number;
  tax_inclusive: boolean;
}

export interface PosCartCalculation {
  gross_paise: number;
  discount_paise: number;
  net_subtotal_paise: number;
  tax_paise: number;
  total_paise: number;
  lines: Array<{
    variant_id: string;
    gross_paise: number;
    discount_paise: number;
    tax_paise: number;
    total_paise: number;
  }>;
}

/**
 * Pure client-side preview matching M32 integer-paise POS math:
 * - Gross per line = unit_price_paise * qty
 * - Order discount (bps or flat paise, capped at gross) distributed proportionally across lines,
 *   with any rounding remainder placed on the last line.
 * - Tax per line:
 *   - tax_inclusive = true: tax = round(after_discount * tax_bps / (10000 + tax_bps)), line total = after_discount
 *   - tax_inclusive = false: tax = round(after_discount * tax_bps / 10000), line total = after_discount + tax
 * Server remains authoritative on POST /orders.
 */
export function computePosCartTotals(
  lines: readonly PosCartLineInput[],
  discount?: { discount_bps?: number; discount_paise?: number },
): PosCartCalculation {
  const normalized = lines.filter((l) => l.qty > 0 && l.unit_price_paise >= 0);
  const grossList = normalized.map((l) => Math.round(l.unit_price_paise) * Math.round(l.qty));
  const grossTotal = grossList.reduce((acc, v) => acc + v, 0);

  let targetDiscount = 0;
  if (discount?.discount_paise && discount.discount_paise > 0) {
    targetDiscount = Math.min(Math.round(discount.discount_paise), grossTotal);
  } else if (discount?.discount_bps && discount.discount_bps > 0) {
    targetDiscount = Math.min(Math.round((grossTotal * discount.discount_bps) / 10000), grossTotal);
  }

  let allocatedDiscount = 0;
  const computedLines = normalized.map((line, idx) => {
    const gross = grossList[idx] ?? 0;
    let lineDiscount = 0;
    if (grossTotal > 0 && targetDiscount > 0) {
      if (idx === normalized.length - 1) {
        lineDiscount = Math.max(0, targetDiscount - allocatedDiscount);
      } else {
        lineDiscount = Math.floor((targetDiscount * gross) / grossTotal);
        allocatedDiscount += lineDiscount;
      }
    }
    const afterDiscount = Math.max(0, gross - lineDiscount);
    const bps = Math.max(0, Math.round(line.tax_bps));
    const tax = line.tax_inclusive
      ? Math.round((afterDiscount * bps) / (10000 + bps))
      : Math.round((afterDiscount * bps) / 10000);
    const total = line.tax_inclusive ? afterDiscount : afterDiscount + tax;

    return {
      variant_id: line.variant_id,
      gross_paise: gross,
      discount_paise: lineDiscount,
      tax_paise: tax,
      total_paise: total,
    };
  });

  const taxTotal = computedLines.reduce((acc, l) => acc + l.tax_paise, 0);
  const grandTotal = computedLines.reduce((acc, l) => acc + l.total_paise, 0);
  const netSubtotal = grandTotal - taxTotal;

  return {
    gross_paise: grossTotal,
    discount_paise: targetDiscount,
    net_subtotal_paise: netSubtotal,
    tax_paise: taxTotal,
    total_paise: grandTotal,
    lines: computedLines,
  };
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) and quotes CSV cells safely.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function toFormulaSafeCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<unknown>>,
): string {
  const head = headers.map(sanitizeCsvCell).join(",");
  const body = rows.map((row) => row.map(sanitizeCsvCell).join(",")).join("\n");
  return body ? `${head}\n${body}` : head;
}

export function downloadCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") {
      sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    credentials: "same-origin",
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }

  if (!res.ok) {
    const obj = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
    const errObj = (obj.error && typeof obj.error === "object" ? obj.error : obj) as Record<string, unknown>;
    const code = String(errObj.code ?? obj.code ?? `http_${res.status}`);
    const message = String(errObj.message ?? obj.message ?? `Request failed (${res.status})`);
    const detail = errObj.detail ? String(errObj.detail) : undefined;
    throw new CafeteriaApiError(res.status, code, message, detail);
  }

  if (parsed && typeof parsed === "object" && "data" in (parsed as Record<string, unknown>)) {
    return (parsed as { data: T }).data;
  }
  return parsed as T;
}

/**
 * The cafeteria routes answer list reads with a bare array, while the pages read named keys
 * ({ items }, { orders } ...). `asList` accepts either shape so a page never shows an empty list
 * just because the server sent the array form.
 */
function asList<T>(raw: unknown, key: string, extra?: Record<string, unknown>): Record<string, unknown> {
  if (Array.isArray(raw)) return { [key]: raw as T[], ...(extra ?? {}) };
  return (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
}

/**
 * Complete M32 API client covering all 63 backend route files under /api/v1/cafeteria/**
 * plus M31 hostel mess-roster integration.
 */
export const cafeteriaApi = {
  // ---- Dashboard, Reports & Audit (3 routes) ----
  getDashboard: (facilityId?: string) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/dashboard${buildQuery({ facility_id: facilityId })}`,
    ),

  getReport: (
    kind: ReportKind,
    params: { facility_id?: string; from: string; to?: string; group?: SalesGroupBy },
  ) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/reports/${encodeURIComponent(kind)}${buildQuery(params)}`,
    ),

  getAudit: (params: {
    facility_id?: string;
    from: string;
    to?: string;
    action_prefix?: string;
    limit?: number;
  }) =>
    requestJson<{ entries?: CafeteriaAuditEntry[]; rows?: CafeteriaAuditEntry[] }>(
      `/api/v1/cafeteria/audit${buildQuery(params)}`,
    ).then((r) => asList(r, "entries") as { entries?: CafeteriaAuditEntry[]; rows?: CafeteriaAuditEntry[] }),

  // ---- Setup: Facilities, Counters, Windows, Closures, Staff, Documents, Notices (10 routes) ----
  // The route returns a bare array; accept the wrapped shape too so either contract works.
  listFacilities: async (): Promise<{
    facilities?: CafeteriaFacility[];
    my_capabilities?: CafeteriaCapability[];
  }> => {
    const raw = await requestJson<
      CafeteriaFacility[] | { facilities?: CafeteriaFacility[]; my_capabilities?: CafeteriaCapability[] }
    >("/api/v1/cafeteria/facilities");
    return Array.isArray(raw) ? { facilities: raw } : raw;
  },

  saveFacility: (payload: {
    id?: string;
    code?: string;
    name?: string;
    kind?: FacilityKind;
    campus_id?: string | null;
    status?: FacilityStatus;
    expected_version?: number;
    settings?: { max_cashier_discount_bps?: number; allow_student_charge?: boolean };
  }) =>
    requestJson<CafeteriaFacility>("/api/v1/cafeteria/facilities", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getFacility: (facilityId: string) =>
    requestJson<CafeteriaFacility>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}`,
    ),

  saveCounter: (
    facilityId: string,
    payload: { id?: string; code?: string; name?: string; kind?: CounterKind; status?: "active" | "closed" },
  ) =>
    requestJson<CafeteriaCounter>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/counters`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  saveWindow: (
    facilityId: string,
    payload: {
      id?: string;
      code?: string;
      name?: string;
      starts_at?: string;
      ends_at?: string;
      days?: number[];
      status?: "active" | "closed";
    },
  ) =>
    requestJson<CafeteriaWindow>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/windows`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  setClosure: (facilityId: string, payload: { on: string; reason: string }) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/closures`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  removeClosure: (facilityId: string, on: string) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/closures${buildQuery({ on })}`,
      { method: "DELETE" },
    ),

  assignStaff: (
    facilityId: string,
    payload: { user_id: string; role: StaffRole; valid_to?: string | null },
  ) =>
    requestJson<CafeteriaStaff>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/staff`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  endStaff: (staffId: string) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/staff/${encodeURIComponent(staffId)}`,
      { method: "DELETE" },
    ),

  listDocuments: (facilityId: string) =>
    requestJson<{ documents?: CafeteriaDocument[] }>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/documents`,
    ).then((r) => asList(r, "documents") as { documents?: CafeteriaDocument[] }),

  linkDocument: (
    facilityId: string,
    payload: { document_id: string; kind: DocumentKind; valid_until?: string | null },
  ) =>
    requestJson<CafeteriaDocument>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/documents`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  unlinkDocument: (facilityId: string, docId: string) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/documents/${encodeURIComponent(docId)}`,
      { method: "DELETE" },
    ),

  sendNotice: (
    facilityId: string,
    payload: {
      kind: NoticeKind;
      audience: NoticeAudience;
      title: string;
      body: string;
      within_days?: number;
      idempotency_key: string;
    },
  ) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/notices`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  // ---- Catalogue & Menus (7 routes) ----
  listCategories: () =>
    requestJson<{ categories?: CafeteriaCategory[] }>("/api/v1/cafeteria/categories").then((r) => asList(r, "categories") as { categories?: CafeteriaCategory[] }),

  saveCategory: (payload: {
    id?: string;
    code?: string;
    name?: string;
    sort_order?: number;
    status?: "active" | "retired";
  }) =>
    requestJson<CafeteriaCategory>("/api/v1/cafeteria/categories", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listItems: (params?: { facility_id?: string; status?: ItemStatus; category_id?: string }) =>
    requestJson<{ items?: CafeteriaItem[]; allergen_notice?: string }>(
      `/api/v1/cafeteria/items${buildQuery(params ?? {})}`,
    ).then((r) => asList(r, "items") as { items?: CafeteriaItem[]; allergen_notice?: string }),

  saveItem: (payload: {
    id?: string;
    code?: string;
    name?: string;
    category_id?: string | null;
    facility_id?: string | null;
    recipe_id?: string | null;
    diet?: DietKind;
    allergens?: string[];
    nutrition?: Record<string, number>;
    tax_bps?: number;
    tax_inclusive?: boolean;
    tax_label?: string;
    reason?: string;
    expected_version?: number;
  }) =>
    requestJson<CafeteriaItem>("/api/v1/cafeteria/items", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  saveVariant: (
    itemId: string,
    payload: { id?: string; code?: string; label?: string; price_paise?: number; status?: ItemStatus },
  ) =>
    requestJson<CafeteriaVariant>(
      `/api/v1/cafeteria/items/${encodeURIComponent(itemId)}/variants`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  setItemStatus: (itemId: string, payload: { status: ItemStatus; reason?: string }) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/items/${encodeURIComponent(itemId)}/status`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  getItemVersions: (itemId: string) =>
    requestJson<{ versions?: Array<Record<string, unknown>> }>(
      `/api/v1/cafeteria/items/${encodeURIComponent(itemId)}/versions`,
    ).then((r) => asList(r, "versions") as { versions?: Array<Record<string, unknown>> }),

  getMenu: (facilityId: string, params: { from: string; to?: string; window_id?: string }) =>
    requestJson<{ entries?: CafeteriaMenuEntry[]; allergen_notice?: string }>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/menu${buildQuery(params)}`,
    ).then((r) => asList(r, "entries") as { entries?: CafeteriaMenuEntry[]; allergen_notice?: string }),

  setMenu: (
    facilityId: string,
    payload: {
      window_id: string;
      from: string;
      to?: string;
      item_ids: string[];
      planned_qty?: number | null;
      replace?: boolean;
    },
  ) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/menu`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  setMenuEntryStatus: (entryId: string, status: MenuEntryStatus) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/menu-entries/${encodeURIComponent(entryId)}/status`,
      { method: "POST", body: JSON.stringify({ status }) },
    ),

  // ---- Recipes, Production & Waste (12 routes) ----
  listRecipes: (facilityId: string) =>
    requestJson<{ recipes?: CafeteriaRecipe[] }>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/recipes`,
    ).then((r) => asList(r, "recipes") as { recipes?: CafeteriaRecipe[] }),

  saveRecipe: (payload: {
    id?: string;
    code?: string;
    name?: string;
    facility_id?: string | null;
    yield_servings?: number;
    status?: "active" | "retired";
    expected_version?: number;
    lines?: Array<{
      ingredient_name: string;
      inventory_item_id?: string | null;
      qty_per_serving: number;
      unit: RecipeUnit;
    }>;
  }) =>
    requestJson<CafeteriaRecipe>("/api/v1/cafeteria/recipes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getRecipe: (recipeId: string) =>
    requestJson<CafeteriaRecipe>(`/api/v1/cafeteria/recipes/${encodeURIComponent(recipeId)}`),

  scaleRecipe: (recipeId: string, servings: number) =>
    requestJson<{
      recipe_id?: string;
      servings?: number;
      lines?: RecipeScaleLine[];
      short_items?: RecipeScaleLine[];
    }>(`/api/v1/cafeteria/recipes/${encodeURIComponent(recipeId)}/scale${buildQuery({ servings })}`),

  planProduction: (
    facilityId: string,
    payload: {
      item_id: string;
      window_id?: string | null;
      prod_date: string;
      planned_servings: number;
      notes?: string;
    },
  ) =>
    requestJson<CafeteriaProduction>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/productions`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  listProductions: (params: {
    facility_id: string;
    from: string;
    to?: string;
    status?: ProductionStatus;
  }) =>
    requestJson<{ productions?: CafeteriaProduction[] }>(
      `/api/v1/cafeteria/productions${buildQuery(params)}`,
    ).then((r) => asList(r, "productions") as { productions?: CafeteriaProduction[] }),

  getProduction: (productionId: string) =>
    requestJson<CafeteriaProduction>(
      `/api/v1/cafeteria/productions/${encodeURIComponent(productionId)}`,
    ),

  startProduction: (productionId: string) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/productions/${encodeURIComponent(productionId)}/start`,
      { method: "POST", body: JSON.stringify({}) },
    ),

  advanceProduction: (
    productionId: string,
    payload: { to: "ready" | "serving"; produced_servings?: number },
  ) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/productions/${encodeURIComponent(productionId)}/advance`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  closeProduction: (
    productionId: string,
    payload: {
      served_servings: number;
      leftover_servings: number;
      wasted_servings: number;
      waste_reason?: string;
      returned_ingredients?: Array<{ inventory_item_id: string; qty: number }>;
    },
  ) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/productions/${encodeURIComponent(productionId)}/close`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  cancelProduction: (productionId: string, reason: string) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/productions/${encodeURIComponent(productionId)}/cancel`,
      { method: "POST", body: JSON.stringify({ reason }) },
    ),

  recordWaste: (
    facilityId: string,
    payload: {
      idempotency_key: string;
      item_id?: string | null;
      production_id?: string | null;
      qty: number;
      reason: string;
      note?: string;
    },
  ) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/waste`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  // ---- Meal Plans, Enrollments & Issuance (11 routes) ----
  listPlans: (facilityId: string) =>
    requestJson<{ plans?: CafeteriaMealPlan[] }>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/plans`,
    ).then((r) => asList(r, "plans") as { plans?: CafeteriaMealPlan[] }),

  savePlan: (
    facilityId: string,
    payload: {
      id?: string;
      code?: string;
      name?: string;
      kind?: MealPlanKind;
      window_ids?: string[];
      days?: number[];
      fee_structure_id?: string | null;
      allow_charge?: boolean;
      status?: "active" | "retired";
    },
  ) =>
    requestJson<CafeteriaMealPlan>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/plans`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  listEnrollments: (params: {
    facility_id: string;
    status?: EnrollmentStatus;
    student_id?: string;
    plan_id?: string;
    limit?: number;
    offset?: number;
  }) =>
    requestJson<{ enrollments?: CafeteriaEnrollment[] }>(
      `/api/v1/cafeteria/enrollments${buildQuery(params)}`,
    ).then((r) => asList(r, "enrollments") as { enrollments?: CafeteriaEnrollment[] }),

  enroll: (
    facilityId: string,
    payload: {
      plan_id: string;
      subject_kind: SubjectKind;
      student_id?: string | null;
      staff_user_id?: string | null;
      guest_name?: string | null;
      hostel_id?: string | null;
      valid_from?: string;
      valid_to?: string | null;
      charge_limit_paise?: number;
      sponsor_note?: string;
    },
  ) =>
    requestJson<CafeteriaEnrollment>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/enrollments`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  changeEnrollment: (
    enrollmentId: string,
    payload: {
      status?: EnrollmentStatus;
      valid_to?: string | null;
      charge_limit_paise?: number;
      reason?: string;
      expected_version?: number;
    },
  ) =>
    requestJson<CafeteriaEnrollment>(
      `/api/v1/cafeteria/enrollments/${encodeURIComponent(enrollmentId)}`,
      { method: "PATCH", body: JSON.stringify(payload) },
    ),

  billEnrollment: (enrollmentId: string) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/enrollments/${encodeURIComponent(enrollmentId)}/bill`,
      { method: "POST", body: JSON.stringify({}) },
    ),

  checkEligibility: (
    facilityId: string,
    payload: {
      window_id: string;
      subject_kind: SubjectKind;
      student_id?: string | null;
      staff_user_id?: string | null;
      guest_name?: string | null;
    },
  ) =>
    requestJson<{ eligible?: boolean; reason?: string; enrollment_id?: string; plan_name?: string }>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/eligibility`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  issueMeal: (
    facilityId: string,
    payload: {
      window_id: string;
      subject_kind: SubjectKind;
      student_id?: string | null;
      staff_user_id?: string | null;
      guest_name?: string | null;
      counter_id?: string | null;
      kind?: "entitlement" | "exception";
      reason?: string;
      idempotency_key: string;
    },
  ) =>
    requestJson<CafeteriaMealIssue>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/issues`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  listIssues: (params: { facility_id: string; date: string; window_id?: string }) =>
    requestJson<{ issues?: CafeteriaMealIssue[] }>(
      `/api/v1/cafeteria/issues${buildQuery(params)}`,
    ).then((r) => asList(r, "issues") as { issues?: CafeteriaMealIssue[] }),

  voidIssue: (issueId: string, reason: string) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/issues/${encodeURIComponent(issueId)}/void`,
      { method: "POST", body: JSON.stringify({ reason }) },
    ),

  getHostelMess: (
    hostelId: string,
    params: { facility_id: string; window_id: string; on?: string },
  ) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/hostels/${encodeURIComponent(hostelId)}/mess${buildQuery(params)}`,
    ),

  getStudentMeals: (studentId: string, params?: { from?: string; to?: string }) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/students/${encodeURIComponent(studentId)}/meals${buildQuery(params ?? {})}`,
    ),

  // ---- M31 Hostel read-only integration for mess roster ----
  listM31Hostels: async (): Promise<{ hostels?: Array<{ id: string; name: string; code?: string }> }> => {
    type H = { id: string; name: string; code?: string };
    const raw = await requestJson<H[] | { hostels?: H[] }>("/api/v1/hostel/hostels");
    return Array.isArray(raw) ? { hostels: raw } : raw;
  },

  getM31MessRoster: (hostelId: string, on?: string) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/hostel/hostels/${encodeURIComponent(hostelId)}/mess-roster${buildQuery({ on })}`,
    ),

  // ---- POS, Shifts, Orders, Refunds & Student Charges (20 routes) ----
  openShift: (
    facilityId: string,
    payload: { counter_id: string; opening_cash_paise: number; idempotency_key: string },
  ) =>
    requestJson<CafeteriaShift>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/shifts`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  listShifts: (params: {
    facility_id: string;
    from: string;
    to?: string;
    status?: "open" | "closed";
  }) =>
    requestJson<{ shifts?: CafeteriaShift[] }>(
      `/api/v1/cafeteria/shifts${buildQuery(params)}`,
    ).then((r) => asList(r, "shifts") as { shifts?: CafeteriaShift[] }),

  getShift: (shiftId: string) =>
    requestJson<CafeteriaShift>(`/api/v1/cafeteria/shifts/${encodeURIComponent(shiftId)}`),

  closeShift: (shiftId: string, payload: { counted_cash_paise: number; note?: string }) =>
    requestJson<CafeteriaShift>(
      `/api/v1/cafeteria/shifts/${encodeURIComponent(shiftId)}/close`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  reviewShift: (shiftId: string, payload: { note?: string }) =>
    requestJson<CafeteriaShift>(
      `/api/v1/cafeteria/shifts/${encodeURIComponent(shiftId)}/review`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  createOrder: (
    facilityId: string,
    payload: {
      customer_kind: SubjectKind;
      student_id?: string | null;
      staff_user_id?: string | null;
      guest_name?: string | null;
      counter_id?: string | null;
      idempotency_key: string;
      lines: Array<{ variant_id: string; qty: number }>;
      discount_bps?: number;
      discount_paise?: number;
      discount_reason?: string;
    },
  ) =>
    requestJson<CafeteriaOrder>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/orders`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  listOrders: (params: {
    facility_id: string;
    from: string;
    to?: string;
    status?: string;
    shift_id?: string;
    limit?: number;
    offset?: number;
  }) =>
    requestJson<{ orders?: CafeteriaOrder[] }>(
      `/api/v1/cafeteria/orders${buildQuery(params)}`,
    ).then((r) => asList(r, "orders") as { orders?: CafeteriaOrder[] }),

  getOrder: (orderId: string) =>
    requestJson<CafeteriaOrder>(`/api/v1/cafeteria/orders/${encodeURIComponent(orderId)}`),

  confirmOrder: (orderId: string, confirm_key: string) =>
    requestJson<CafeteriaOrder>(
      `/api/v1/cafeteria/orders/${encodeURIComponent(orderId)}/confirm`,
      { method: "POST", body: JSON.stringify({ confirm_key }) },
    ),

  payOrder: (
    orderId: string,
    payload: {
      payment_method: PaymentMethod;
      tendered_paise?: number;
      payment_reference?: string;
    },
  ) =>
    requestJson<CafeteriaOrder>(
      `/api/v1/cafeteria/orders/${encodeURIComponent(orderId)}/pay`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  checkoutOrder: (
    orderId: string,
    payload: {
      confirm_key: string;
      payment_method: PaymentMethod;
      tendered_paise?: number;
      payment_reference?: string;
    },
  ) =>
    requestJson<CafeteriaOrder>(
      `/api/v1/cafeteria/orders/${encodeURIComponent(orderId)}/checkout`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  cancelOrder: (orderId: string, reason: string) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: "POST", body: JSON.stringify({ reason }) },
    ),

  voidOrder: (orderId: string, reason: string) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/orders/${encodeURIComponent(orderId)}/void`,
      { method: "POST", body: JSON.stringify({ reason }) },
    ),

  getReceipt: (orderId: string) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/orders/${encodeURIComponent(orderId)}/receipt`,
    ),

  requestRefund: (
    orderId: string,
    payload: { amount_paise?: number; reason: string; idempotency_key: string },
  ) =>
    requestJson<CafeteriaRefund>(
      `/api/v1/cafeteria/orders/${encodeURIComponent(orderId)}/refunds`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  listRefunds: (params: {
    facility_id: string;
    status?: RefundStatus;
    from?: string;
    to?: string;
  }) =>
    requestJson<{ refunds?: CafeteriaRefund[] }>(
      `/api/v1/cafeteria/refunds${buildQuery(params)}`,
    ).then((r) => asList(r, "refunds") as { refunds?: CafeteriaRefund[] }),

  decideRefund: (refundId: string, payload: { approve: boolean; note?: string }) =>
    requestJson<CafeteriaRefund>(
      `/api/v1/cafeteria/refunds/${encodeURIComponent(refundId)}/decision`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  completeRefund: (refundId: string, payload: { payout_reference?: string }) =>
    requestJson<CafeteriaRefund>(
      `/api/v1/cafeteria/refunds/${encodeURIComponent(refundId)}/complete`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  listCharges: (facilityId: string) =>
    requestJson<{ charges?: CafeteriaStudentCharge[] }>(
      `/api/v1/cafeteria/charges${buildQuery({ facility_id: facilityId })}`,
    ).then((r) => asList(r, "charges") as { charges?: CafeteriaStudentCharge[] }),

  settleCharge: (facilityId: string, payload: { student_id: string; invoice_id: string }) =>
    requestJson<Record<string, unknown>>(
      `/api/v1/cafeteria/facilities/${encodeURIComponent(facilityId)}/charges/settle`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
};
