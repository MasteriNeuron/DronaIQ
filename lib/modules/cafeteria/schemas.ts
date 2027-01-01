import { z } from "zod";

/** Request shapes for the cafeteria routes. Every object is strict: an unknown field is refused. The database validates again and decides who may act. */
const uuid = z.string().uuid();
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const reason = text(3, 300);
const idem = z.string().trim().min(8).max(100);
/** Codes for windows, variants, recipes and plans are lowercase in the database; a wrong one is refused here with a reason instead of failing later. */
const lcode = (min: number, max: number) => z.string().regex(new RegExp(`^[a-z][a-z0-9_]{${min - 1},${max - 1}}$`), "use lowercase letters, digits and underscores, starting with a letter");
const code = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD");
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "a time as HH:MM");
const days = z.array(z.number().int().min(1).max(7)).min(1).max(7);
const paise = z.number().int().min(0).max(100_000_000);
const bps = z.number().int().min(0).max(10000);
const limit = z.coerce.number().int().min(1).max(200).optional(), offset = z.coerce.number().int().min(0).max(100000).optional();
const subject = z.enum(["student", "staff", "guest"]);
const kinds = z.enum(["student", "staff", "guest"]);
const guest = text(2, 80);

export const facilitySave = z.object({
  id: uuid.optional(), code: code.optional(), name: text(2, 120).optional(), kind: z.enum(["cafeteria", "mess", "snack_counter"]).optional(), campus_id: uuid.nullish(),
  status: z.enum(["active", "suspended", "closed"]).optional(), expected_version: z.number().int().min(1).optional(),
  settings: z.object({ max_cashier_discount_bps: bps.optional(), allow_student_charge: z.boolean().optional() }).strict().optional(),
}).strict();
export const counterSave = z.object({ id: uuid.optional(), code: code.optional(), name: text(2, 80).optional(), kind: z.enum(["pos", "kitchen", "serving"]).optional(), status: z.enum(["active", "closed"]).optional() }).strict();
export const windowSave = z.object({ id: uuid.optional(), code: lcode(2, 30).optional(), name: text(2, 80).optional(), starts_at: hhmm.optional(), ends_at: hhmm.optional(), days: days.optional(), status: z.enum(["active", "retired"]).optional() }).strict();
export const closureSet = z.object({ on: date, reason }).strict();
export const closureRemove = z.object({ on: date }).strict();
export const staffAssign = z.object({ user_id: uuid, role: z.enum(["manager", "mess_manager", "kitchen", "cashier", "inventory", "auditor"]), valid_to: date.nullish() }).strict();

export const categorySave = z.object({ id: uuid.optional(), code: z.string().regex(/^[a-z][a-z0-9_]{1,29}$/, "use lowercase letters, digits and underscores").optional(), name: text(2, 80).optional(), sort_order: z.number().int().min(0).max(1000).optional(), status: z.enum(["active", "retired"]).optional() }).strict();
export const itemSave = z.object({
  id: uuid.optional(), code: code.optional(), name: text(2, 120).optional(), category_id: uuid.nullish(), facility_id: uuid.nullish(), recipe_id: uuid.nullish(),
  diet: z.enum(["veg", "non_veg", "egg", "vegan", "jain", "other"]).optional(), allergens: z.array(text(2, 40)).max(20).optional(), nutrition: z.record(z.string(), z.number().min(0).max(100000)).optional(),
  tax_bps: bps.optional(), tax_inclusive: z.boolean().optional(), tax_label: text(1, 30).optional(), reason: reason.optional(), expected_version: z.number().int().min(1).optional(),
}).strict();
export const variantSave = z.object({ id: uuid.optional(), code: lcode(1, 20).optional(), label: text(1, 60).optional(), price_paise: paise.optional(), status: z.enum(["active", "disabled", "archived"]).optional() }).strict();
export const itemStatus = z.object({ status: z.enum(["active", "disabled", "archived"]), reason: reason.optional() }).strict();
export const itemQuery = z.object({ facility_id: uuid.optional(), status: z.enum(["active", "disabled", "archived"]).optional(), category_id: uuid.optional() }).strict();
export const menuSet = z.object({ window_id: uuid, from: date, to: date.optional(), item_ids: z.array(uuid).min(1).max(200), planned_qty: z.number().int().min(0).max(100000).nullish(), replace: z.boolean().optional() }).strict();
export const menuEntryStatus = z.object({ status: z.enum(["available", "sold_out", "cancelled"]) }).strict();
export const menuQuery = z.object({ from: date, to: date.optional(), window_id: uuid.optional() }).strict();

export const recipeSave = z.object({
  id: uuid.optional(), code: lcode(2, 40).optional(), name: text(2, 120).optional(), facility_id: uuid.nullish(), yield_servings: z.number().int().min(1).max(100000).optional(),
  status: z.enum(["active", "retired"]).optional(), expected_version: z.number().int().min(1).optional(),
  lines: z.array(z.object({ ingredient_name: text(2, 120), inventory_item_id: uuid.nullish(), qty_per_serving: z.number().positive().max(100000), unit: z.enum(["pcs", "box", "kg", "liter", "pack", "set"]) }).strict()).max(60).optional(),
}).strict();
export const recipeScale = z.object({ servings: z.coerce.number().int().min(1).max(100000) }).strict();
export const productionPlan = z.object({ item_id: uuid, window_id: uuid.nullish(), prod_date: date, planned_servings: z.number().int().min(1).max(100000), notes: text(1, 300).optional() }).strict();
export const productionAdvance = z.object({ to: z.enum(["ready", "serving"]), produced_servings: z.number().int().min(0).max(100000).optional() }).strict();
export const productionClose = z.object({
  served_servings: z.number().int().min(0).max(100000), leftover_servings: z.number().int().min(0).max(100000), wasted_servings: z.number().int().min(0).max(100000), waste_reason: text(3, 200).optional(),
  returned_ingredients: z.array(z.object({ inventory_item_id: uuid, qty: z.number().positive().max(100000) }).strict()).max(60).optional(),
}).strict();
export const reasonBody = z.object({ reason }).strict();
export const productionQuery = z.object({ facility_id: uuid, from: date, to: date.optional(), status: z.enum(["planned", "in_preparation", "ready", "serving", "closed", "cancelled"]).optional() }).strict();
export const wasteRecord = z.object({ idempotency_key: idem, item_id: uuid.nullish(), production_id: uuid.nullish(), qty: z.number().int().min(1).max(100000), reason: text(3, 200), note: text(1, 300).optional() }).strict();

export const planSave = z.object({
  id: uuid.optional(), code: lcode(2, 40).optional(), name: text(2, 120).optional(), kind: z.enum(["hostel", "day_scholar", "staff", "guest", "sponsored", "subsidised"]).optional(),
  window_ids: z.array(uuid).max(20).optional(), days: days.optional(), fee_structure_id: uuid.nullish(), allow_charge: z.boolean().optional(), status: z.enum(["active", "retired"]).optional(),
}).strict();
export const enroll = z.object({
  plan_id: uuid, subject_kind: subject, student_id: uuid.nullish(), staff_user_id: uuid.nullish(), guest_name: guest.nullish(), hostel_id: uuid.nullish(),
  valid_from: date.optional(), valid_to: date.nullish(), charge_limit_paise: paise.optional(), sponsor_note: text(2, 200).optional(),
}).strict();
export const enrollmentChange = z.object({ status: z.enum(["active", "suspended", "cancelled", "expired"]).optional(), valid_to: date.nullish(), charge_limit_paise: paise.optional(), reason: reason.optional(), expected_version: z.number().int().min(1).optional() }).strict();
export const enrollmentQuery = z.object({ facility_id: uuid, status: z.enum(["active", "suspended", "cancelled", "expired"]).optional(), student_id: uuid.optional(), plan_id: uuid.optional(), limit, offset }).strict();
export const eligibility = z.object({ window_id: uuid, subject_kind: subject, student_id: uuid.nullish(), staff_user_id: uuid.nullish(), guest_name: guest.nullish() }).strict();
export const issueMeal = z.object({
  window_id: uuid, subject_kind: subject, student_id: uuid.nullish(), staff_user_id: uuid.nullish(), guest_name: guest.nullish(), counter_id: uuid.nullish(),
  kind: z.enum(["entitlement", "exception"]).optional(), reason: reason.optional(), idempotency_key: idem,
}).strict();
export const issuesQuery = z.object({ facility_id: uuid, date, window_id: uuid.optional() }).strict();
export const hostelMessQuery = z.object({ facility_id: uuid, window_id: uuid, on: date.optional() }).strict();
export const studentMealsQuery = z.object({ from: date.optional(), to: date.optional() }).strict();

export const shiftOpen = z.object({ counter_id: uuid, opening_cash_paise: paise, idempotency_key: idem }).strict();
export const shiftClose = z.object({ counted_cash_paise: paise, note: text(3, 300).optional() }).strict();
export const shiftReview = z.object({ note: text(3, 300).optional() }).strict();
export const shiftQuery = z.object({ facility_id: uuid, from: date, to: date.optional(), status: z.enum(["open", "closed"]).optional() }).strict();
export const orderCreate = z.object({
  customer_kind: kinds, student_id: uuid.nullish(), staff_user_id: uuid.nullish(), guest_name: guest.nullish(), counter_id: uuid.nullish(), idempotency_key: idem,
  lines: z.array(z.object({ variant_id: uuid, qty: z.number().int().min(1).max(100) }).strict()).min(1).max(40),
  discount_bps: bps.optional(), discount_paise: paise.optional(), discount_reason: reason.optional(),
}).strict();
const pay = { payment_method: z.enum(["cash", "upi_manual", "student_charge"]), tendered_paise: paise.optional(), payment_reference: z.string().regex(/^[A-Za-z0-9-]{4,40}$/).optional() };
export const orderConfirm = z.object({ confirm_key: idem }).strict();
export const orderPay = z.object(pay).strict();
export const orderCheckout = z.object({ confirm_key: idem, ...pay }).strict();
export const refundRequest = z.object({ amount_paise: z.number().int().min(1).max(100_000_000).optional(), reason, idempotency_key: idem }).strict();
export const refundDecision = z.object({ approve: z.boolean(), note: text(3, 300).optional() }).strict();
export const refundComplete = z.object({ payout_reference: z.string().regex(/^[A-Za-z0-9-]{4,40}$/).optional() }).strict();
export const refundQuery = z.object({ facility_id: uuid, status: z.enum(["requested", "approved", "rejected", "completed"]).optional(), from: date.optional(), to: date.optional() }).strict();
export const orderQuery = z.object({
  facility_id: uuid, from: date, to: date.optional(), status: z.string().regex(/^[a-z_]{3,20}$/).optional(), shift_id: uuid.optional(), limit, offset,
}).strict();
export const chargeSettle = z.object({ student_id: uuid, invoice_id: uuid }).strict();
export const facilityQuery = z.object({ facility_id: uuid }).strict();

export const REPORTS = ["sales", "popular_items", "entitlement_utilisation", "hostel_mess", "customer_mix", "production", "waste", "ingredient_consumption", "food_cost_margin", "shifts", "refunds_voids", "campus_performance"] as const;
export const reportQuery = z.object({ facility_id: uuid.optional(), from: date, to: date.optional(), group: z.enum(["day", "month", "campus", "facility", "counter", "window", "method"]).optional() }).strict();
export const dashboardQuery = z.object({ facility_id: uuid.optional() }).strict();
export const auditQuery = z.object({ facility_id: uuid.optional(), from: date, to: date.optional(), action_prefix: z.string().regex(/^[a-z_.]{2,40}$/).optional(), limit }).strict();
export const announce = z.object({ kind: z.enum(["menu", "plan_reminder", "service_change"]), audience: z.enum(["enrolled", "expiring", "staff"]), title: text(3, 120), body: text(3, 600), within_days: z.number().int().min(1).max(60).optional(), idempotency_key: idem }).strict();
export const documentLink = z.object({ document_id: uuid, kind: z.enum(["licence", "food_safety", "inspection", "pest_control", "other"]), valid_until: date.nullish() }).strict();
