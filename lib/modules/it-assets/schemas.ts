import { z } from "zod";

/** Request shapes for the Module 36 routes. Every object is strict: an unknown field is refused. The database validates again and decides who may act. No field here can carry a password, unlock code or licence key. */
const uuid = z.string().uuid();
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const reason = text(5, 300);
const idem = z.string().trim().min(8).max(100);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD");
const stamp = z.string().datetime({ offset: true });
const limit = z.coerce.number().int().min(1).max(200).optional(), offset = z.coerce.number().int().min(0).max(100000).optional();
const bool = z.enum(["true", "false"]).transform((v) => v === "true");

export const DUTY_ROLES = ["it_admin", "campus_it_admin", "asset_manager", "technician", "classroom_coordinator", "department_manager", "finance_viewer", "auditor", "external_technician"] as const;
export const dutyAssign = z.object({ user_id: uuid, role: z.enum(DUTY_ROLES), campus_id: uuid.nullish(), expires_at: stamp.nullish() }).strict();
export const settingsSave = z.object({ allow_student_assignment: z.boolean() }).strict();

export const ASSET_TYPES = ["desktop", "laptop", "tablet", "chromebook", "interactive_panel", "projector", "display", "printer", "scanner", "server", "network_switch", "wifi_ap", "av_equipment", "lab_computer", "other"] as const;
const CONDITIONS = ["new", "good", "fair", "poor", "damaged"] as const;
const tagRe = /^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/, serialRe = /^[A-Za-z0-9][A-Za-z0-9._/-]{2,59}$/;
export const assetCreate = z.object({
  campus_id: uuid, asset_tag: z.string().regex(tagRe), name: text(2, 120), description: text(1, 600).optional(), type: z.enum(ASSET_TYPES), type_label: text(2, 60).optional(),
  manufacturer: text(1, 80).optional(), model: text(1, 80).optional(), serial_no: z.string().regex(serialRe).optional(), purchase_date: date.optional(), commissioned_on: date.optional(),
  warranty_expires_on: date.optional(), warranty_note: text(1, 300).optional(), vendor_id: uuid.optional(), purchase_ref: text(1, 80).optional(), fixed_asset_id: uuid.optional(),
  location_id: uuid.optional(), location_note: text(1, 200).optional(), condition: z.enum(CONDITIONS).optional(), op_status: z.enum(["operational", "degraded", "down", "unavailable"]).optional(),
  lifecycle: z.enum(["received", "registered"]).optional(), idempotency_key: idem.optional(),
}).strict().refine((v) => v.type !== "other" || v.type_label !== undefined, { message: "say what kind of device it is", path: ["type_label"] });
export const assetFromFixed = z.object({ type: z.enum(ASSET_TYPES), type_label: text(2, 60).optional(), campus_id: uuid.optional(), location_id: uuid.optional(), lifecycle: z.enum(["received", "registered"]).optional(), condition: z.enum(CONDITIONS).optional(), purchase_ref: text(1, 80).optional() }).strict();
export const assetUpdate = z.object({
  name: text(2, 120).optional(), description: text(1, 600).nullish(), manufacturer: text(1, 80).nullish(), model: text(1, 80).nullish(), purchase_date: date.nullish(), commissioned_on: date.nullish(),
  warranty_expires_on: date.nullish(), warranty_note: text(1, 300).nullish(), vendor_id: uuid.nullish(), purchase_ref: text(1, 80).nullish(), location_note: text(1, 200).nullish(),
  condition: z.enum(CONDITIONS).optional(), op_status: z.enum(["operational", "degraded", "down", "unavailable"]).optional(), expected_version: z.number().int().min(1).optional(),
}).strict();
export const assetCorrect = z.object({ field: z.enum(["asset_tag", "serial_no", "manufacturer"]), value: text(1, 80), reason }).strict();
export const duplicatesQuery = z.object({ serial_no: z.string().max(60).optional(), asset_tag: z.string().max(40).optional() }).strict();
export const assetsQuery = z.object({ campus_id: uuid.optional(), type: z.enum(ASSET_TYPES).optional(), lifecycle: z.string().max(30).optional(), location_id: uuid.optional(), q: text(1, 60).optional(), limit, offset }).strict();
export const transition = z.object({ to: z.enum(["registered", "configured", "available", "in_service", "under_repair", "unavailable"]), reason: text(3, 300).optional(), expected_version: z.number().int().min(1).optional() }).strict();
export const inspection = z.object({ condition: z.enum(CONDITIONS), end_of_life: z.boolean().optional(), replace_recommended: z.boolean().optional(), note: text(1, 400).optional() }).strict();
export const retireRequest = z.object({ reason }).strict();
export const retireDecide = z.object({ approve: z.boolean(), note: text(3, 300).optional() }).strict();
export const dispose = z.object({ wipe_status: z.enum(["not_applicable", "confirmed", "not_confirmed"]), wipe_ref: text(3, 100).optional(), method: text(2, 100) }).strict();
export const relocate = z.object({ location_id: uuid, reason: text(3, 300) }).strict();

// ---- assignment ----
const assignBase = {
  kind: z.enum(["staff", "room", "lab", "student"]), staff_id: uuid.optional(), location_id: uuid.optional(), student_id: uuid.optional(), issue_condition: z.enum(CONDITIONS).optional(),
  accessories: z.array(text(1, 60)).max(15).optional(), reason: text(5, 300).optional(), override: z.boolean().optional(), idempotency_key: idem,
};
const kindMatches = (v: { kind: string; staff_id?: string; location_id?: string; student_id?: string }) => (v.kind === "staff" ? !!v.staff_id : v.kind === "student" ? !!v.student_id : !!v.location_id);
export const assign = z.object(assignBase).strict().refine(kindMatches, { message: "give the person or room that matches the kind", path: ["kind"] });
export const transfer = z.object({ ...assignBase, reason: text(5, 300), to_campus_id: uuid.optional(), return_condition: z.enum(CONDITIONS).optional() }).strict().refine(kindMatches, { message: "give the person or room that matches the kind", path: ["kind"] });
export const returnDevice = z.object({ return_condition: z.enum(CONDITIONS), note: text(1, 300).optional() }).strict();
export const ack = z.object({ on_behalf: z.boolean().optional() }).strict();
export const assignmentsQuery = z.object({ status: z.enum(["active", "returned", "transferred"]).optional(), asset_id: uuid.optional(), limit, offset }).strict();

// ---- classrooms and labs ----
export const roomSave = z.object({ location_id: uuid, kind: z.enum(["classroom", "smart_classroom", "lab", "other"]), config_note: text(1, 400).optional(), network_asset_id: uuid.nullish() }).strict();
export const roomsQuery = z.object({ campus_id: uuid.optional(), kind: z.enum(["classroom", "smart_classroom", "lab", "other"]).optional() }).strict();
export const readiness = z.object({ display_ok: z.boolean(), audio_ok: z.boolean(), network_ok: z.boolean(), power_ok: z.boolean(), note: text(1, 300).optional() }).strict();

// ---- service desk ----
export const ticketCreate = z.object({
  asset_id: uuid.nullish(), campus_id: uuid.optional(), kind: z.enum(["fault", "support_request", "repair"]).optional(), priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  title: text(3, 150), description: text(1, 800).optional(), facilities_request_id: uuid.optional(), idempotency_key: idem,
}).strict();
export const ticketAssign = z.object({ technician_user_id: uuid }).strict();
export const ticketProgress = z.object({
  status: z.enum(["diagnosing", "awaiting_vendor", "repaired"]).optional(), diagnosis: text(1, 800).optional(), vendor_id: uuid.nullish(), vendor_ref: text(1, 80).optional(), replace_recommended: z.boolean().optional(),
  resolution: text(1, 800).optional(), downtime_from: stamp.optional(), note: text(1, 300).optional(), expected_version: z.number().int().min(1).optional(),
}).strict();
export const ticketVerify = z.object({ vendor_rating: z.number().int().min(1).max(5).optional(), vendor_note: text(1, 300).optional() }).strict();
export const ticketClose = z.object({ cancel: z.boolean().optional(), note: text(3, 300).optional() }).strict();
export const ticketNote = z.object({ body: text(2, 800) }).strict();
export const ticketsQuery = z.object({ status: z.enum(["open", "assigned", "diagnosing", "awaiting_vendor", "repaired", "verified", "closed", "cancelled"]).optional(), asset_id: uuid.optional(), mine: bool.optional(), limit, offset }).strict();

// ---- warranty, AMC, vendors ----
export const contractSave = z.object({
  id: uuid.optional(), campus_id: uuid, kind: z.enum(["extended_warranty", "amc", "support"]).optional(), asset_id: uuid.optional(), vendor_id: uuid.optional(), provider_name: text(2, 120).optional(),
  reference: text(1, 80).optional(), coverage: text(1, 400).optional(), contact_ref: text(1, 120).optional(), starts_on: date.optional(), ends_on: date.optional(), remind_days: z.number().int().min(1).max(365).optional(),
  status: z.enum(["active", "expired", "cancelled"]).optional(),
}).strict().refine((v) => v.id !== undefined || (v.kind && v.starts_on && v.ends_on), { message: "a new contract needs a kind, start and end", path: ["kind"] });
export const contractsQuery = z.object({ status: z.enum(["active", "expired", "cancelled"]).optional(), asset_id: uuid.optional() }).strict();
export const expiringQuery = z.object({ days: z.coerce.number().int().min(1).max(365).optional() }).strict();
export const vendorReview = z.object({ rating: z.number().int().min(1).max(5), note: text(1, 300).optional(), ticket_id: uuid.optional() }).strict();

// ---- software and licences ----
export const softwareSave = z.object({ id: uuid.optional(), name: text(2, 120).optional(), publisher: text(1, 120).optional(), version: text(1, 40).optional(), category: z.enum(["operating_system", "application", "security", "learning", "utility", "other"]).optional(), status: z.enum(["active", "retired"]).optional() }).strict()
  .refine((v) => v.id !== undefined || v.name !== undefined, { message: "a new software item needs a name", path: ["name"] });
/** A licence keeps only the NAME of its entry in the school's secret manager. A licence key itself is refused. */
export const secretRef = z.string().regex(/^[a-z0-9][a-z0-9:/_-]{2,99}$/, "the name of a secret manager entry, never the key itself");
export const licenceSave = z.object({
  id: uuid.optional(), software_id: uuid.optional(), campus_id: uuid.optional(), licence_type: z.enum(["per_device", "per_user", "site", "subscription", "open_source"]).optional(), seats: z.number().int().min(1).max(1000000).optional(),
  valid_from: date.optional(), valid_to: date.optional(), vendor_id: uuid.optional(), purchase_ref: text(1, 80).optional(), secret_ref: secretRef.nullish(), remind_days: z.number().int().min(1).max(365).optional(),
  status: z.enum(["active", "expired", "cancelled"]).optional(),
}).strict().refine((v) => v.id !== undefined || (v.software_id && v.licence_type), { message: "a new licence needs the software and a type", path: ["software_id"] });
export const licencesQuery = z.object({ software_id: uuid.optional() }).strict();
export const installRecord = z.object({ asset_id: uuid.optional(), user_id: uuid.optional() }).strict().refine((v) => !!v.asset_id || !!v.user_id, { message: "a device or a user", path: ["asset_id"] });

// ---- security ----
export const posture = z.object({
  encryption: z.enum(["unknown", "enabled", "disabled"]).optional(), os_name: text(1, 60).optional(), os_version: text(1, 60).optional(), patch_status: z.enum(["unknown", "current", "behind", "critical"]).optional(),
  endpoint_protection: z.enum(["unknown", "active", "inactive", "absent"]).optional(), compliance: z.enum(["unknown", "compliant", "non_compliant"]).optional(), risk_class: z.enum(["unclassified", "low", "medium", "high"]).optional(), last_checkin: stamp.optional(),
}).strict();
export const incidentReport = z.object({ kind: z.enum(["lost", "stolen", "compromised", "other"]), security_ref: text(1, 80).optional(), note: text(1, 400).optional() }).strict();
export const incidentResolve = z.object({ status: z.enum(["confirmed", "recovered", "closed"]), note: text(3, 300).optional(), lift_restriction: z.boolean().optional() }).strict();
export const incidentsQuery = z.object({ status: z.enum(["reported", "confirmed", "recovered", "closed"]).optional() }).strict();
export const revocationRequest = z.object({ reason: text(3, 300) }).strict();
export const revocationDecide = z.object({ actioned: z.boolean(), note: text(3, 300) }).strict();

// ---- verification audits ----
export const auditCreate = z.object({ campus_id: uuid, name: text(3, 120), scope_type: z.enum(ASSET_TYPES).optional(), due_on: date.optional() }).strict();
export const auditAssign = z.object({ user_id: uuid, location_id: uuid.optional() }).strict();
export const auditVerify = z.object({ result: z.enum(["verified", "missing", "condition_issue"]), found_location_id: uuid.optional(), found_serial: z.string().max(60).optional(), condition: z.enum(CONDITIONS).optional(), note: text(1, 300).optional() }).strict();
export const auditResolve = z.object({ resolution: text(5, 300) }).strict();
export const auditsQuery = z.object({ status: z.enum(["draft", "open", "submitted", "approved", "closed"]).optional() }).strict();

// ---- documents, reports, audit ----
export const documentLink = z.object({ ref_type: z.enum(["asset", "contract", "licence", "ticket"]), ref_id: uuid, document_id: uuid, kind: z.enum(["invoice", "warranty", "contract", "licence", "service_report", "disposal", "other"]) }).strict();
export const documentsQuery = z.object({ ref_type: z.enum(["asset", "contract", "licence", "ticket"]), ref_id: uuid }).strict();
export const reportQuery = z.object({ campus_id: uuid.optional() }).strict();
export const auditViewQuery = z.object({ asset_id: uuid.optional(), limit: z.coerce.number().int().min(1).max(500).optional() }).strict();
