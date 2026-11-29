import type {
  ExamTermItem,
  NotificationsListResponse,
  PortalIdentity,
} from "@/lib/portal/types";

export interface ParentPortalIdentity extends PortalIdentity {
  guardianName: string | null;
}

// ---------------------------------------------------------------------------
// Authoritative contract: GET /api/v1/portal/parent
// Matches public.portal_parent(p_tenant_id, p_user_id, p_now)
// ---------------------------------------------------------------------------

export interface ParentChildLatestAttendance {
  date: string;
  status: string;
}

export interface ParentChildLatestReportCard {
  id: string;
  exam_term_id: string;
  overall_pct: number | null;
  overall_grade: string | null;
  result_status: string | null;
  published_at: string | null;
}

export interface ParentChildOverview {
  student_id: string;
  full_name: string;
  class: string | null;
  section: string | null;
  latest_attendance: ParentChildLatestAttendance | null;
  pending_homework: number;
  latest_report_card: ParentChildLatestReportCard | null;
}

export interface ParentRecentAnnouncement {
  id: string;
  title: string;
  priority: "normal" | "important" | "urgent";
  requires_acknowledgement: boolean;
  publish_at: string;
  acknowledged: boolean;
}

export interface ParentPortalResponse {
  children: ParentChildOverview[];
  recent_announcements: ParentRecentAnnouncement[];
  unacknowledged_announcements: number;
  unread_messages: number;
  unread_notifications: number;
}

// ---------------------------------------------------------------------------
// Verified parent-scoped secondary endpoints
// ---------------------------------------------------------------------------

export interface GuardianChildEnrollment {
  id?: string;
  academic_session_id: string;
  section_id: string;
  roll_no?: string | null;
  enrollment_status: string;
}

export interface GuardianChildDetails {
  id: string;
  full_name: string;
  admission_no: string;
  class_label: string | null;
  section: string | null;
  enrollments: GuardianChildEnrollment[];
}

export interface ChildAttendanceSummary {
  present: number;
  late: number;
  half_day: number;
  absent: number;
  excused: number;
  attendance_pct: number | null;
}

export interface ChildMonthlyAttendance {
  student_id: string;
  full_name: string;
  month: string;
  summary: ChildAttendanceSummary;
  days: Array<{
    date: string;
    status: string;
    arrival_time: string | null;
    remarks: string | null;
  }>;
}

export interface ParentReportCardItem {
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

export interface ParentHomeworkItem {
  id: string;
  academic_session_id: string;
  section_id: string;
  subject_id: string;
  title: string;
  localized_title: string;
  assigned_on: string;
  due_at: string;
  max_marks?: number | null;
  status: "published" | "closed" | string;
}

export interface ParentPaymentOrderItem {
  id: string;
  student_id: string;
  provider: string;
  provider_order_id: string | null;
  amount_paise: number;
  currency: string;
  status: string;
  captured_at: string | null;
  created_at: string;
}

export interface ParentConversationItem {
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

export interface ParentSecondaryData {
  childrenDetails: GuardianChildDetails[];
  attendanceByChild: Record<string, ChildMonthlyAttendance>;
  attendanceUnavailableReason: string | null;
  reportCards: ParentReportCardItem[];
  examTerms: ExamTermItem[];
  homework: ParentHomeworkItem[];
  homeworkUnavailableReason: string | null;
  paymentOrders: ParentPaymentOrderItem[];
  paymentsUnavailableReason: string | null;
  conversations: ParentConversationItem[];
  conversationsUnavailableReason: string | null;
  notifications: NotificationsListResponse | null;
}
