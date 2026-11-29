import type {
  AnnouncementItem,
  ExamTermItem,
  NotificationsListResponse,
  PortalIdentity,
} from "@/lib/portal/types";

export interface TeacherPortalIdentity extends PortalIdentity {
  teacherName: string | null;
}

// ---------------------------------------------------------------------------
// Authoritative contract: GET /api/v1/portal/teacher
// Matches public.portal_teacher(p_tenant_id, p_user_id, p_now)
// ---------------------------------------------------------------------------

export interface TeacherAssignedSection {
  section_id: string;
  label: string;
  is_class_teacher: boolean;
}

export interface TeacherTimetablePeriod {
  period_no: number;
  section: string;
  subject: string;
  room: string | null;
}

export interface TeacherSubstitutionPeriod {
  period_no: number;
  section: string;
  subject: string;
}

export interface UnmarkedTeacherSection {
  section_id: string;
  label: string;
}

export interface TeacherPortalResponse {
  assigned_sections: TeacherAssignedSection[];
  timetable_today: TeacherTimetablePeriod[];
  substitutions_today: TeacherSubstitutionPeriod[];
  unmarked_attendance_sections: UnmarkedTeacherSection[];
  homework_awaiting_grading: number;
  unread_parent_messages: number;
  unread_notifications: number;
}

// ---------------------------------------------------------------------------
// Verified secondary endpoints
// ---------------------------------------------------------------------------

export interface BellPeriodItem {
  period_no: number;
  label: string;
  kind: "class" | "break" | "assembly" | "lunch";
  start_time: string;
  end_time: string;
}

export interface BellScheduleItem {
  id: string;
  wing_id: string | null;
  name: string;
  is_active: boolean;
  periods_json: BellPeriodItem[];
}

export interface TeacherHomeworkItem {
  id: string;
  academic_session_id: string;
  section_id: string;
  subject_id: string;
  assigned_by_staff_id: string;
  title: string;
  localized_title: string;
  instructions: string;
  localized_instructions: string;
  assigned_on: string;
  due_at: string;
  max_marks?: number | null;
  allow_late_submission: boolean;
  status: "draft" | "published" | "closed" | "archived";
}

export interface AcademicSubjectItem {
  id: string;
  name: string;
  code: string;
  subject_type: "core" | "elective" | "language" | "co_scholastic";
}

export interface TeacherConversationItem {
  id: string;
  student_id: string;
  student_name: string;
  guardian_id: string;
  staff_id: string;
  subject: string;
  status: "open" | "closed" | "muted" | string;
  last_message_at: string;
  unread: number;
}

export interface TeacherSecondaryData {
  bellPeriodsByNo: Record<number, BellPeriodItem>;
  bellScheduleName: string | null;
  homework: TeacherHomeworkItem[];
  homeworkUnavailableReason: string | null;
  subjectsById: Record<string, AcademicSubjectItem>;
  conversations: TeacherConversationItem[];
  conversationsUnavailableReason: string | null;
  announcements: AnnouncementItem[];
  announcementsUnavailableReason: string | null;
  notifications: NotificationsListResponse | null;
  examTerms: ExamTermItem[];
}

export interface EnrichedScheduleEntry {
  key: string;
  period_no: number;
  section: string;
  subject: string;
  room: string | null;
  isSubstitution: boolean;
  periodLabel: string | null;
  start_time: string | null;
  end_time: string | null;
}
