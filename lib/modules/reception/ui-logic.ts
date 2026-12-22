/** Pure helpers for the reception screens. No network, no React: tested on their own. */
export { todayIst, addDays, newKey } from "@/lib/modules/family/ui-logic";

export const KIND_LABEL: Record<string, string> = {
  walk_in: "Walk-in", appointment: "Appointment", guardian: "Parent / guardian", contractor: "Contractor", delivery: "Delivery", vendor: "Vendor", interview: "Interview", official: "Official visit",
};
export const KIND_OPTIONS = Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }));
export const ID_PROOF_OPTIONS = [
  { value: "driving_license", label: "Driving licence" }, { value: "pan", label: "PAN card" }, { value: "voter_id", label: "Voter ID" },
  { value: "passport", label: "Passport" }, { value: "school_id", label: "School / work ID" }, { value: "other", label: "Other photo ID" },
];
export const DOC_KIND_OPTIONS = [
  { value: "id_proof", label: "ID proof" }, { value: "work_permit", label: "Work permit" }, { value: "insurance", label: "Insurance" },
  { value: "delivery_challan", label: "Delivery challan" }, { value: "appointment_letter", label: "Appointment letter" }, { value: "other", label: "Other" },
];
export const PICKUP_METHOD_LABEL: Record<string, string> = {
  otp_verified: "Code sent to the guardian's app", guardian_in_person: "Guardian here in person, photo ID checked", parent_phone_confirmed: "Guardian confirmed by phone", written_note_verified: "Signed note checked",
};
export const STATUS_LABEL: Record<string, string> = {
  expected: "Expected", pending_host_approval: "Waiting for approval", checked_in: "On campus", checked_out: "Left", denied: "Declined", cancelled: "Cancelled",
  pending_approval: "Waiting for approval", approved: "Approved", exited: "Released",
};

/** Kinds that need a person to be met at a set time, and kinds where a host is optional. */
export const NEEDS_APPOINTMENT = new Set(["appointment", "interview", "official"]);
export const IS_SCHEDULED_KIND = new Set(["appointment", "interview", "official", "contractor", "vendor"]);

export interface VisitDraft {
  kind: string; name: string; phone: string; purpose: string; campusId: string; hostId: string; company: string; items: string; zone: string; vehicle: string;
  date: string; startTime: string; durationMin: string; validUntil: string; studentId: string; guardianId: string;
}
export const emptyDraft = (today: string, campusId = ""): VisitDraft => ({
  kind: "walk_in", name: "", phone: "", purpose: "", campusId, hostId: "", company: "", items: "", zone: "", vehicle: "", date: today, startTime: "", durationMin: "30", validUntil: "", studentId: "", guardianId: "",
});

const digits = (s: string) => s.replace(/\D/g, "");
/** A readable list of what is missing, in the order the form shows it. Empty means the draft can be sent. */
export function checkVisitDraft(d: VisitDraft, needsCampus: boolean): Record<string, string> {
  const e: Record<string, string> = {};
  const guardian = d.kind === "guardian";
  if (guardian) {
    if (!d.studentId) e.studentId = "Find and choose the student first";
    if (!d.guardianId) e.guardianId = "Choose the guardian from the student's family";
  } else {
    if (d.name.trim().length < 2) e.name = "Enter the visitor's name";
    if (digits(d.phone).length < 7) e.phone = "Enter a phone number of at least 7 digits";
  }
  if (d.purpose.trim().length < 2) e.purpose = "Say why they are visiting";
  if (needsCampus && !d.campusId && !guardian) e.campusId = "Choose the campus";
  if (NEEDS_APPOINTMENT.has(d.kind) && !d.hostId) e.hostId = "Choose who they are meeting";
  if (NEEDS_APPOINTMENT.has(d.kind) && (!d.date || !d.startTime)) e.startTime = "Choose the date and time";
  if (d.startTime && !d.date) e.date = "Choose the date";
  if (d.validUntil && d.date && d.validUntil < d.date) e.validUntil = "Cannot end before it starts";
  if (d.durationMin && !/^\d{1,3}$/.test(d.durationMin)) e.durationMin = "Minutes, up to 999";
  return e;
}

/** India has one time zone (+05:30): a date and a time typed at the desk become one instant. */
export function istInstant(date: string, time: string, plusMin = 0): string {
  const base = Date.parse(`${date}T${time}:00+05:30`) + plusMin * 60_000;
  return new Date(base).toISOString();
}

/** The body the API wants, built from the form. Fields that do not apply to the kind are left out. */
export function visitBody(d: VisitDraft): Record<string, unknown> {
  const b: Record<string, unknown> = { visit_kind: d.kind, purpose: d.purpose.trim() };
  if (d.kind === "guardian") { b.student_id = d.studentId; b.guardian_id = d.guardianId; }
  else { b.visitor_name = d.name.trim(); b.phone = d.phone.trim(); }
  if (d.campusId) b.campus_id = d.campusId;
  if (d.hostId) b.host_staff_id = d.hostId;
  if (d.company.trim()) b.company_name = d.company.trim();
  if (d.items.trim()) b.item_description = d.items.trim();
  if (d.zone.trim()) b.access_zone = d.zone.trim();
  if (d.vehicle.trim()) b.vehicle_no = d.vehicle.trim();
  if (d.startTime && d.date) {
    b.expected_start = istInstant(d.date, d.startTime);
    b.expected_end = istInstant(d.date, d.startTime, Math.max(5, Number(d.durationMin) || 30));
    if (d.validUntil) b.valid_until = d.validUntil;
  }
  return b;
}

export interface PickupDraft { guardianId: string; authorizationId: string; method: string; reason: string }
/** The person to collect is chosen from the family list, never typed. */
export function checkPickupDraft(d: PickupDraft, studentId: string): Record<string, string> {
  const e: Record<string, string> = {};
  if (!studentId) e.student = "Find and choose the student";
  if (!d.guardianId && !d.authorizationId) e.person = "Choose who is collecting from the list";
  if (d.reason.trim().length < 2) e.reason = "Say why the student is leaving early";
  return e;
}
/** Which methods the desk may offer for this person. A code needs a guardian with an app account; a third party must show ID. */
export function allowedMethods(p: { hasApp: boolean; thirdParty: boolean }): string[] {
  if (p.thirdParty) return ["guardian_in_person", "written_note_verified"];
  return p.hasApp ? ["otp_verified", "guardian_in_person", "parent_phone_confirmed", "written_note_verified"] : ["guardian_in_person", "parent_phone_confirmed", "written_note_verified"];
}
/** What the next step for a pass is, and whether the desk (not a principal) may do it. */
export function pickupNextStep(p: { status: string; verification_method: string; authorization_id: string | null }, role: string): { action: "approve" | "handover" | "none"; needsPrincipal: boolean; allowed: boolean } {
  if (p.status === "pending_approval") { const needsPrincipal = p.verification_method !== "otp_verified" || Boolean(p.authorization_id); return { action: "approve", needsPrincipal, allowed: !needsPrincipal || role === "principal" || role === "super_admin" }; }
  if (p.status === "approved") return { action: "handover", needsPrincipal: false, allowed: true };
  return { action: "none", needsPrincipal: false, allowed: false };
}

export const maskPhone = (p: string | null | undefined) => { const d = digits(p ?? ""); return d.length < 4 ? "" : `******${d.slice(-4)}`; };
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/** How long someone has been on campus, in words. */
export function onCampusFor(checkedInAt: string | null | undefined, nowMs: number): string {
  if (!checkedInAt) return "";
  const m = Math.max(0, Math.floor((nowMs - Date.parse(checkedInAt)) / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
export const isOverstay = (checkedInAt: string | null | undefined, nowMs: number, hours = 4) => Boolean(checkedInAt) && nowMs - Date.parse(checkedInAt!) > hours * 3_600_000;

export interface Slot { id: string; expected_start: string | null; expected_end: string | null; status: string; visitor_name: string }
/** Appointments grouped into the seven days of the week that contains `anchor`, each day in time order. */
export function weekDays(anchor: string): string[] {
  const d = new Date(`${anchor}T00:00:00Z`); const dow = (d.getUTCDay() + 6) % 7; const monday = Date.parse(`${anchor}T00:00:00Z`) - dow * 86_400_000;
  return Array.from({ length: 7 }, (_, i) => new Date(monday + i * 86_400_000).toISOString().slice(0, 10));
}
export const istDay = (iso: string) => new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 10);
export const istClock = (iso: string) => new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(11, 16);
export function groupByDay<T extends Slot>(items: readonly T[], days: readonly string[]): Record<string, T[]> {
  const out: Record<string, T[]> = Object.fromEntries(days.map((d) => [d, [] as T[]]));
  for (const it of items) { if (!it.expected_start) continue; const k = istDay(it.expected_start); if (out[k]) out[k]!.push(it); }
  for (const k of Object.keys(out)) out[k]!.sort((a, b) => Date.parse(a.expected_start!) - Date.parse(b.expected_start!));
  return out;
}

/** The text a visitor pass carries for a QR code or a scanner. */
export const passPayload = (code: string, passNo: string) => `DRQ-VISIT:${code}:${passNo}`;
export const decisionNeedsReason = (decision: "approve" | "deny") => decision === "deny";
