export interface PortalIdentity {
  schoolName: string | null;
  tenantSlug: string | null;
  userEmail: string | null;
  role: string | null;
  academicSessionName: string | null;
}

// ---------------------------------------------------------------------------
// Authoritative contract: GET /api/v1/portal/principal
// Matches public.portal_principal(p_tenant_id, p_user_id, p_now)
// ---------------------------------------------------------------------------

export interface UnmarkedSectionItem {
  section_id: string;
  label: string;
  enrolled: number;
}

export interface LowAttendanceSectionItem {
  section_id: string;
  label: string;
  attendance_pct: number | null;
  enrolled: number;
}

export interface AttendancePulse {
  date: string;
  overall_attendance_pct: number | null;
  total_sections: number;
  marked_sections: number;
  unmarked_sections: UnmarkedSectionItem[];
  low_attendance_sections: LowAttendanceSectionItem[];
  total_absent: number;
  total_late: number;
}

export interface PendingCertificateSummaryItem {
  id: string;
  certificate_type: string;
  created_at: string;
}

export interface PendingCertificatesBlock {
  count: number;
  items: PendingCertificateSummaryItem[];
}

export interface PendingRefundsBlock {
  count: number;
  amount_paise: number;
}

export interface RecentApplicationItem {
  id: string;
  application_no: string;
  applicant: string | null;
  status: string;
  created_at: string;
}

export interface FinancialSnapshot {
  billed_paise: number;
  collected_paise: number;
  pending_paise: number;
}

export interface PrincipalPortalResponse {
  attendance_pulse: AttendancePulse;
  pending_certificate_approvals: PendingCertificatesBlock;
  pending_refund_approvals: PendingRefundsBlock;
  recent_applications: RecentApplicationItem[];
  financial_snapshot: FinancialSnapshot;
  unread_notifications: number;
}

// ---------------------------------------------------------------------------
// Verified secondary endpoints
// ---------------------------------------------------------------------------

export interface MisAdmissionsFunnelResponse {
  academic_session_id: string;
  stages: Record<string, number>;
  total_applications: number;
  conversion_rate_pct: number | null;
}

export interface MisAcademicsSectionRow {
  class: string;
  section: string;
  students: number;
  pass_rate_pct: number | null;
  compartments: number;
  average_pct: number | null;
}

export interface MisAcademicsSummaryResponse {
  exam_term_id: string;
  students: number;
  pass_rate_pct: number | null;
  compartments: number;
  average_pct: number | null;
  by_section: MisAcademicsSectionRow[];
}

export interface ExamTermItem {
  id: string;
  academic_session_id: string;
  name: string;
  term_code: string;
  weightage_pct: number;
  starts_on: string | null;
  ends_on: string | null;
  status: "draft" | "scheduled" | "marks_entry" | "moderated" | "published" | "locked";
  published_at: string | null;
}

export interface AnnouncementItem {
  id: string;
  circular_no: string | null;
  title: string;
  localized_title?: string;
  body: string;
  localized_body?: string;
  category: string;
  priority: "normal" | "important" | "urgent";
  audience_roles: string[];
  publish_at: string;
  expires_at: string | null;
  requires_acknowledgement: boolean;
  is_pinned: boolean;
  status: string;
}

export interface PortalNotificationItem {
  id: string;
  category: string;
  title: string;
  body: string;
  action_url: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface NotificationsListResponse {
  unread_count: number;
  total: number;
  items: PortalNotificationItem[];
}

export interface RefundRecordItem {
  id: string;
  gateway_order_id: string;
  student_id: string;
  amount_paise: number;
  reason: string;
  status: string;
  created_at: string;
}

export interface LeaveRequestItem {
  id: string;
  staff_id: string;
  leave_type: string;
  starts_on: string;
  ends_on: string;
  total_days: number;
  reason: string;
  status: string;
  created_at: string;
}

export interface StaffAttendanceItem {
  staff_id: string;
  employee_code: string;
  full_name: string;
  staff_category: string;
  status: "present" | "late" | "half_day" | "absent" | "on_leave" | null;
}

export interface StaffAttendanceListResponse {
  date: string;
  items: StaffAttendanceItem[];
}

export interface PrincipalSecondaryData {
  admissionsFunnel: MisAdmissionsFunnelResponse | null;
  admissionsFunnelUnavailableReason: string | null;
  examTerms: ExamTermItem[];
  academicsSummary: MisAcademicsSummaryResponse | null;
  academicsUnavailableReason: string | null;
  announcements: AnnouncementItem[];
  notifications: NotificationsListResponse | null;
  pendingRefunds: RefundRecordItem[];
  pendingLeaveRequests: LeaveRequestItem[];
  staffAttendance: StaffAttendanceListResponse | null;
}
