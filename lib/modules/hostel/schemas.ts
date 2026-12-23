import { z } from "zod";

/** Request shapes for the hostel routes. Every object is strict: an unknown field is refused. The database validates again and decides who may act. */
const uuid = z.string().uuid();
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const note = text(3, 300);
const idem = z.string().trim().min(8).max(100);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD");
const when = z.string().datetime({ offset: true });
const limit = z.coerce.number().int().min(1).max(200).optional(), offset = z.coerce.number().int().min(0).max(100000).optional();
const settings = z.object({ overdue_grace_minutes: z.number().int().min(0).max(720).optional(), missing_after_hours: z.number().int().min(1).max(72).optional() }).strict();

export const hostelCreate = z.object({ code: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/), name: text(3, 120), kind: z.enum(["boys", "girls", "mixed"]), campus_id: uuid.nullish(), settings: settings.optional() }).strict();
export const hostelUpdate = z.object({ name: text(3, 120).optional(), status: z.enum(["active", "closed"]).optional(), settings: settings.optional(), expected_version: z.number().int().min(1).optional() }).strict();
export const hostelQuery = z.object({ status: z.enum(["active", "closed"]).optional() }).strict();
export const buildingSet = z.object({ code: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/), name: text(1, 80), floors: z.number().int().min(1).max(30).optional(), status: z.enum(["active", "closed"]).optional() }).strict();
export const roomTypeSet = z.object({ code: z.string().regex(/^[a-z][a-z0-9_]{1,29}$/), name: text(2, 80), bed_capacity: z.number().int().min(1).max(20), facilities: z.array(text(1, 40)).max(20).optional(), fee_structure_id: uuid.nullish(), status: z.enum(["active", "retired"]).optional() }).strict();
export const roomSet = z.object({
  id: uuid.optional(), building_id: uuid, room_type_id: uuid, room_no: text(1, 20), floor_no: z.number().int().min(0).max(30).optional(), gender: z.enum(["male", "female"]).nullish(),
  class_labels: z.array(text(1, 40)).max(20).optional(), facilities: z.array(text(1, 40)).max(20).optional(), status: z.enum(["active", "maintenance", "closed"]).optional(), fac_location_id: uuid.nullish(),
}).strict();
export const bedsGenerate = z.object({ count: z.number().int().min(1).max(20).optional() }).strict();
export const bedStatus = z.object({ status: z.enum(["active", "out_of_service"]) }).strict();
export const staffAssign = z.object({ user_id: uuid, role: z.enum(["warden", "assistant_warden", "matron", "security", "mess_incharge"]), can_decide: z.boolean().optional(), valid_to: date.nullish() }).strict();

export const applicationCreate = z.object({ student_id: uuid, academic_session_id: uuid, hostel_id: uuid.nullish(), room_type_id: uuid.nullish(), note: text(1, 500).optional(), document_ids: z.array(uuid).max(10).optional(), idempotency_key: idem }).strict();
export const applicationQuery = z.object({ student_id: uuid.optional(), hostel_id: uuid.optional(), academic_session_id: uuid.optional(), status: z.enum(["submitted", "approved", "waitlisted", "rejected", "withdrawn", "allocated", "expired"]).optional(), limit, offset }).strict();
export const applicationDecision = z.object({ decision: z.enum(["approve", "waitlist", "reject"]), note: note.optional(), priority: z.number().int().min(0).max(100).optional() }).strict();
export const offerCreate = z.object({ bed_id: uuid.optional(), valid_from: date.optional(), valid_to: date.optional(), expires_hours: z.number().int().min(1).max(720).optional() }).strict();
export const offerRespond = z.object({ accept: z.boolean() }).strict();
export const reasonBody = z.object({ reason: text(3, 300) }).strict();
export const renewBody = z.object({ session_id: uuid, expires_hours: z.number().int().min(1).max(720).optional() }).strict();
export const allocationQuery = z.object({ student_id: uuid.optional(), hostel_id: uuid.optional(), academic_session_id: uuid.optional(), status: z.enum(["offered", "accepted", "checked_in", "checked_out", "cancelled", "expired", "transferred"]).optional(), limit, offset }).strict();
export const transferRequest = z.object({ to_bed_id: uuid, reason: text(3, 300) }).strict();
export const transferDecision = z.object({ approve: z.boolean(), note: note.optional() }).strict();
export const transferQuery = z.object({ status: z.enum(["pending", "approved", "rejected", "cancelled", "completed"]).optional() }).strict();

export const leaveCreate = z.object({ student_id: uuid, kind: z.enum(["weekend", "home", "medical", "emergency", "outing", "event"]), from_at: when, to_at: when, reason: text(3, 500), escort_name: text(2, 120).optional(), idempotency_key: idem }).strict();
export const leaveQuery = z.object({ student_id: uuid.optional(), hostel_id: uuid.optional(), status: z.enum(["requested", "approved", "rejected", "cancelled", "departed", "returned", "overdue", "missing"]).optional(), limit, offset }).strict();
export const leaveDecision = z.object({ approve: z.boolean(), note: note.optional() }).strict();
export const returnBody = z.object({ note: note.optional() }).strict();

export const rollcallOpen = z.object({ roll_date: date, session: z.enum(["morning", "evening", "night"]) }).strict();
export const rollcallMarks = z.object({ marks: z.array(z.object({ student_id: uuid, status: z.enum(["present", "absent", "late", "medical_room", "excused"]), note: text(1, 200).nullish() }).strict()).min(1).max(500) }).strict();
export const rollcallQuery = z.object({ from: date.optional(), to: date.optional() }).strict();

export const incidentCreate = z.object({
  kind: z.enum(["discipline", "safety", "health", "property", "conduct", "other"]), severity: z.enum(["low", "medium", "high", "critical"]), occurred_at: when.optional(), summary: text(5, 300), details: text(1, 3000).optional(),
  guardian_visible: z.boolean().optional(), welfare_ref: z.string().regex(/^m22:incident:[0-9a-f-]{36}$/).optional(), discipline_record_id: uuid.optional(),
  students: z.array(z.object({ student_id: uuid, role: z.enum(["involved", "victim", "witness"]).optional() }).strict()).max(20).optional(), idempotency_key: idem,
}).strict();
export const incidentUpdate = z.object({ status: z.enum(["open", "under_review", "resolved", "escalated", "closed"]).optional(), resolution: text(3, 1000).optional(), guardian_visible: z.boolean().optional(), welfare_ref: z.string().regex(/^m22:incident:[0-9a-f-]{36}$/).optional(), discipline_record_id: uuid.optional() }).strict();
export const incidentQuery = z.object({ status: z.enum(["open", "under_review", "resolved", "escalated", "closed"]).optional(), severity: z.enum(["low", "medium", "high", "critical"]).optional(), limit, offset }).strict();

export const visitorCreate = z.object({
  hostel_id: uuid, student_id: uuid, visitor_name: text(2, 120), phone: z.string().regex(/^\+91[6-9][0-9]{9}$/), relationship: text(2, 40),
  id_proof_type: z.enum(["driving_license", "pan", "voter_id", "passport", "aadhaar_masked", "school_id", "other"]), id_proof_last4: z.string().regex(/^[A-Za-z0-9]{1,4}$/).optional(), purpose: text(3, 200), expected_at: when, idempotency_key: idem,
}).strict();
export const visitorQuery = z.object({ hostel_id: uuid.optional(), student_id: uuid.optional(), status: z.enum(["requested", "approved", "rejected", "checked_in", "checked_out", "cancelled", "expired"]).optional(), limit, offset }).strict();
export const visitorDecision = z.object({ approve: z.boolean(), note: note.optional() }).strict();
export const visitorIn = z.object({ gate_visitor_id: uuid.optional() }).strict();

export const requestCreate = z.object({ hostel_id: uuid, room_id: uuid.optional(), student_id: uuid.optional(), kind: z.enum(["maintenance", "complaint", "other"]), title: text(3, 160), description: text(1, 1500).optional(), idempotency_key: idem }).strict();
export const requestQuery = z.object({ hostel_id: uuid.optional(), student_id: uuid.optional(), status: z.enum(["open", "forwarded", "resolved", "closed"]).optional(), kind: z.enum(["maintenance", "complaint", "other"]).optional(), limit }).strict();
export const requestLink = z.object({ fac_request_id: uuid.optional(), desk_ticket_id: uuid.optional() }).strict().refine((v) => v.fac_request_id || v.desk_ticket_id, "name a facilities request or a helpdesk ticket");
export const requestResolve = z.object({ status: z.enum(["resolved", "closed"]), resolution: text(3, 500) }).strict();
export const noticePublish = z.object({ title: text(3, 120), body: text(3, 1000), audience: z.enum(["guardians", "staff", "both"]).optional() }).strict();

export const REPORT_KINDS = ["occupancy", "allocations", "leaves", "attendance", "incidents", "visitors"] as const;
export const reportQuery = z.object({ hostel_id: uuid.optional(), from: date.optional(), to: date.optional() }).strict();
export const auditQuery = z.object({ hostel_id: uuid.optional(), action: z.string().regex(/^[a-z_.]{2,40}$/).optional(), limit: z.coerce.number().int().min(1).max(500).optional() }).strict();
export const rosterQuery = z.object({ on: date.optional() }).strict();
