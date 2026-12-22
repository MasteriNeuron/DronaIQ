import { z } from "zod";

/** Shapes only. The database decides who may do what, whether a record is in the person's scope, and whether the values make sense; it answers 22023 with a plain reason when they do not. */
export const idParam = z.string().uuid();
const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (max: number, min = 1) => z.string().trim().min(min).max(max);
const key = z.string().min(8).max(100);
const version = z.number().int().min(0).optional();
const paise = z.number().int().min(0).max(100_000_000_000);

export const CATEGORIES = ["electrical", "plumbing", "civil", "hvac", "it_av", "furniture", "cleaning", "safety", "grounds", "other"] as const;
const category = z.enum(CATEGORIES);
const priority = z.enum(["low", "normal", "high", "urgent"]);
const inspectionKind = z.enum(["safety", "fire", "electrical", "structural", "routine", "hygiene"]);

export const pageQuery = z.object({ limit: z.coerce.number().int().min(1).max(500).optional(), offset: z.coerce.number().int().min(0).optional() });
const filterQuery = pageQuery.extend({ campus_id: uuid.optional(), status: z.string().max(30).optional() });

export const settingsSchema = z.object({ approval_threshold_paise: paise }).strict();
export const staffSchema = z.object({ user_id: uuid, role: z.enum(["manager", "technician", "inspector"]), campus_id: uuid.nullable().optional(), team_id: uuid.nullable().optional(), skills: z.array(text(40)).max(12).optional(), action: z.enum(["grant", "revoke"]).default("grant") }).strict();
export const teamSchema = z.object({ id: uuid.optional(), campus_id: uuid.nullable().optional(), name: text(80, 2).optional(), lead_user_id: uuid.nullable().optional(), active: z.boolean().optional() }).strict();
export const vendorUserSchema = z.object({ vendor_id: uuid, user_id: uuid, action: z.enum(["grant", "revoke"]).default("grant") }).strict();

export const locationSchema = z.object({
  campus_id: uuid.nullable().optional(), parent_id: uuid.nullable().optional(), kind: z.enum(["building", "floor", "room", "area", "outdoor"]).optional(), code: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/).optional(), name: text(120, 2).optional(),
  floor_no: z.number().int().min(-5).max(60).nullable().optional(), capacity: z.number().int().min(0).max(5000).nullable().optional(), use_type: z.string().max(60).nullable().optional(), safety_critical: z.boolean().optional(), status: z.enum(["active", "closed"]).optional(), expected_version: version,
}).strict();
export const locationListQuery = pageQuery.extend({ campus_id: uuid.optional(), parent_id: uuid.optional(), kind: z.string().max(20).optional(), condition: z.string().max(20).optional() });
export const conditionSchema = z.object({ condition: z.enum(["good", "fair", "poor", "unsafe"]), note: z.string().max(200).optional() }).strict();
export const assetQuery = pageQuery.extend({ campus_id: uuid.optional(), condition: z.string().max(20).optional(), warranty_expiring_days: z.coerce.number().int().min(0).max(1000).optional(), q: z.string().max(80).optional() });
export const contractSchema = z.object({
  campus_id: uuid.nullable().optional(), vendor_id: uuid.optional(), asset_id: uuid.optional(), location_id: uuid.optional(), kind: z.enum(["amc", "warranty", "service"]).optional(), title: text(160, 3).optional(), starts_on: day.optional(), ends_on: day.optional(),
  cost_paise: paise.optional(), reminder_days: z.number().int().min(0).max(365).optional(), document_ref: z.string().max(60).optional(), status: z.enum(["active", "ended"]).optional(),
}).strict();
export const contractQuery = z.object({ status: z.string().max(20).optional(), expiring_days: z.coerce.number().int().min(0).max(1000).optional() });

export const requestSchema = z.object({
  idempotency_key: key, location_id: uuid.optional(), asset_id: uuid.optional(), category, priority: priority.optional(), title: text(160, 3), description: z.string().max(2000).optional(), safety_risk: z.boolean().optional(),
  desk_ticket_id: uuid.optional(), incident_ref: z.string().regex(/^m22:incident:[0-9a-f-]{36}$/).optional(),
}).strict();
export const requestQuery = filterQuery.extend({ priority: z.string().max(10).optional(), mine: z.enum(["true", "false"]).optional() });
export const decisionSchema = z.object({ decision: z.enum(["approve", "reject", "duplicate"]), note: z.string().max(500).optional() }).strict();
export const approvalSchema = z.object({ decision: z.enum(["approve", "reject"]), note: z.string().max(500).optional() }).strict();
export const noteSchema = z.object({ note: text(500, 3) }).strict();
export const cancelSchema = z.object({ note: z.string().max(500).optional() }).strict();

export const workOrderSchema = z.object({
  idempotency_key: key, request_id: uuid.optional(), location_id: uuid.optional(), asset_id: uuid.optional(), kind: z.enum(["corrective", "preventive"]).optional(), category: category.optional(), priority: priority.optional(), title: text(160, 3).optional(),
  description: z.string().max(2000).optional(), safety_critical: z.boolean().optional(), estimated_cost_paise: paise.optional(), vendor_id: uuid.optional(), assigned_team_id: uuid.optional(), assigned_user_id: uuid.optional(),
  due_by: z.string().max(40).optional(), scheduled_for: day.optional(), downtime: z.object({ impact: z.enum(["unavailable", "degraded"]).optional(), reason: text(300, 3).optional() }).strict().optional(),
}).strict();
export const workOrderQuery = filterQuery.extend({ priority: z.string().max(10).optional(), kind: z.string().max(30).optional(), location_id: uuid.optional(), asset_id: uuid.optional(), mine: z.enum(["true", "false"]).optional(), open_only: z.enum(["true", "false"]).optional() });
export const assignSchema = z.object({ assigned_user_id: uuid.optional(), assigned_team_id: uuid.optional(), vendor_id: uuid.optional(), expected_version: version }).strict();
export const transitionSchema = z.object({ action: z.enum(["start", "hold", "resume", "complete", "close", "reopen", "cancel"]), note: z.string().max(2000).optional(), warranty_claim: z.boolean().optional(), expected_version: version }).strict();
export const emergencySchema = z.object({
  idempotency_key: key, location_id: uuid.optional(), asset_id: uuid.optional(), title: text(160, 3), description: z.string().max(2000).optional(), category: category.optional(), impact: z.enum(["unavailable", "degraded"]).optional(),
  injury: z.boolean().optional(), mark_unsafe: z.boolean().optional(),
}).strict();
export const downtimeSchema = z.object({ location_id: uuid.optional(), asset_id: uuid.optional(), impact: z.enum(["unavailable", "degraded"]).optional(), reason: text(300, 3) }).strict();
export const availabilityQuery = z.object({ from: z.string().max(40).optional(), to: z.string().max(40).optional(), campus_id: uuid.optional() });

export const checklistSchema = z.object({ id: uuid.optional(), campus_id: uuid.nullable().optional(), name: text(120, 3).optional(), kind: z.enum(["safety", "preventive", "inspection"]).optional(), items: z.array(z.object({ label: text(200, 3), critical: z.boolean().optional() }).strict()).min(1).max(60), active: z.boolean().optional() }).strict();
export const scheduleSchema = z.object({
  kind: z.enum(["preventive", "inspection"]).optional(), title: text(160, 3).optional(), location_id: uuid.optional(), asset_id: uuid.optional(), category: category.optional(), priority: priority.optional(), inspection_kind: inspectionKind.optional(),
  interval_days: z.number().int().min(1).max(730).optional(), lead_days: z.number().int().min(0).max(60).optional(), next_due_on: day.optional(), checklist_id: uuid.optional(), team_id: uuid.optional(), estimated_cost_paise: paise.optional(), active: z.boolean().optional(),
}).strict();
export const scheduleQuery = z.object({ active: z.enum(["true", "false"]).optional(), kind: z.string().max(20).optional() });
export const runSchema = z.object({ on: day.optional() }).strict();
export const inspectionScheduleSchema = z.object({ idempotency_key: key, location_id: uuid.optional(), asset_id: uuid.optional(), kind: inspectionKind.optional(), due_on: day.optional(), checklist_id: uuid.optional(), inspector_id: uuid.optional() }).strict();
export const inspectionCompleteSchema = z.object({ results: z.array(z.object({ result: z.enum(["pass", "fail", "na"]), note: z.string().max(300).optional() }).strict()).min(1).max(60), notes: z.string().max(1500).optional() }).strict();
export const inspectionQuery = filterQuery.extend({ outcome: z.string().max(20).optional(), mine: z.enum(["true", "false"]).optional() });
export const complianceSchema = z.object({
  campus_id: uuid.nullable().optional(), location_id: uuid.optional(), kind: z.enum(["fire_noc", "electrical_safety", "lift_certificate", "structural_audit", "water_quality", "pest_control", "building_licence", "boiler_pressure", "other"]).optional(), title: text(160, 3).optional(),
  authority: z.string().max(160).optional(), issued_on: day.optional(), expires_on: day.optional(), reminder_days: z.number().int().min(0).max(365).optional(), document_ref: z.string().max(60).optional(), status: z.enum(["active", "revoked"]).optional(),
}).strict();
export const complianceQuery = z.object({ campus_id: uuid.optional(), expiring_days: z.coerce.number().int().min(0).max(1000).optional(), kind: z.string().max(30).optional() });

export const partRequestSchema = z.object({ idempotency_key: key, wo_id: uuid, item_id: uuid, location_id: uuid, quantity: z.number().positive().max(100000), note: z.string().max(300).optional() }).strict();
export const partReturnSchema = z.object({ idempotency_key: key, quantity: z.number().positive().max(100000) }).strict();
export const partQuery = filterQuery.extend({ wo_id: uuid.optional() });
export const costSchema = z.object({ idempotency_key: key, wo_id: uuid, kind: z.enum(["labour", "vendor", "other"]), amount_paise: paise, description: z.string().max(300).optional(), invoice_ref: z.string().max(60).optional(), document_ref: z.string().max(60).optional(), cost_date: day.optional() }).strict();
export const costQuery = filterQuery.extend({ wo_id: uuid.optional(), category: z.string().max(20).optional() });
export const postSchema = z.object({ expense_account_id: uuid, payable_account_id: uuid, entry_date: day.optional() }).strict();
export const budgetSchema = z.object({ campus_id: uuid.nullable().optional(), year_label: z.string().regex(/^\d{4}-\d{2}$/), category, amount_paise: paise }).strict();
export const budgetQuery = z.object({ year_label: z.string().regex(/^\d{4}-\d{2}$/).optional(), campus_id: uuid.optional() });
export const docLinkSchema = z.object({ entity_kind: z.enum(["work_order", "inspection", "contract", "compliance", "request", "location"]), entity_id: uuid, document_ref: z.string().regex(/^m25:doc:[0-9a-f-]{36}$/), doc_kind: z.enum(["inspection_report", "warranty", "invoice", "photo", "certificate", "service_report", "other"]).optional(), label: z.string().max(120).optional() }).strict();
export const dashboardQuery = z.object({ campus_id: uuid.optional() });
export const reportQuery = z.object({ from: day.optional(), to: day.optional(), campus_id: uuid.optional() });
export const auditQuery = pageQuery.extend({ entity_kind: z.string().max(20).optional(), entity_id: uuid.optional(), campus_id: uuid.optional(), actor_user_id: uuid.optional(), from: z.string().max(40).optional(), to: z.string().max(40).optional() });
export const maintenanceSchema = z.object({ on: day.optional() }).strict();
