export interface TransportStopRow {
  id: string;
  tenant_id?: string;
  route_id?: string;
  stop_order: number;
  name: string;
  landmark: string | null;
  scheduled_pickup_time: string | null;
  scheduled_drop_time: string | null;
}

export interface TransportRouteRow {
  id: string;
  route_code: string;
  name: string;
  status: "active" | "inactive";
  vehicle_id: string | null;
  vehicle_reg_no: string | null;
  driver_id: string;
  driver_name: string | null;
  attendant_id: string | null;
  attendant_name: string | null;
  morning_start_time: string | null;
  afternoon_start_time: string | null;
  stops: TransportStopRow[];
}

export interface TransportAssignmentRow {
  id: string;
  student_id: string;
  student_name: string;
  class_name: string | null;
  route_id: string;
  route_code: string;
  route_name: string;
  pickup_stop_id: string;
  pickup_stop_name: string;
  drop_stop_id: string;
  drop_stop_name: string;
  effective_from: string;
  effective_to: string | null;
  status: "active" | "paused" | "ended";
}

export interface TransportTripRow {
  id: string;
  route_id: string;
  route_code: string;
  vehicle_id: string;
  trip_date: string;
  direction: "pickup" | "drop";
  status: "scheduled" | "in_progress" | "completed" | "cancelled";
  started_at: string | null;
  completed_at: string | null;
  last_stop_id: string | null;
  last_ping_at: string | null;
  freshness_note: string | null;
  delay_minutes: number | null;
}

export interface TransportNoticeRow {
  id: string;
  route_id: string | null;
  title: string;
  body: string;
  severity: "info" | "delay" | "urgent";
  expires_at: string;
  created_by: string;
  created_at: string;
}

export interface TransportStudentRow {
  id: string;
  full_name: string;
  class_label: string | null;
  admission_no: string | null;
}

export interface TransportVehicleRow {
  id: string;
  reg_no: string;
  route_label: string | null;
}

export interface TransportStaffRow {
  id: string;
  role: "driver" | "attendant";
  full_name: string;
  vehicle_id: string | null;
}

export interface TransportOperationsSnapshot {
  routes: TransportRouteRow[];
  assignments: TransportAssignmentRow[];
  trips: TransportTripRow[];
  notices: TransportNoticeRow[];
  students: TransportStudentRow[];
  vehicles: TransportVehicleRow[];
  staff: TransportStaffRow[];
}

export interface ParentTransportChild {
  student_id: string;
  student_name: string;
  class_name: string | null;
  admission_no: string | null;
  assignment: null | {
    id: string;
    route_id: string;
    route_code: string;
    route_name: string;
    vehicle_reg_no: string | null;
    pickup_stop_id: string;
    pickup_stop_name: string;
    drop_stop_id: string;
    drop_stop_name: string;
    effective_from: string;
  };
  route: null | {
    id: string;
    route_code: string;
    name: string;
    vehicle_reg_no: string | null;
    stops: Array<{
      id: string;
      stop_order: number;
      name: string;
      landmark: string | null;
      scheduled_pickup_time: string | null;
      scheduled_drop_time: string | null;
    }>;
    trip: null | {
      id: string;
      direction: "pickup" | "drop";
      status: "scheduled" | "in_progress";
      trip_date: string;
      last_stop_id: string | null;
      last_ping_at: string | null;
      delay_minutes: number | null;
      freshness_note: string | null;
    };
  };
  latest_event: null | {
    id: string;
    event_type: "boarded" | "alighted" | "absent";
    recorded_at: string;
    stop_name: string | null;
    trip_id: string;
  };
}

export interface ParentTransportSummary {
  children: ParentTransportChild[];
  boarding_events: Array<{
    id: string;
    trip_id: string;
    student_id: string;
    stop_id: string;
    event_type: "boarded" | "alighted" | "absent";
    recorded_at: string;
    recorded_by: string;
  }>;
  notices: Array<Omit<TransportNoticeRow, "created_by">>;
}
