import { ApiError } from "@/lib/api/errors";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import * as S from "./schemas";

type Any = Record<string, unknown>;
type Q = Record<string, string | undefined>;
export interface FacilitiesCtx { tenantId: string; userId: string; role: string }

/** A database refusal becomes a safe API error. A 403 never says which rule refused; a 404 is used for anything out of the person's scope so existence is not revealed. */
export function mapFacilitiesError(e: unknown): never {
  if (e instanceof ApiError) throw e;
  if (e instanceof RpcError) {
    switch (e.code) {
      case "42501": throw new ApiError(403, "forbidden", "You do not have access to this record");
      case "P0404": throw new ApiError(404, "not_found", "That record was not found");
      case "P0409": throw new ApiError(409, "conflict", e.message.replace(/^.*?: /, ""));
      case "P0414": throw new ApiError(429, "rate_limited", e.message.replace(/^.*?: /, ""));
      case "22023": throw new ApiError(422, "invalid_value", e.message.replace(/^.*?: /, ""));
      default: throw new ApiError(500, "server_error");
    }
  }
  throw e;
}

/** Facilities and maintenance. The person always comes from the session; the database checks role, facility designation, campus, contractor assignment and approval rules on every call. */
export function createFacilitiesService(db: Rpc) {
  const run = async <T = Any>(fn: string, args: Record<string, unknown>): Promise<T> => { try { return await call<T>(db, fn, args); } catch (e) { return mapFacilitiesError(e); } };
  const base = (c: FacilitiesCtx) => ({ p_tenant_id: c.tenantId, p_actor_id: c.userId });
  const id = (raw: unknown) => S.idParam.parse(raw);
  const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  const split = <T extends { expected_version?: number }>(b: T) => { const { expected_version, ...rest } = b; return { rest: clean(rest as Any), v: expected_version ?? null }; };
  return {
    settings: { get: (c: FacilitiesCtx) => run("facility_settings_v1", base(c)), save: (c: FacilitiesCtx, body: unknown) => run("facility_settings_v1", { ...base(c), p: clean(S.settingsSchema.parse(body)) }) },
    staff: { list: (c: FacilitiesCtx) => run("facility_staff_list_v1", base(c)), save: (c: FacilitiesCtx, body: unknown) => run("facility_staff_save_v1", { ...base(c), p: clean(S.staffSchema.parse(body)) }) },
    teams: { list: (c: FacilitiesCtx) => run("facility_team_list_v1", base(c)), save: (c: FacilitiesCtx, body: unknown, teamId?: string) => run("facility_team_save_v1", { ...base(c), p: clean({ ...S.teamSchema.parse(body), ...(teamId ? { id: id(teamId) } : {}) }) }) },
    vendors: { list: (c: FacilitiesCtx) => run("facility_vendor_list_v1", base(c)), saveLogin: (c: FacilitiesCtx, body: unknown) => run("facility_vendor_user_save_v1", { ...base(c), p: clean(S.vendorUserSchema.parse(body)) }) },
    locations: {
      list: (c: FacilitiesCtx, q: Q) => run("facility_location_list_v1", { ...base(c), p: clean(S.locationListQuery.parse(q)) }),
      get: (c: FacilitiesCtx, lid: string) => run("facility_location_get_v1", { ...base(c), p_location_id: id(lid) }),
      create: (c: FacilitiesCtx, body: unknown) => { const { rest, v } = split(S.locationSchema.parse(body)); return run("facility_location_save_v1", { ...base(c), p: rest, p_expected_version: v }); },
      update: (c: FacilitiesCtx, lid: string, body: unknown) => { const { rest, v } = split(S.locationSchema.parse(body)); return run("facility_location_save_v1", { ...base(c), p: { ...rest, id: id(lid) }, p_expected_version: v }); },
      setCondition: (c: FacilitiesCtx, lid: string, body: unknown) => { const b = S.conditionSchema.parse(body); return run("facility_condition_set_v1", { ...base(c), p_location_id: id(lid), p_condition: b.condition, p_note: b.note ?? null }); },
    },
    assets: { list: (c: FacilitiesCtx, q: Q) => run("facility_asset_list_v1", { ...base(c), p: clean(S.assetQuery.parse(q)) }) },
    contracts: {
      list: (c: FacilitiesCtx, q: Q) => run("facility_contract_list_v1", { ...base(c), p: clean(S.contractQuery.parse(q)) }),
      save: (c: FacilitiesCtx, body: unknown, cid?: string) => run("facility_contract_save_v1", { ...base(c), p: clean({ ...S.contractSchema.parse(body), ...(cid ? { id: id(cid) } : {}) }) }),
    },
    requests: {
      list: (c: FacilitiesCtx, q: Q) => run("facility_request_list_v1", { ...base(c), p: clean(S.requestQuery.parse(q)) }),
      get: (c: FacilitiesCtx, rid: string) => run("facility_request_get_v1", { ...base(c), p_request_id: id(rid) }),
      submit: (c: FacilitiesCtx, body: unknown) => run("facility_request_submit_v1", { ...base(c), p: clean(S.requestSchema.parse(body)) }),
      decide: (c: FacilitiesCtx, rid: string, body: unknown) => { const b = S.decisionSchema.parse(body); return run("facility_request_decide_v1", { ...base(c), p_request_id: id(rid), p_decision: b.decision, p_note: b.note ?? null }); },
      cancel: (c: FacilitiesCtx, rid: string, body: unknown) => run("facility_request_cancel_v1", { ...base(c), p_request_id: id(rid), p_note: S.cancelSchema.parse(body ?? {}).note ?? null }),
    },
    workOrders: {
      list: (c: FacilitiesCtx, q: Q) => run("facility_wo_list_v1", { ...base(c), p: clean(S.workOrderQuery.parse(q)) }),
      get: (c: FacilitiesCtx, wid: string) => run("facility_wo_get_v1", { ...base(c), p_wo_id: id(wid) }),
      create: (c: FacilitiesCtx, body: unknown) => run("facility_wo_create_v1", { ...base(c), p: clean(S.workOrderSchema.parse(body)) }),
      approve: (c: FacilitiesCtx, wid: string, body: unknown) => { const b = S.approvalSchema.parse(body); return run("facility_wo_approve_v1", { ...base(c), p_wo_id: id(wid), p_decision: b.decision, p_note: b.note ?? null }); },
      assign: (c: FacilitiesCtx, wid: string, body: unknown) => { const { rest, v } = split(S.assignSchema.parse(body)); return run("facility_wo_assign_v1", { ...base(c), p_wo_id: id(wid), p: rest, p_expected_version: v }); },
      transition: (c: FacilitiesCtx, wid: string, body: unknown) => { const { action, ...rest } = S.transitionSchema.parse(body); return run("facility_wo_transition_v1", { ...base(c), p_wo_id: id(wid), p_action: action, p: clean(rest) }); },
      note: (c: FacilitiesCtx, wid: string, body: unknown) => run("facility_wo_note_v1", { ...base(c), p_wo_id: id(wid), p_note: S.noteSchema.parse(body).note }),
      reviewEmergency: (c: FacilitiesCtx, wid: string, body: unknown) => run("facility_emergency_review_v1", { ...base(c), p_wo_id: id(wid), p_note: S.noteSchema.parse(body).note }),
    },
    emergencies: { declare: (c: FacilitiesCtx, body: unknown) => run("facility_emergency_declare_v1", { ...base(c), p: clean(S.emergencySchema.parse(body)) }) },
    downtime: {
      open: (c: FacilitiesCtx, body: unknown) => run("facility_downtime_open_v1", { ...base(c), p: clean(S.downtimeSchema.parse(body)) }),
      close: (c: FacilitiesCtx, did: string) => run("facility_downtime_close_v1", { ...base(c), p_downtime_id: id(did) }),
      availability: (c: FacilitiesCtx, q: Q) => run("facility_availability_report_v1", { ...base(c), p: clean(S.availabilityQuery.parse(q)) }),
    },
    checklists: { list: (c: FacilitiesCtx) => run("facility_checklist_list_v1", base(c)), save: (c: FacilitiesCtx, body: unknown, cid?: string) => run("facility_checklist_save_v1", { ...base(c), p: clean({ ...S.checklistSchema.parse(body), ...(cid ? { id: id(cid) } : {}) }) }) },
    schedules: {
      list: (c: FacilitiesCtx, q: Q) => run("facility_schedule_list_v1", { ...base(c), p: clean(S.scheduleQuery.parse(q)) }),
      save: (c: FacilitiesCtx, body: unknown, sid?: string) => run("facility_schedule_save_v1", { ...base(c), p: clean({ ...S.scheduleSchema.parse(body), ...(sid ? { id: id(sid) } : {}) }) }),
      run: (c: FacilitiesCtx, body: unknown) => run("facility_schedule_run_v1", { ...base(c), p_on: S.runSchema.parse(body ?? {}).on ?? null }),
    },
    inspections: {
      list: (c: FacilitiesCtx, q: Q) => run("facility_inspection_list_v1", { ...base(c), p: clean(S.inspectionQuery.parse(q)) }),
      get: (c: FacilitiesCtx, iid: string) => run("facility_inspection_get_v1", { ...base(c), p_inspection_id: id(iid) }),
      schedule: (c: FacilitiesCtx, body: unknown) => run("facility_inspection_schedule_v1", { ...base(c), p: clean(S.inspectionScheduleSchema.parse(body)) }),
      start: (c: FacilitiesCtx, iid: string) => run("facility_inspection_start_v1", { ...base(c), p_inspection_id: id(iid) }),
      complete: (c: FacilitiesCtx, iid: string, body: unknown) => run("facility_inspection_complete_v1", { ...base(c), p_inspection_id: id(iid), p: clean(S.inspectionCompleteSchema.parse(body)) }),
    },
    compliance: {
      list: (c: FacilitiesCtx, q: Q) => run("facility_compliance_list_v1", { ...base(c), p: clean(S.complianceQuery.parse(q)) }),
      save: (c: FacilitiesCtx, body: unknown, cid?: string) => run("facility_compliance_save_v1", { ...base(c), p: clean({ ...S.complianceSchema.parse(body), ...(cid ? { id: id(cid) } : {}) }) }),
    },
    parts: {
      list: (c: FacilitiesCtx, q: Q) => run("facility_part_list_v1", { ...base(c), p: clean(S.partQuery.parse(q)) }),
      request: (c: FacilitiesCtx, body: unknown) => run("facility_part_request_v1", { ...base(c), p: clean(S.partRequestSchema.parse(body)) }),
      decide: (c: FacilitiesCtx, pid: string, body: unknown) => { const b = S.approvalSchema.parse(body); return run("facility_part_decide_v1", { ...base(c), p_part_id: id(pid), p_decision: b.decision, p_note: b.note ?? null }); },
      issue: (c: FacilitiesCtx, pid: string) => run("facility_part_issue_v1", { ...base(c), p_part_id: id(pid) }),
      return: (c: FacilitiesCtx, pid: string, body: unknown) => { const b = S.partReturnSchema.parse(body); return run("facility_part_return_v1", { ...base(c), p_part_id: id(pid), p_quantity: b.quantity, p_idempotency_key: b.idempotency_key }); },
    },
    costs: {
      list: (c: FacilitiesCtx, q: Q) => run("facility_cost_list_v1", { ...base(c), p: clean(S.costQuery.parse(q)) }),
      add: (c: FacilitiesCtx, body: unknown) => run("facility_cost_add_v1", { ...base(c), p: clean(S.costSchema.parse(body)) }),
      decide: (c: FacilitiesCtx, cid: string, body: unknown) => { const b = S.approvalSchema.parse(body); return run("facility_cost_decide_v1", { ...base(c), p_cost_id: id(cid), p_decision: b.decision, p_note: b.note ?? null }); },
      post: (c: FacilitiesCtx, cid: string, body: unknown) => run("facility_cost_post_v1", { ...base(c), p_cost_id: id(cid), p: clean(S.postSchema.parse(body)) }),
    },
    budgets: { save: (c: FacilitiesCtx, body: unknown) => run("facility_budget_save_v1", { ...base(c), p: clean(S.budgetSchema.parse(body)) }), report: (c: FacilitiesCtx, q: Q) => run("facility_budget_report_v1", { ...base(c), p: clean(S.budgetQuery.parse(q)) }) },
    documents: { link: (c: FacilitiesCtx, body: unknown) => run("facility_doc_link_v1", { ...base(c), p: clean(S.docLinkSchema.parse(body)) }), remove: (c: FacilitiesCtx, did: string) => run("facility_doc_remove_v1", { ...base(c), p_doc_id: id(did) }) },
    dashboard: (c: FacilitiesCtx, q: Q) => run("facility_dashboard_v1", { ...base(c), p: clean(S.dashboardQuery.parse(q)) }),
    report: (c: FacilitiesCtx, q: Q) => run("facility_report_v1", { ...base(c), p: clean(S.reportQuery.parse(q)) }),
    audit: (c: FacilitiesCtx, q: Q) => run("facility_audit_list_v1", { ...base(c), p: clean(S.auditQuery.parse(q)) }),
    maintenance: (c: FacilitiesCtx, body: unknown) => run("facility_maintenance_v1", { ...base(c), p_on: S.maintenanceSchema.parse(body ?? {}).on ?? null }),
  };
}
