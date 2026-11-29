import type {
  ExamTermItem,
  NotificationsListResponse,
  PortalIdentity,
} from "@/lib/portal/types";

export interface StudentPortalIdentity extends PortalIdentity {
  studentName: string | null;
  classLabel: string | null;
  sectionLabel: string | null;
}

// ---------------------------------------------------------------------------
// Authoritative contract: GET /api/v1/portal/student
// Matches public.portal_student(p_tenant_id, p_user_id, p_now)
// ---------------------------------------------------------------------------

export interface StudentProfileSummary {
  student_id: string;
  full_name: string;
  admission_no: string;
  class: string | null;
  section: string | null;
  roll_no: string | null;
}

export interface StudentTimetableSlot {
  period_no: number;
  subject: string;
  room: string | null;
}

export interface StudentUpcomingHomeworkItem {
  id: string;
  title: string;
  subject: string;
  due_at: string;
  submitted: boolean;
}

export interface StudentLatestReportCard {
  id: string;
  exam_term_id: string;
  overall_pct: number | null;
  overall_grade: string | null;
  result_status: string | null;
  published_at: string | null;
}

export interface StudentRecentAnnouncement {
  id: string;
  title: string;
  priority: "normal" | "important" | "urgent";
  publish_at: string;
}

export interface StudentPortalResponse {
  student: StudentProfileSummary;
  timetable_today: StudentTimetableSlot[];
  upcoming_homework: StudentUpcomingHomeworkItem[];
  latest_report_card: StudentLatestReportCard | null;
  recent_announcements: StudentRecentAnnouncement[];
  unread_notifications: number;
}

// ---------------------------------------------------------------------------
// Verified secondary endpoints
// ---------------------------------------------------------------------------

export interface StudentAttendanceSummaryBlock {
  present: number;
  late: number;
  half_day: number;
  absent: number;
  excused: number;
  attendance_pct: number | null;
}

export interface StudentAttendanceItem {
  student_id: string;
  full_name: string;
  month: string;
  summary: StudentAttendanceSummaryBlock;
  days: Array<{
    date: string;
    status: string;
    arrival_time: string | null;
    remarks: string | null;
  }>;
}

export interface StudentAttendanceResponse {
  month: string;
  items: StudentAttendanceItem[];
}

export interface StudentBellPeriod {
  period_no: number;
  label: string;
  kind: "class" | "break" | "assembly" | "lunch";
  start_time: string;
  end_time: string;
}

export interface StudentBellSchedule {
  id: string;
  name: string;
  is_active: boolean;
  periods_json: StudentBellPeriod[];
}

export interface StudentReportCardSummary {
  id: string;
  student_id: string;
  section_id: string;
  exam_term_id: string;
  academic_session_id: string;
  verification_code: string | null;
  overall_pct: number | null;
  overall_grade: string | null;
  result_status: string | null;
  status: string;
  published_at: string | null;
}

export interface StudentCalendarEvent {
  id: string;
  title: string;
  description: string | null;
  event_type: string;
  starts_on: string;
  ends_on: string;
  is_school_closed: boolean;
  audience: string;
}

export interface HouseLeaderboardStanding {
  rank: number;
  house_id: string;
  house_name: string;
  color_hex: string | null;
  motto: string | null;
  total_points: number;
}

export interface StudentSecondaryData {
  attendance: StudentAttendanceResponse | null;
  attendanceUnavailableReason: string | null;
  bellPeriodsByNo: Record<number, StudentBellPeriod>;
  bellScheduleName: string | null;
  examTerms: ExamTermItem[];
  reportCards: StudentReportCardSummary[];
  calendarEvents: StudentCalendarEvent[];
  calendarUnavailableReason: string | null;
  houseStandings: HouseLeaderboardStanding[];
  housesUnavailableReason: string | null;
  notifications: NotificationsListResponse | null;
}

export interface EnrichedStudentSlot {
  key: string;
  period_no: number;
  subject: string;
  room: string | null;
  periodLabel: string | null;
  start_time: string | null;
  end_time: string | null;
}
