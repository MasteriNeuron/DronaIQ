import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminRole } from "@/lib/admin/roles";

export interface SessionOption {
  id: string;
  name: string;
  is_current: boolean;
}

export interface TermOption {
  id: string;
  academic_session_id: string;
  name: string;
  term_code: string;
  status: string;
}

export interface ClassOption {
  id: string;
  name: string;
}

export interface SectionOption {
  id: string;
  name: string;
  class_id: string;
  display_label: string;
}

export interface SubjectOption {
  id: string;
  name: string;
  code: string | null;
}

export interface StudentOption {
  id: string;
  full_name: string;
  admission_number: string | null;
  roll_number: string | null;
}

export interface StudentResultRow {
  id: string;
  batch_id: string;
  student_id: string;
  total_obtained: number | null;
  total_max: number | null;
  overall_pct: number | null;
  overall_grade: string | null;
  gpa: number | null;
  result_status: string;
  eligibility_status: string | null;
  teacher_remarks: string | null;
  principal_remarks: string | null;
}

export interface ModerationProposalRow {
  id: string;
  batch_id: string;
  student_id: string | null;
  subject_id: string | null;
  scope: string;
  proposal_type: string;
  proposed_delta: number | null;
  proposed_value: string | null;
  reason: string;
  status: string;
  created_at: string;
}

export interface ResultsDirectory {
  tenantName: string;
  role: AdminRole;
  canApprovePublish: boolean;
  canProcess: boolean;
  isTeacher: boolean;
  sessions: SessionOption[];
  defaultSessionId: string;
  terms: TermOption[];
  classes: ClassOption[];
  sections: SectionOption[];
  subjects: SubjectOption[];
  students: StudentOption[];
  studentResults: StudentResultRow[];
  moderations: ModerationProposalRow[];
}

export async function loadResultsDirectory(
  tenantId: string,
  tenantName: string,
  role: AdminRole,
): Promise<ResultsDirectory> {
  const db = createAdminClient();

  const [
    sessionsRes,
    termsRes,
    classesRes,
    sectionsRes,
    subjectsRes,
    studentsRes,
    studentResultsRes,
    moderationsRes,
  ] = await Promise.all([
    db
      .from("academic_sessions")
      .select("id, name, is_current")
      .eq("tenant_id", tenantId)
      .order("is_current", { ascending: false })
      .order("name", { ascending: false }),
    db
      .from("exam_terms")
      .select("id, academic_session_id, name, term_code, status")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(60),
    db
      .from("classes")
      .select("id, name, display_order")
      .eq("tenant_id", tenantId)
      .order("display_order"),
    db
      .from("sections")
      .select("id, name, class_id")
      .eq("tenant_id", tenantId)
      .order("name"),
    db
      .from("subjects")
      .select("id, name, code")
      .eq("tenant_id", tenantId)
      .order("name"),
    db
      .from("students")
      .select("id, full_name, admission_number, roll_number")
      .eq("tenant_id", tenantId)
      .order("full_name")
      .limit(500),
    db
      .from("result_student_records")
      .select(
        "id, batch_id, student_id, total_obtained, total_max, overall_pct, overall_grade, gpa, result_status, eligibility_status, teacher_remarks, principal_remarks",
      )
      .eq("tenant_id", tenantId)
      .order("overall_pct", { ascending: false })
      .limit(500),
    db
      .from("result_moderation_proposals")
      .select(
        "id, batch_id, student_id, subject_id, scope, proposal_type, proposed_delta, proposed_value, reason, status, created_at",
      )
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const sessions: SessionOption[] = (sessionsRes.data ?? []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    is_current: Boolean(r.is_current),
  }));

  const terms: TermOption[] = (termsRes.data ?? []).map((t) => ({
    id: String(t.id),
    academic_session_id: String(t.academic_session_id),
    name: String(t.name),
    term_code: String(t.term_code ?? ""),
    status: String(t.status ?? "draft"),
  }));

  const classes: ClassOption[] = (classesRes.data ?? []).map((c) => ({
    id: String(c.id),
    name: String(c.name),
  }));
  const classMap = new Map(classes.map((c) => [c.id, c.name]));

  const sections: SectionOption[] = (sectionsRes.data ?? []).map((s) => ({
    id: String(s.id),
    name: String(s.name),
    class_id: String(s.class_id),
    display_label: `${classMap.get(String(s.class_id)) ?? "Class"} — ${String(s.name)}`,
  }));

  const subjects: SubjectOption[] = (subjectsRes.data ?? []).map((s) => ({
    id: String(s.id),
    name: String(s.name),
    code: s.code ? String(s.code) : null,
  }));

  const students: StudentOption[] = (studentsRes.data ?? []).map((s) => ({
    id: String(s.id),
    full_name: String(s.full_name ?? "Student"),
    admission_number: s.admission_number ? String(s.admission_number) : null,
    roll_number: s.roll_number ? String(s.roll_number) : null,
  }));

  const studentResults: StudentResultRow[] = (studentResultsRes.data ?? []).map((r) => ({
    id: String(r.id),
    batch_id: String(r.batch_id),
    student_id: String(r.student_id),
    total_obtained: r.total_obtained != null ? Number(r.total_obtained) : null,
    total_max: r.total_max != null ? Number(r.total_max) : null,
    overall_pct: r.overall_pct != null ? Number(r.overall_pct) : null,
    overall_grade: r.overall_grade ? String(r.overall_grade) : null,
    gpa: r.gpa != null ? Number(r.gpa) : null,
    result_status: String(r.result_status ?? "incomplete"),
    eligibility_status: r.eligibility_status ? String(r.eligibility_status) : null,
    teacher_remarks: r.teacher_remarks ? String(r.teacher_remarks) : null,
    principal_remarks: r.principal_remarks ? String(r.principal_remarks) : null,
  }));

  const moderations: ModerationProposalRow[] = (moderationsRes.data ?? []).map((m) => ({
    id: String(m.id),
    batch_id: String(m.batch_id),
    student_id: m.student_id ? String(m.student_id) : null,
    subject_id: m.subject_id ? String(m.subject_id) : null,
    scope: String(m.scope ?? "student"),
    proposal_type: String(m.proposal_type ?? "grace_marks"),
    proposed_delta: m.proposed_delta != null ? Number(m.proposed_delta) : null,
    proposed_value: m.proposed_value ? String(m.proposed_value) : null,
    reason: String(m.reason ?? ""),
    status: String(m.status ?? "pending"),
    created_at: String(m.created_at ?? ""),
  }));

  const canApprovePublish = role === "principal" || role === "trustee";
  const canProcess = role === "principal" || role === "admin_staff" || role === "trustee";
  const defaultSessionId = sessions.find((s) => s.is_current)?.id ?? sessions[0]?.id ?? "";

  return {
    tenantName,
    role,
    canApprovePublish,
    canProcess,
    isTeacher: role === "teacher",
    sessions,
    defaultSessionId,
    terms,
    classes,
    sections,
    subjects,
    students,
    studentResults,
    moderations,
  };
}
