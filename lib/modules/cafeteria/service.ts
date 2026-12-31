import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import * as s from "./schemas";

/**
 * Module 32 over the database functions. The database decides who may act (M27 roles, M28 campus, the person's cafeteria duty, separation of duties on
 * discounts, voids, refunds and shift review, M4's family rule) and refuses decisions on your own request. This layer validates request shapes, takes the
 * school and the person from the session (never from the body), and turns a refused decision into HTTP 403. It stores nothing and logs no private text.
 */
export interface CafeteriaActor { tenantId: string; userId: string }
type J = Record<string, unknown>;
const parse = <T>(schema: { parse(v: unknown): T }, v: unknown): T => schema.parse(v ?? {});
const allowed = <T>(r: T): T => { if (r && typeof r === "object" && "denied" in (r as J) && (r as J).denied) throw new ApiError(403, "forbidden", String((r as J).denied)); return r; };
const n = <T>(v: T | undefined): T | null => (v === undefined ? null : v);

export function createCafeteriaService(db: Rpc) {
  const a = (x: CafeteriaActor) => ({ p_tenant_id: x.tenantId, p_actor_id: x.userId });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rd = <T = any>(fn: string, args: Record<string, unknown>) => call<T>(db, fn, args);

  return {
    // set-up
    facilities: (x: CafeteriaActor) => rd("caf_facilities_v1", a(x)),
    saveFacility: async (x: CafeteriaActor, b: unknown) => allowed(await rd("caf_facility_save_v1", { ...a(x), p: parse(s.facilitySave, b) })),
    facility: (x: CafeteriaActor, id: string) => rd("caf_facility_get_v1", { ...a(x), p_facility_id: id }),
    saveCounter: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_counter_save_v1", { ...a(x), p_facility_id: id, p: parse(s.counterSave, b) }),
    saveWindow: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_window_save_v1", { ...a(x), p_facility_id: id, p: parse(s.windowSave, b) }),
    setClosure: (x: CafeteriaActor, id: string, b: unknown) => { const v = parse(s.closureSet, b); return rd("caf_closure_set_v1", { ...a(x), p_facility_id: id, p_on: v.on, p_reason: v.reason }); },
    removeClosure: (x: CafeteriaActor, id: string, q: unknown) => rd("caf_closure_remove_v1", { ...a(x), p_facility_id: id, p_on: parse(s.closureRemove, q).on }),
    assignStaff: (x: CafeteriaActor, id: string, b: unknown) => { const v = parse(s.staffAssign, b); return rd("caf_staff_assign_v1", { ...a(x), p_facility_id: id, p_user_id: v.user_id, p_role: v.role, p_valid_to: n(v.valid_to) }); },
    endStaff: (x: CafeteriaActor, staffId: string) => rd("caf_staff_end_v1", { ...a(x), p_staff_id: staffId }),

    // catalogue and menus
    categories: (x: CafeteriaActor) => rd("caf_categories_v1", a(x)),
    saveCategory: (x: CafeteriaActor, b: unknown) => rd("caf_category_save_v1", { ...a(x), p: parse(s.categorySave, b) }),
    items: (x: CafeteriaActor, q: unknown) => { const v = parse(s.itemQuery, q); return rd("caf_items_v1", { ...a(x), p_facility_id: n(v.facility_id), p_status: n(v.status), p_category_id: n(v.category_id) }); },
    saveItem: (x: CafeteriaActor, b: unknown) => {
      const p = parse(s.itemSave, b);
      // The catalogue needs a category on every new item; say so plainly instead of failing in the database.
      if (!p.id && !p.category_id) throw new ApiError(422, "invalid_value", "Choose a category for a new item.");
      return rd("caf_item_save_v1", { ...a(x), p });
    },
    saveVariant: async (x: CafeteriaActor, itemId: string, b: unknown) => allowed(await rd("caf_variant_save_v1", { ...a(x), p_item_id: itemId, p: parse(s.variantSave, b) })),
    setItemStatus: (x: CafeteriaActor, itemId: string, b: unknown) => { const v = parse(s.itemStatus, b); return rd("caf_item_status_v1", { ...a(x), p_item_id: itemId, p_status: v.status, p_reason: n(v.reason) }); },
    itemVersions: (x: CafeteriaActor, itemId: string) => rd("caf_item_versions_v1", { ...a(x), p_item_id: itemId }),
    setMenu: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_menu_set_v1", { ...a(x), p_facility_id: id, p: parse(s.menuSet, b) }),
    setMenuEntryStatus: (x: CafeteriaActor, entryId: string, b: unknown) => rd("caf_menu_entry_status_v1", { ...a(x), p_entry_id: entryId, p_status: parse(s.menuEntryStatus, b).status }),
    menu: (x: CafeteriaActor, id: string, q: unknown) => { const v = parse(s.menuQuery, q); return rd("caf_menu_v1", { ...a(x), p_facility_id: id, p_from: v.from, p_to: n(v.to), p_window_id: n(v.window_id) }); },

    // recipes and kitchen
    recipes: (x: CafeteriaActor, id: string) => rd("caf_recipes_v1", { ...a(x), p_facility_id: id }),
    saveRecipe: (x: CafeteriaActor, b: unknown) => rd("caf_recipe_save_v1", { ...a(x), p: parse(s.recipeSave, b) }),
    recipe: (x: CafeteriaActor, id: string) => rd("caf_recipe_get_v1", { ...a(x), p_recipe_id: id }),
    scaleRecipe: (x: CafeteriaActor, id: string, q: unknown) => rd("caf_recipe_scale_v1", { ...a(x), p_recipe_id: id, p_servings: parse(s.recipeScale, q).servings }),
    planProduction: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_production_plan_v1", { ...a(x), p_facility_id: id, p: parse(s.productionPlan, b) }),
    productions: (x: CafeteriaActor, q: unknown) => { const v = parse(s.productionQuery, q); return rd("caf_productions_v1", { ...a(x), p_facility_id: v.facility_id, p_from: v.from, p_to: n(v.to), p_status: n(v.status) }); },
    production: (x: CafeteriaActor, id: string) => rd("caf_production_get_v1", { ...a(x), p_production_id: id }),
    startProduction: (x: CafeteriaActor, id: string) => rd("caf_production_start_v1", { ...a(x), p_production_id: id }),
    advanceProduction: (x: CafeteriaActor, id: string, b: unknown) => { const v = parse(s.productionAdvance, b); return rd("caf_production_advance_v1", { ...a(x), p_production_id: id, p_to: v.to, p_produced: n(v.produced_servings) }); },
    closeProduction: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_production_close_v1", { ...a(x), p_production_id: id, p: parse(s.productionClose, b) }),
    cancelProduction: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_production_cancel_v1", { ...a(x), p_production_id: id, p_reason: parse(s.reasonBody, b).reason }),
    recordWaste: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_waste_record_v1", { ...a(x), p_facility_id: id, p: parse(s.wasteRecord, b) }),

    // entitlements and meal issue
    plans: (x: CafeteriaActor, id: string) => rd("caf_plans_v1", { ...a(x), p_facility_id: id }),
    savePlan: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_plan_save_v1", { ...a(x), p_facility_id: id, p: parse(s.planSave, b) }),
    enrollments: (x: CafeteriaActor, q: unknown) => {
      const v = parse(s.enrollmentQuery, q);
      return rd("caf_enrollments_v1", { ...a(x), p_facility_id: v.facility_id, p_status: n(v.status), p_student_id: n(v.student_id), p_plan_id: n(v.plan_id), p_limit: v.limit ?? 100, p_offset: v.offset ?? 0 });
    },
    enroll: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_enroll_v1", { ...a(x), p_facility_id: id, p: parse(s.enroll, b) }),
    changeEnrollment: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_enrollment_change_v1", { ...a(x), p_enrollment_id: id, p: parse(s.enrollmentChange, b) }),
    billEnrollment: (x: CafeteriaActor, id: string) => rd("caf_enrollment_bill_v1", { ...a(x), p_enrollment_id: id }),
    eligibility: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_eligibility_v1", { ...a(x), p_facility_id: id, p: parse(s.eligibility, b) }),
    issueMeal: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_issue_meal_v1", { ...a(x), p_facility_id: id, p: parse(s.issueMeal, b) }),
    voidIssue: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_issue_void_v1", { ...a(x), p_issue_id: id, p_reason: parse(s.reasonBody, b).reason }),
    issues: (x: CafeteriaActor, q: unknown) => { const v = parse(s.issuesQuery, q); return rd("caf_issues_v1", { ...a(x), p_facility_id: v.facility_id, p_date: v.date, p_window_id: n(v.window_id) }); },
    /** M31 contract: boarders for a hostel, read live from hst_mess_roster_v1. Fails honestly if the hostel module cannot answer. */
    hostelMess: (x: CafeteriaActor, hostelId: string, q: unknown) => { const v = parse(s.hostelMessQuery, q); return rd("caf_hostel_mess_v1", { ...a(x), p_facility_id: v.facility_id, p_hostel_id: hostelId, p_window_id: v.window_id, p_on: n(v.on) }); },
    studentMeals: (x: CafeteriaActor, studentId: string, q: unknown) => { const v = parse(s.studentMealsQuery, q); return rd("caf_student_meals_v1", { ...a(x), p_student_id: studentId, p_from: n(v.from), p_to: n(v.to) }); },

    // point of sale
    openShift: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_shift_open_v1", { ...a(x), p_facility_id: id, p: parse(s.shiftOpen, b) }),
    closeShift: (x: CafeteriaActor, id: string, b: unknown) => { const v = parse(s.shiftClose, b); return rd("caf_shift_close_v1", { ...a(x), p_shift_id: id, p_counted_cash_paise: v.counted_cash_paise, p_note: n(v.note) }); },
    reviewShift: async (x: CafeteriaActor, id: string, b: unknown) => allowed(await rd("caf_shift_review_v1", { ...a(x), p_shift_id: id, p_note: n(parse(s.shiftReview, b).note) })),
    shift: (x: CafeteriaActor, id: string) => rd("caf_shift_get_v1", { ...a(x), p_shift_id: id }),
    shifts: (x: CafeteriaActor, q: unknown) => { const v = parse(s.shiftQuery, q); return rd("caf_shifts_v1", { ...a(x), p_facility_id: v.facility_id, p_from: v.from, p_to: n(v.to), p_status: n(v.status) }); },
    createOrder: async (x: CafeteriaActor, id: string, b: unknown) => allowed(await rd("caf_order_create_v1", { ...a(x), p_facility_id: id, p: parse(s.orderCreate, b) })),
    confirmOrder: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_order_confirm_v1", { ...a(x), p_order_id: id, p_confirm_key: parse(s.orderConfirm, b).confirm_key }),
    payOrder: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_order_pay_v1", { ...a(x), p_order_id: id, p: parse(s.orderPay, b) }),
    checkoutOrder: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_order_checkout_v1", { ...a(x), p_order_id: id, p: parse(s.orderCheckout, b) }),
    cancelOrder: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_order_cancel_v1", { ...a(x), p_order_id: id, p_reason: parse(s.reasonBody, b).reason }),
    voidOrder: async (x: CafeteriaActor, id: string, b: unknown) => allowed(await rd("caf_order_void_v1", { ...a(x), p_order_id: id, p_reason: parse(s.reasonBody, b).reason })),
    requestRefund: async (x: CafeteriaActor, id: string, b: unknown) => allowed(await rd("caf_refund_request_v1", { ...a(x), p_order_id: id, p: parse(s.refundRequest, b) })),
    decideRefund: async (x: CafeteriaActor, id: string, b: unknown) => { const v = parse(s.refundDecision, b); return allowed(await rd("caf_refund_decide_v1", { ...a(x), p_refund_id: id, p_approve: v.approve, p_note: n(v.note) })); },
    completeRefund: async (x: CafeteriaActor, id: string, b: unknown) => allowed(await rd("caf_refund_complete_v1", { ...a(x), p_refund_id: id, p_payout_reference: n(parse(s.refundComplete, b).payout_reference) })),
    refunds: (x: CafeteriaActor, q: unknown) => { const v = parse(s.refundQuery, q); return rd("caf_refunds_v1", { ...a(x), p_facility_id: v.facility_id, p_status: n(v.status), p_from: n(v.from), p_to: n(v.to) }); },
    order: (x: CafeteriaActor, id: string) => rd("caf_order_get_v1", { ...a(x), p_order_id: id }),
    orders: (x: CafeteriaActor, q: unknown) => {
      const v = parse(s.orderQuery, q);
      return rd("caf_orders_v1", { ...a(x), p_facility_id: v.facility_id, p_from: v.from, p_to: n(v.to), p_status: n(v.status), p_shift_id: n(v.shift_id), p_limit: v.limit ?? 100, p_offset: v.offset ?? 0 });
    },
    receipt: (x: CafeteriaActor, id: string) => rd("caf_receipt_v1", { ...a(x), p_order_id: id }),
    charges: (x: CafeteriaActor, q: unknown) => rd("caf_charges_v1", { ...a(x), p_facility_id: parse(s.facilityQuery, q).facility_id }),
    settleCharge: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_charge_settle_v1", { ...a(x), p_facility_id: id, p: parse(s.chargeSettle, b) }),

    // reports, dashboard, audit, notices, documents
    report: (x: CafeteriaActor, kind: string, q: unknown) => {
      if (!(s.REPORTS as readonly string[]).includes(kind)) throw new ApiError(404, "not_found", "unknown report");
      const v = parse(s.reportQuery, q);
      return rd("caf_report_v1", { ...a(x), p_report: kind, p_facility_id: n(v.facility_id), p_from: v.from, p_to: n(v.to), p_group: n(v.group) });
    },
    dashboard: (x: CafeteriaActor, q: unknown) => rd("caf_dashboard_v1", { ...a(x), p_facility_id: n(parse(s.dashboardQuery, q).facility_id) }),
    audit: (x: CafeteriaActor, q: unknown) => { const v = parse(s.auditQuery, q); return rd("caf_audit_v1", { ...a(x), p_facility_id: n(v.facility_id), p_from: v.from, p_to: n(v.to), p_action_prefix: n(v.action_prefix), p_limit: v.limit ?? 200 }); },
    announce: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_announce_v1", { ...a(x), p_facility_id: id, p: parse(s.announce, b) }),
    linkDocument: (x: CafeteriaActor, id: string, b: unknown) => rd("caf_document_link_v1", { ...a(x), p_facility_id: id, p: parse(s.documentLink, b) }),
    unlinkDocument: (x: CafeteriaActor, id: string, documentId: string) => rd("caf_document_unlink_v1", { ...a(x), p_facility_id: id, p_document_id: documentId }),
    documents: (x: CafeteriaActor, id: string) => rd("caf_documents_v1", { ...a(x), p_facility_id: id }),
    /** Cron: expire meal plans past their end date and tell the family once. */
    sweep: () => rd("caf_sweep_v1", {}),
  };
}
export type CafeteriaService = ReturnType<typeof createCafeteriaService>;
