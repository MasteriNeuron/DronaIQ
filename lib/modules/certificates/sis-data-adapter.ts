import type { SupabaseClient } from "@supabase/supabase-js";

export interface CanonicalCertificateData {
  subjectType: "student" | "staff" | "institutional";
  fullName: string;
  admissionNo?: string;
  employeeCode?: string;
  fatherName?: string;
  motherName?: string;
  dateOfBirth?: string;
  classLabel?: string;
  sectionLabel?: string;
  academicSessionName?: string;
  attendanceSummary?: {
    totalDays: number;
    presentDays: number;
    percentage: number;
  };
}

/**
 * Read-only canonical data mapper pulling from owning DronaIQ modules:
 *  - Module 3 (SIS): students
 *  - Module 4 (Guardian): student_guardians + guardians
 *  - Module 5 (Academic Management): academic_sessions
 *  - Module 8 (Attendance): student_attendance_records
 * Never duplicates canonical student/guardian records.
 */
export async function loadCanonicalStudentData(
  db: SupabaseClient,
  tenantId: string,
  studentId: string,
  academicSessionId?: string | null,
): Promise<CanonicalCertificateData | null> {
  const { data: student } = await db
    .from("students")
    .select("id, full_name, admission_no, class_label, date_of_birth")
    .eq("tenant_id", tenantId)
    .eq("id", studentId)
    .maybeSingle();

  if (!student) return null;

  const result: CanonicalCertificateData = {
    subjectType: "student",
    fullName: String(student.full_name ?? ""),
    admissionNo: student.admission_no ? String(student.admission_no) : undefined,
    classLabel: student.class_label ? String(student.class_label) : undefined,
    dateOfBirth: student.date_of_birth ? String(student.date_of_birth) : undefined,
  };

  // Module 4: Guardian relationships
  const { data: links } = await db
    .from("student_guardians")
    .select("guardian_id, relationship")
    .eq("tenant_id", tenantId)
    .eq("student_id", studentId);

  if (links && links.length > 0) {
    const guardianIds = links.map((l) => String(l.guardian_id));
    const { data: guardians } = await db
      .from("guardians")
      .select("id, full_name")
      .eq("tenant_id", tenantId)
      .in("id", guardianIds);
    const byId = new Map((guardians ?? []).map((g) => [String(g.id), String(g.full_name ?? "")]));
    for (const link of links) {
      const rel = String(link.relationship ?? "").toLowerCase();
      const name = byId.get(String(link.guardian_id));
      if (!name) continue;
      if (rel.includes("father") && !result.fatherName) result.fatherName = name;
      else if (rel.includes("mother") && !result.motherName) result.motherName = name;
      else if (!result.fatherName) result.fatherName = name;
    }
  }

  // Module 5: Academic session context
  if (academicSessionId) {
    const { data: session } = await db
      .from("academic_sessions")
      .select("name")
      .eq("tenant_id", tenantId)
      .eq("id", academicSessionId)
      .maybeSingle();
    if (session?.name) result.academicSessionName = String(session.name);
  }

  // Module 8: Attendance summary (optional read-only snapshot)
  const { data: attRows } = await db
    .from("student_attendance_records")
    .select("status")
    .eq("tenant_id", tenantId)
    .eq("student_id", studentId);

  if (attRows && attRows.length > 0) {
    const totalDays = attRows.length;
    const presentDays = attRows.filter((r) => r.status === "present" || r.status === "late").length;
    result.attendanceSummary = {
      totalDays,
      presentDays,
      percentage: Math.round((presentDays / totalDays) * 1000) / 10,
    };
  }

  return result;
}

export async function loadCanonicalStaffData(
  db: SupabaseClient,
  tenantId: string,
  staffId: string,
): Promise<CanonicalCertificateData | null> {
  const { data: staff } = await db
    .from("staff_profiles")
    .select("id, full_name, employee_code")
    .eq("tenant_id", tenantId)
    .eq("id", staffId)
    .maybeSingle();

  if (!staff) return null;

  return {
    subjectType: "staff",
    fullName: String(staff.full_name ?? ""),
    employeeCode: staff.employee_code ? String(staff.employee_code) : undefined,
  };
}

/** Checks whether the caller user is linked as active guardian of the student (Module 4 authority). */
export async function isGuardianOfStudent(
  db: SupabaseClient,
  tenantId: string,
  userId: string,
  studentId: string,
): Promise<boolean> {
  const { data: guardians } = await db
    .from("guardians")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId);
  const gids = (guardians ?? []).map((g) => String(g.id));
  if (gids.length === 0) return false;
  const { data: links } = await db
    .from("student_guardians")
    .select("student_id")
    .eq("tenant_id", tenantId)
    .eq("student_id", studentId)
    .in("guardian_id", gids);
  return (links ?? []).length > 0;
}

/** Checks whether the caller user is the student record itself. */
export async function isSelfStudent(
  db: SupabaseClient,
  tenantId: string,
  userId: string,
  studentId: string,
): Promise<boolean> {
  const { data } = await db
    .from("students")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("id", studentId)
    .eq("user_id", userId)
    .maybeSingle();
  return Boolean(data);
}
