/** Row shapes the family screens read. Dates are YYYY-MM-DD. */
export type FamilyCategory = "basic" | "attendance" | "timetable" | "homework" | "results" | "report_cards" | "fees" | "transport" | "communications";
export interface Child {
  student_id: string; full_name: string; admission_no: string; class_label: string; section: string | null; relationship: string | null; is_primary: boolean;
  campus_id: string | null; campus_name: string | null; access: Record<FamilyCategory, boolean>;
}
export interface Children { role: "parent" | "student"; guardian: { id: string; full_name: string } | null; children: Child[]; paused: number }
export interface Overview {
  student: { student_id: string; full_name: string; admission_no: string; class_label: string; section: string | null };
  session: string | null; today: string;
  attendance: { window_days: number; present: number; absent: number; excused: number; late: number; half_day: number; pct: number | null; latest: { date: string; status: string } | null } | null;
  homework: { pending: number; next_due: string | null } | null;
  next_exam: { subject: string; exam_date: string; term: string } | null;
  timetable_today: Array<{ period_no: number; subject: string; teacher: string | null; room: string | null }> | null;
  latest_report_card: { id: string; exam_term_id: string; overall_pct: number | null; overall_grade: string | null; result_status: string; published_at: string | null } | null;
  pending_leave: number; access: Record<FamilyCategory, boolean>;
}
export interface BellPeriod { period_no: number; label?: string; kind?: string; start_time?: string; end_time?: string }
export interface Slot { id: string; day_of_week: number; period_no: number; subject: string; teacher: string | null; room: string | null }
export interface Timetable {
  enrolled: boolean; session?: string; today: string; day_of_week?: number; periods: BellPeriod[]; slots: Slot[];
  substitutions: Array<{ date: string; day_of_week: number; period_no: number; subject: string; substitute: string | null }>;
}
export interface ExamTerm { id: string; name: string; status: string; starts_on: string | null; ends_on: string | null; schedule: Array<{ subject: string; exam_date: string | null; start_time: string | null; duration_minutes: number | null; max_marks: number }> }
export interface Exams { enrolled: boolean; terms: ExamTerm[] }
export interface Leave { id: string; student_id: string; from_date: string; to_date: string; reason: string; status: "pending" | "approved" | "rejected" | "cancelled"; decided_at: string | null; decision_note: string | null; created_at: string; days: number; replayed?: boolean }
export interface ReviewLeave extends Leave { student_name: string; admission_no: string; class_label: string; section: string | null }
export interface AttendanceMonth {
  student_id: string; full_name: string; month: string;
  summary: { present: number; late: number; half_day: number; absent: number; excused: number; attendance_pct: number | null };
  days: Array<{ date: string; status: string; arrival_time: string | null; remarks: string | null }>;
}
export interface ReportCard { id: string; student_id: string; exam_term_id: string; overall_pct: number | null; overall_grade: string | null; result_status: string | null; published_at: string | null }
export interface Homework { id: string; title: string; localized_title?: string; due_at: string; assigned_on: string; max_marks?: number | null; status: string; subject?: string | null }
export interface Ticket { id: string; ticket_no: string; kind?: string; category: string; subject: string; status: string; priority?: string; created_at: string; due_at?: string }
export interface CertRequest { id: string; status: string; certificate_type?: string; type_label?: string; created_at: string; student_id?: string }
export interface ClassLink { id: string; label: string; url: string; link_kind: string; class_id: string; section_id: string | null }
export interface ProfileData { role: "parent" | "student"; guardian: Children["guardian"]; children: Child[] }
