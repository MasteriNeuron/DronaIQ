import { createAdminClient } from "@/lib/supabase/admin";

export interface DirectorySession {
  id: string;
  name: string;
  is_current?: boolean;
}

export interface DirectoryClass {
  id: string;
  name: string;
}

export interface DirectoryStaff {
  user_id: string;
  role: string;
  label: string;
}

export interface DirectorySource {
  id: string;
  key: string;
  name: string;
  kind: string;
  is_active: boolean;
}

export interface DirectoryApplication {
  id: string;
  application_no: string;
  enquiry_id: string | null;
  academic_session_id: string;
  target_class_id: string;
  status: string;
  fee_status: string | null;
  applicant_name: string;
  created_at: string;
}

export interface DirectoryRequirement {
  id: string;
  doc_key: string;
  label: string;
  mandatory: boolean;
  class_id: string | null;
  is_active: boolean;
}

export interface DirectoryAssessment {
  id: string;
  academic_session_id: string;
  class_id: string;
  kind: string;
  name: string;
  max_marks: number;
  pass_marks: number | null;
}

export interface DirectoryBooking {
  id: string;
  assessment_id: string;
  application_id: string;
  scheduled_at: string;
  venue: string | null;
  status: string;
  marks: number | null;
  remarks: string | null;
}

export interface DirectoryMeritPolicy {
  id: string;
  academic_session_id: string;
  class_id: string;
  version: number;
  status: string;
}

export interface DirectoryMeritList {
  id: string;
  policy_id: string;
  status: string;
  created_at: string;
}

export interface DirectoryOffer {
  id: string;
  application_id: string;
  category: string;
  status: string;
  expires_at: string | null;
  created_at: string;
}

export interface DirectoryHandoff {
  id: string;
  application_id: string;
  status: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
}

export interface DirectorySettings {
  application_fee_paise: number;
  offer_valid_hours: number;
  applicant_link_hours: number;
}

export interface AdmissionsDirectory {
  sessions: DirectorySession[];
  classes: DirectoryClass[];
  staff: DirectoryStaff[];
  sources: DirectorySource[];
  applications: DirectoryApplication[];
  requirements: DirectoryRequirement[];
  assessments: DirectoryAssessment[];
  bookings: DirectoryBooking[];
  meritPolicies: DirectoryMeritPolicy[];
  meritLists: DirectoryMeritList[];
  offers: DirectoryOffer[];
  handoffs: DirectoryHandoff[];
  settings: DirectorySettings;
  sessionLabels: Record<string, string>;
  classLabels: Record<string, string>;
  staffLabels: Record<string, string>;
  sourceLabels: Record<string, string>;
  appLabels: Record<string, string>;
}

/**
 * Read-only tenant-scoped reference loader for M2 admin consoles.
 * Strictly reads existing tables filtered by tenant_id; all mutations go through /api/v1/admissions-crm/*.
 */
export async function loadAdmissionsDirectory(tenantId: string): Promise<AdmissionsDirectory> {
  const db = createAdminClient();

  const [
    sessionsRes,
    classesRes,
    membersRes,
    sourcesRes,
    appsRes,
    reqsRes,
    assessRes,
    bookingsRes,
    policiesRes,
    listsRes,
    offersRes,
    handoffsRes,
    settingsRes,
  ] = await Promise.all([
    db.from("academic_sessions").select("id, name, is_active").eq("tenant_id", tenantId).order("name", { ascending: false }).limit(20),
    db.from("classes").select("id, name").eq("tenant_id", tenantId).order("name").limit(100),
    db.from("memberships").select("user_id, role").eq("tenant_id", tenantId).in("role", ["principal", "super_admin", "admin_staff"]).limit(100),
    db.from("admission_lead_sources").select("id, key:source_key, name, kind, is_active").eq("tenant_id", tenantId).order("name").limit(100),
    db.from("admission_applications").select("id, application_no, enquiry_id, academic_session_id, target_class_id, status, fee_status:application_fee_status, applicant_json, created_at").eq("tenant_id", tenantId).is("privacy_erased_at", null).order("created_at", { ascending: false }).limit(200),
    db.from("admission_document_requirements").select("id, doc_key, label, mandatory, class_id, is_active").eq("tenant_id", tenantId).order("label").limit(100),
    db.from("admission_assessments").select("id, academic_session_id, class_id, kind, name, max_marks, pass_marks").eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(100),
    db.from("admission_assessment_bookings").select("id, assessment_id, application_id, scheduled_at, venue, status, marks, remarks").eq("tenant_id", tenantId).order("scheduled_at", { ascending: false }).limit(200),
    db.from("admission_merit_policies").select("id, academic_session_id, class_id, version, status").eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(100),
    db.from("admission_merit_lists").select("id, policy_id, status, created_at:generated_at").eq("tenant_id", tenantId).order("generated_at", { ascending: false }).limit(100),
    db.from("admission_offers").select("id, application_id, category, status, expires_at, created_at:offered_at").eq("tenant_id", tenantId).order("offered_at", { ascending: false }).limit(200),
    db.from("admission_handoffs").select("id, application_id, status, attempts, last_error, created_at").eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(150),
    db.from("admission_settings").select("application_fee_paise, offer_valid_hours, applicant_link_hours").eq("tenant_id", tenantId).maybeSingle(),
  ]);

  const sessions: DirectorySession[] = ((sessionsRes.data ?? []) as Array<{ id: string; name: string; is_active?: boolean }>).map((r) => ({
    id: r.id,
    name: r.name,
    is_current: Boolean(r.is_active),
  }));
  const classes = (classesRes.data ?? []) as DirectoryClass[];
  const staff: DirectoryStaff[] = ((membersRes.data ?? []) as Array<{ user_id: string; role: string }>).map((m) => ({
    user_id: m.user_id,
    role: m.role,
    label: `${m.role.replace(/_/g, " ")} (${m.user_id.slice(0, 8)}…)`,
  }));
  const sources = (sourcesRes.data ?? []) as DirectorySource[];
  const applications: DirectoryApplication[] = (
    (appsRes.data ?? []) as Array<{
      id: string;
      application_no: string;
      enquiry_id: string | null;
      academic_session_id: string;
      target_class_id: string;
      status: string;
      fee_status: string | null;
      applicant_json: { full_name?: string } | null;
      created_at: string;
    }>
  ).map((a) => ({
    id: a.id,
    application_no: a.application_no,
    enquiry_id: a.enquiry_id,
    academic_session_id: a.academic_session_id,
    target_class_id: a.target_class_id,
    status: a.status,
    fee_status: a.fee_status,
    applicant_name: a.applicant_json?.full_name || "Unnamed applicant",
    created_at: a.created_at,
  }));

  const requirements = (reqsRes.data ?? []) as DirectoryRequirement[];
  const assessments = (assessRes.data ?? []) as DirectoryAssessment[];
  const bookings = (bookingsRes.data ?? []) as DirectoryBooking[];
  const meritPolicies = (policiesRes.data ?? []) as DirectoryMeritPolicy[];
  const meritLists = (listsRes.data ?? []) as DirectoryMeritList[];
  const offers = (offersRes.data ?? []) as DirectoryOffer[];
  const handoffs = (handoffsRes.data ?? []) as DirectoryHandoff[];
  const settingsRaw = settingsRes.data as Partial<DirectorySettings> | null;
  const settings: DirectorySettings = {
    application_fee_paise: settingsRaw?.application_fee_paise ?? 0,
    offer_valid_hours: settingsRaw?.offer_valid_hours ?? 168,
    applicant_link_hours: settingsRaw?.applicant_link_hours ?? 72,
  };

  const sessionLabels = Object.fromEntries(sessions.map((s) => [s.id, s.name]));
  const classLabels = Object.fromEntries(classes.map((c) => [c.id, c.name]));
  const staffLabels = Object.fromEntries(staff.map((s) => [s.user_id, s.label]));
  const sourceLabels = Object.fromEntries(sources.map((s) => [s.id, s.name]));
  const appLabels = Object.fromEntries(applications.map((a) => [a.id, `${a.application_no} · ${a.applicant_name}`]));

  return {
    sessions,
    classes,
    staff,
    sources,
    applications,
    requirements,
    assessments,
    bookings,
    meritPolicies,
    meritLists,
    offers,
    handoffs,
    settings,
    sessionLabels,
    classLabels,
    staffLabels,
    sourceLabels,
    appLabels,
  };
}
