/** Row shapes the teacher screens read. Dates are YYYY-MM-DD. */
export interface SubjectRef { subject_id: string; name: string }
export interface TeacherClass { section_id: string; class_id: string; label: string; room_label: string | null; is_class_teacher: boolean; subjects: SubjectRef[]; student_count: number }
export interface Classes { session_id: string | null; items: TeacherClass[] }
export interface RosterStudent { student_id: string; full_name: string; admission_no: string; roll_no: number | null; attendance_today: string | null; on_approved_leave: boolean; guardian_name: string | null; guardian_phone: string | null }
export interface Roster { section_id: string; date: string; is_class_teacher: boolean; items: RosterStudent[] }
export interface StudentRecord {
  student: { student_id: string; full_name: string; admission_no: string; class_label: string; section: string | null; roll_no: number | null; section_id: string; guardian_name: string | null; guardian_phone: string | null };
  is_class_teacher: boolean;
  attendance_30d: { present: number; absent: number; excused: number; marked: number };
  marks: Array<{ term: string; subject: string; theory: number | null; internal: number | null; total: number | null; grade: string | null; flag: string }>;
  open_leave: Array<{ from_date: string; to_date: string; status: string; reason: string }>;
}
export interface TimetableSlot { slot_id: string; day_of_week: number; period_no: number; section_id: string; section: string; subject: string; room: string | null }
export interface TeacherTimetable {
  date: string; week_start: string; periods: Array<{ period_no: number; label?: string; kind?: string; start_time?: string; end_time?: string }>; slots: TimetableSlot[];
  cover_given: Array<{ date: string; day_of_week: number; period_no: number; section: string; subject: string }>;
  covered_by_other: Array<{ date: string; period_no: number; substitute: string }>;
}
export interface MarksStatusRow { exam_schedule_id: string; exam_term_id: string; term: string; term_status: string; subject: string; exam_date: string | null; section_id: string; label: string; max_marks: number; students: number; entered: number; locked: number }
export interface LessonPlan {
  id: string; section_id: string; subject_id: string; plan_date: string; period_no: number | null; title: string; objectives: string; activities: string | null; resources: string | null; homework_note: string | null;
  status: "draft" | "submitted" | "approved" | "returned"; version: number; submitted_at: string | null; reviewed_at: string | null; review_note: string | null; updated_at: string;
  section?: string; subject?: string; teacher?: string;
}
export interface MarkRow { id: string; student_id: string; section_id: string; theory_marks: number | null; internal_marks: number | null; total_marks: number | null; grade: string | null; attendance_flag: string; is_locked: boolean }
export interface HomeworkItem { id: string; title: string; section_id: string; subject_id: string; due_at: string; assigned_on: string; status: string; max_marks?: number | null }
export interface StaffLeave { id: string; leave_type: string; starts_on: string; ends_on: string; is_half_day: boolean; reason: string; status: string; created_at: string; review_note?: string | null }
