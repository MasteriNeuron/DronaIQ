import { z } from "zod";
import { OCCUPATIONS } from "../engine";

/** Request shapes for the Module 33 routes. Every object is strict: an unknown field is refused. The database validates again and decides who may act. */
const uuid = z.string().uuid();
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const reason = text(3, 300);
const idem = z.string().trim().min(8).max(100);
const code = z.string().regex(/^[a-z0-9][a-z0-9_-]{1,39}$/, "lower-case letters, digits, - or _");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD");
const stamp = z.string().datetime({ offset: true });
const year = z.number().int().min(1950).max(2100);
const paise = z.number().int().min(100).max(10_000_000_000);
const limit = z.coerce.number().int().min(1).max(200).optional(), offset = z.coerce.number().int().min(0).max(100000).optional();
const phone = z.string().regex(/^\+91[6-9]\d{9}$/, "an Indian mobile number as +91 followed by 10 digits");
const url = z.string().trim().max(300);
const occupation = z.enum(OCCUPATIONS);

export const STAFF_ROLES = ["alumni_admin", "coordinator", "fundraising", "events", "moderator", "auditor"] as const;
export const staffAssign = z.object({ user_id: uuid, role: z.enum(STAFF_ROLES), campus_id: uuid.nullish(), valid_to: date.nullish() }).strict();

// profiles
export const profileFromStudent = z.object({ graduation_year: year.optional(), campus_id: uuid.optional(), programme: text(2, 80).optional(), batch: text(1, 40).optional() }).strict();
export const profileCreate = z.object({
  full_name: text(2, 120), passing_year: year, campus_id: uuid.nullish(), programme: text(2, 80).optional(), batch: text(1, 40).optional(), last_class: text(1, 40).optional(),
  email: z.string().trim().email().max(200).optional(), phone: phone.optional(), city: text(2, 80).optional(), country: text(2, 80).optional(), occupation: occupation.optional(),
  organisation: text(2, 120).optional(), designation: text(2, 120).optional(), institution: text(2, 120).optional(), field_or_course: text(2, 120).optional(),
  student_id: uuid.optional(), confirm_not_duplicate: z.boolean().optional(),
}).strict();
export const profileUpdate = z.object({
  full_name: text(2, 120).optional(), passing_year: year.optional(), campus_id: uuid.nullish(), programme: text(2, 80).nullish(), batch: text(1, 40).nullish(), last_class: text(1, 40).nullish(),
  email: z.string().trim().email().max(200).nullish(), phone: phone.nullish(), city: text(2, 80).nullish(), country: text(2, 80).nullish(), occupation: occupation.nullish(),
  organisation: text(2, 120).nullish(), designation: text(2, 120).nullish(), institution: text(2, 120).nullish(), field_or_course: text(2, 120).nullish(), expected_version: z.number().int().min(1).optional(),
}).strict();
export const profilesQuery = z.object({ q: text(1, 80).optional(), status: z.enum(["pending", "verified", "rejected"]).optional(), membership_status: z.enum(["active", "inactive", "archived", "merged"]).optional(), passing_year: z.coerce.number().int().min(1950).max(2100).optional(), programme: text(1, 80).optional(), campus_id: uuid.optional(), limit, offset }).strict();
export const decide = z.object({ approve: z.boolean(), note: text(3, 300).optional() }).strict();
export const linkUser = z.object({ user_id: uuid }).strict();
export const attendanceSave = z.object({ campus_id: uuid.nullish(), programme: text(2, 80).optional(), class_label: text(1, 40).optional(), from_year: year.optional(), to_year: year.optional() }).strict();
export const merge = z.object({ merge_id: uuid, reason }).strict();
export const archive = z.object({ reason, redact: z.boolean().optional() }).strict();

// self-service
export const meUpdate = z.object({
  city: text(2, 80).nullish(), country: text(2, 80).nullish(), occupation: occupation.nullish(), organisation: text(2, 120).nullish(), designation: text(2, 120).nullish(), institution: text(2, 120).nullish(),
  field_or_course: text(2, 120).nullish(), email: z.string().trim().email().max(200).nullish(), phone: phone.nullish(), photo_storage_key: text(3, 300).nullish(),
  linkedin_url: url.nullish(), instagram_url: url.nullish(), scholar_url: url.nullish(), website_url: url.nullish(), willing_to_mentor: z.boolean().optional(), expected_version: z.number().int().min(1).optional(),
}).strict();
export const privacySet = z.object({ directory_consent: z.boolean().optional(), show_graduation: z.boolean().optional(), show_employment: z.boolean().optional(), show_city: z.boolean().optional(), comms_consent: z.boolean().optional() }).strict();
export const REQUEST_KINDS = ["verification", "profile_change", "career_update", "achievement", "success_story"] as const;
export const requestSubmit = z.object({ kind: z.enum(REQUEST_KINDS), payload: z.record(z.string(), z.union([z.string().max(2000), z.number()])).default({}), idempotency_key: idem }).strict();
export const requestDecide = z.object({ approve: z.boolean(), note: text(3, 300).optional(), publish: z.boolean().optional() }).strict();
export const requestsQuery = z.object({ status: z.enum(["pending", "approved", "rejected", "withdrawn"]).optional(), kind: z.enum(REQUEST_KINDS).optional(), limit, offset }).strict();
export const directoryQuery = z.object({ q: text(1, 80).optional(), passing_year: z.coerce.number().int().min(1950).max(2100).optional(), programme: text(1, 80).optional(), campus_id: uuid.optional(), limit, offset }).strict();
export const storiesQuery = z.object({ limit, offset }).strict();

// groups
export const groupSave = z.object({
  id: uuid.optional(), code: code.optional(), name: text(3, 120).optional(), kind: z.enum(["batch", "campus", "programme", "region", "interest"]).optional(), description: text(2, 600).nullish(),
  campus_id: uuid.nullish(), batch_year: year.nullish(), programme: text(2, 80).nullish(), region: text(2, 80).nullish(), join_policy: z.enum(["open", "approval"]).optional(), status: z.enum(["active", "archived"]).optional(),
}).strict();
export const groupsQuery = z.object({ kind: z.enum(["batch", "campus", "programme", "region", "interest"]).optional(), limit, offset }).strict();
export const memberDecide = z.object({ approve: z.boolean(), note: text(3, 300).optional() }).strict();
export const memberSet = z.object({ profile_id: uuid, role: z.enum(["member", "moderator", "admin"]).optional(), remove: z.boolean().optional() }).strict();

// mentoring
export const mentoringSet = z.object({ can_mentor: z.boolean().optional(), seeks_mentor: z.boolean().optional(), topics: z.array(text(2, 40)).max(12).optional(), consent_to_match: z.boolean().optional(), share_contact_on_match: z.boolean().optional(), status: z.enum(["active", "paused"]).optional() }).strict();
export const candidatesQuery = z.object({ role: z.enum(["mentor", "mentee"]).optional(), topic: text(2, 40).optional() }).strict();
export const mentorshipRequest = z.object({ target_profile_id: uuid, topic: text(2, 80), note: text(2, 300).optional(), idempotency_key: idem }).strict();
export const mentorshipRespond = z.object({ accept: z.boolean(), share_contact: z.boolean().optional() }).strict();
export const mentorshipEnd = z.object({ outcome: z.enum(["achieved", "partly", "not_achieved", "withdrawn"]).optional() }).strict();
export const mentorSession = z.object({ held_on: date, minutes: z.number().int().min(5).max(480), notes: text(2, 1000).optional(), usefulness: z.enum(["helpful", "neutral", "not_helpful"]).optional() }).strict();
export const mentorshipsQuery = z.object({ status: z.enum(["requested", "active", "completed", "declined", "ended", "expired"]).optional(), limit, offset }).strict();

// volunteering and events
export const opportunitySave = z.object({
  id: uuid.optional(), title: text(3, 120).optional(), kind: z.enum(["volunteer", "guest_talk", "career_day", "other"]).optional(), description: text(2, 1000).nullish(), campus_id: uuid.nullish(),
  starts_on: date.optional(), ends_on: date.nullish(), capacity: z.number().int().min(1).max(10000).nullish(), status: z.enum(["open", "closed", "cancelled"]).optional(),
}).strict();
export const opportunitiesQuery = z.object({ status: z.enum(["open", "closed", "cancelled"]).optional(), limit, offset }).strict();
export const signup = z.object({ note: text(2, 300).optional() }).strict();
export const signupDecide = z.object({ status: z.enum(["approved", "declined", "completed"]), hours: z.number().min(0).max(500).optional() }).strict();
export const eventSave = z.object({
  id: uuid.optional(), title: text(3, 140).optional(), kind: z.enum(["reunion", "meetup", "webinar", "other"]).optional(), description: text(2, 1000).nullish(), campus_id: uuid.nullish(), batch_year: year.nullish(),
  starts_at: stamp.optional(), ends_at: stamp.nullish(), venue: text(2, 200).nullish(), capacity: z.number().int().min(1).max(100000).nullish(), max_guests: z.number().int().min(0).max(5).optional(),
  m24_event_id: uuid.nullish(),
}).strict();
export const eventPropose = z.object({
  title: text(3, 140), kind: z.enum(["reunion", "meetup", "webinar", "other"]), description: text(2, 1000).optional(), campus_id: uuid.nullish(), batch_year: year.nullish(),
  starts_at: stamp, ends_at: stamp.nullish(), venue: text(2, 200).optional(), capacity: z.number().int().min(1).max(100000).nullish(), max_guests: z.number().int().min(0).max(5).optional(),
}).strict();
export const eventStatus = z.object({ status: z.enum(["open", "closed", "cancelled", "completed"]), reason: text(3, 300).optional() }).strict();
export const eventsQuery = z.object({ status: z.enum(["proposed", "open", "closed", "cancelled", "completed", "declined"]).optional(), limit, offset }).strict();
export const rsvp = z.object({ status: z.enum(["going", "maybe", "declined"]), guest_count: z.number().int().min(0).max(5).optional(), guests: z.array(z.object({ name: text(2, 80) }).strict()).max(5).optional(), idempotency_key: idem }).strict();
export const attendMark = z.object({ profile_id: uuid, attended: z.boolean() }).strict();

// fundraising
const category = z.enum(["scholarship", "infrastructure", "library_lab", "student_support", "institutional", "community"]);
export const campaignSave = z.object({
  id: uuid.optional(), code: code.optional(), title: text(3, 140).optional(), description: text(2, 2000).nullish(), category: category.optional(), restriction: z.enum(["restricted", "unrestricted"]).optional(),
  campus_id: uuid.nullish(), visibility: z.enum(["alumni", "campus"]).optional(), goal_paise: paise.optional(), starts_on: date.optional(), ends_on: date.optional(), expected_version: z.number().int().min(1).optional(),
}).strict();
export const campaignClose = z.object({ status: z.enum(["closed", "cancelled"]), reason }).strict();
export const campaignsQuery = z.object({ status: z.enum(["draft", "pending_approval", "approved", "published", "closed", "cancelled"]).optional() }).strict();
export const donorSet = z.object({ recognition: z.enum(["named", "class_only", "anonymous"]).optional(), display_name: text(2, 100).nullish() }).strict();
export const donorSave = z.object({ id: uuid.optional(), org_name: text(2, 140).optional(), recognition: z.enum(["named", "class_only", "anonymous"]).optional(), display_name: text(2, 100).nullish() }).strict();
export const donorsQuery = z.object({ limit, offset }).strict();
export const pledgeCreate = z.object({ campaign_id: uuid, donor_id: uuid.optional(), amount_paise: paise, frequency: z.enum(["once", "monthly", "quarterly", "yearly"]).optional(), installments: z.number().int().min(1).max(60).optional(), anonymous: z.boolean().optional(), idempotency_key: idem }).strict();
export const pledgeCancel = z.object({ reason }).strict();
export const pledgesQuery = z.object({ campaign_id: uuid, status: z.enum(["pledged", "cancelled"]).optional() }).strict();
/** The reference is a bank or cash-book reference only: letters, digits and hyphens, 4 to 40 characters. Anything that looks like a payment instrument is refused by the pattern. */
export const contributionRecord = z.object({
  campaign_id: uuid, donor_id: uuid.optional(), pledge_id: uuid.optional(), amount_paise: paise, method: z.enum(["cash", "bank_transfer", "cheque", "upi_manual", "other"]),
  reference: z.string().regex(/^[A-Za-z0-9-]{4,40}$/, "4 to 40 letters, digits or hyphens"), received_on: date, anonymous: z.boolean().optional(), idempotency_key: idem,
}).strict();
export const contributionDecide = z.object({ approve: z.boolean(), note: text(3, 300).optional() }).strict();
export const contributionReverse = z.object({ reason }).strict();
export const contributionsQuery = z.object({ campaign_id: uuid, state: z.enum(["reported", "verified", "rejected", "reversed"]).optional(), limit, offset }).strict();

// documents, announcements, reports, export, audit
export const documentLink = z.object({ ref_type: z.enum(["campaign", "contribution", "profile"]), ref_id: uuid, document_id: uuid, kind: z.enum(["campaign_doc", "approval_record", "acknowledgement", "correspondence", "profile_doc"]) }).strict();
export const documentsQuery = z.object({ ref_type: z.enum(["campaign", "contribution", "profile"]), ref_id: uuid }).strict();
export const announce = z.object({ kind: z.enum(["newsletter", "invitation", "reminder", "campaign", "acknowledgement", "mentoring"]), audience: z.enum(["all", "group", "batch", "event"]).optional(), audience_id: uuid.optional(), batch_year: year.optional(), title: text(3, 140), body: text(3, 2000), idempotency_key: idem }).strict();
export const REPORTS = ["alumni_by_year", "alumni_by_campus", "alumni_by_programme", "verification", "groups", "events", "volunteering", "mentoring", "campaigns", "campaign_performance", "donor_participation", "achievements"] as const;
export const reportQuery = z.object({ campus_id: uuid.optional(), from: date.optional(), to: date.optional() }).strict();
export const EXPORTS = ["alumni", "contributions", "pledges"] as const;
export const exportQuery = z.object({ campus_id: uuid.optional(), campaign_id: uuid.optional() }).strict();
export const auditQuery = z.object({ action: text(2, 40).optional(), profile_id: uuid.optional(), limit, offset }).strict();
