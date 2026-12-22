export interface Visit {
  id: string; pass_no: string; pass_code: string | null; visit_kind: string; visitor_type: string; visitor_name: string; phone: string | null; status: string; purpose: string;
  campus_id: string | null; campus_name: string | null; host_staff_id: string | null; host_name: string | null; company_name: string | null; item_description: string | null; access_zone: string | null;
  expected_start: string | null; expected_end: string | null; valid_until: string | null; vehicle_no: string | null; badge_no: string | null; id_proof_type: string | null;
  student_linked: boolean; student?: { id: string; name: string; class_label: string; section: string | null } | null; requires_principal: boolean; restricted: boolean;
  arrived_at: string | null; checked_in_at: string | null; checked_out_at: string | null; denial_reason: string | null; cancel_reason: string | null; evacuation_state: string | null; created_at: string;
}
export interface Pickup {
  id: string; pass_no: string; status: string; campus_id: string | null; reason: string; student: { id: string; name: string; class_label: string; section: string | null } | null;
  guardian_id: string | null; authorization_id: string | null; person_name: string; relationship: string | null; verification_method: string; verified_basis: string | null;
  approved_at: string | null; exited_at: string | null; created_at: string; handover: { released_at: string; person_name: string; id_checked: boolean } | null;
}
export interface Campus { id: string; name: string }
export interface Dashboard {
  today: string; campuses: Campus[];
  counts: { on_campus: number; expected_today: number; pending_approvals: number; checked_in_today: number; checked_out_today: number; overstay: number; overdue_expected: number; restricted_open: number; pickups_open: number; pickups_released_today: number };
  on_campus: Visit[]; expected: Visit[]; pending: Visit[]; pickups: Pickup[];
}
export interface Host { id: string; full_name: string; designation: string | null; department: string | null; reachable: boolean }
export interface StudentHit { id: string; full_name: string; admission_no: string; class_label: string; section: string | null; campus_id: string | null }
export interface VisitList { total: number; rows: Visit[] }
export interface VisitDetail { visit: Visit; documents: { id: string; doc_kind: string; label: string; document_ref: string; created_at: string }[]; timeline: { action: string; actor_role: string | null; at: string }[] }
export interface PassData { pass: Visit; qr_payload: string }
export interface Candidates {
  student: { id: string; name: string; class_label: string; section: string | null; campus_id: string | null };
  guardians: { guardian_id: string; name: string; relationship: string; has_app_account: boolean; authorized: boolean; phone: string | null }[];
  authorizations: { id: string; person_name: string; relationship: string; valid_to: string; authorized: boolean }[]; third_party_supported: boolean;
}
export interface Restriction { id: string; campus_id: string | null; person_name: string; phone: string | null; id_proof_last4: string | null; level: string; reason: string; valid_until: string | null; status: string; created_at: string; lifted_at: string | null; lift_note: string | null }
export interface Emergency {
  generated_at: string; campus_id: string | null; totals: { on_campus: number; accounted: number; missing: number; unaccounted: number };
  visitors: { id: string; pass_no: string; visitor_name: string; phone: string; visit_kind: string; campus_id: string | null; host_name: string | null; host_phone: string | null; badge_no: string | null; company_name: string | null; checked_in_at: string; evacuation_state: string | null; with_student: boolean }[];
  pickups_in_progress: Pickup[];
}
export interface Analytics {
  from: string; to: string; avg_stay_minutes: number | null; refused_attempts: number;
  totals: { visits: number; arrived: number; denied: number; cancelled: number; walk_ins: number; appointments: number; restricted: number; on_campus_now: number };
  by_kind: { kind: string; count: number }[]; by_day: { day: string; count: number }[]; peak_hours: { hour: number; count: number }[]; top_hosts: { host: string; count: number }[];
  pickups: { requested: number; released: number; denied: number; cancelled: number };
}
export interface AuditRow { id: string; action: string; actor_role: string | null; resource_type: string; resource_id: string | null; campus_id: string | null; detail: Record<string, unknown>; at: string }
