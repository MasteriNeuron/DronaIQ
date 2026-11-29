export type TransportViewMode = "family" | "operations";

export type TransportShift = "morning_pickup" | "afternoon_drop" | "custom";

export type BoardingStatus =
  | "scheduled"
  | "awaiting_pickup"
  | "boarded"
  | "dropped_off"
  | "absent"
  | "unknown";

export type FeedFreshnessState = "fresh" | "stale" | "unavailable";

export type RouteStopState = "completed" | "current" | "upcoming" | "skipped";

export interface RouteStopItem {
  id: string;
  sequence: number;
  stopName: string;
  /** Scheduled stop arrival/departure (ISO timestamp or HH:MM label). */
  scheduledTime?: string | null;
  /** Verified actual arrival/departure timestamp/label (distinct from scheduled & estimated). */
  actualTime?: string | null;
  /** Estimated arrival timestamp/label from authoritative source (never fabricated client-side). */
  estimatedTime?: string | null;
  state: RouteStopState;
  note?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface BusRouteSummary {
  id: string;
  routeCode: string;
  routeName: string;
  shift: TransportShift;
  customShiftLabel?: string | null;
  vehicleLabel?: string | null;
  vehicleRegNo?: string | null;
  /** Authorised operational staff labels only (no full personal phone numbers). */
  driverName?: string | null;
  attendantName?: string | null;
  staffPhoneLast4?: string | null;
  contractorName?: string | null;
  feedFreshness: FeedFreshnessState;
  lastLocationUpdatedAt?: string | null;
  locationLabel?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  activeTripVerified?: boolean;
  delayMinutes?: number | null;
  currentStopName?: string | null;
  currentStopSequence?: number | null;
  totalStopsCount?: number | null;
  stops: readonly RouteStopItem[];
  operationalNotes?: string | null;
}

export interface ChildTransportAssignment {
  studentId: string;
  studentName: string;
  className?: string | null;
  section?: string | null;
  routeId?: string | null;
  morningRouteId?: string | null;
  afternoonRouteId?: string | null;
  vehicleLabel?: string | null;
  morningStopName?: string | null;
  afternoonStopName?: string | null;
  boardingStatus: BoardingStatus;
  lastEventAt?: string | null;
  lastEventNote?: string | null;
}

export interface BoardingEventRecord {
  id: string;
  studentId: string;
  shift?: TransportShift | null;
  label: string;
  status: BoardingStatus;
  /** Event is presented as confirmed strictly when `confirmed === true`. */
  confirmed: boolean;
  timestampIso: string;
  sourceLabel?: string | null;
  stopName?: string | null;
  note?: string | null;
}

export type TransportNoticeCategory =
  | "delay"
  | "stop_change"
  | "feed_issue"
  | "announcement"
  | "boarding"
  | "exception"
  | "operational_note";

export type TransportNoticeSeverity = "info" | "attention" | "exception";

export interface TransportNoticeItem {
  id: string;
  routeId?: string | null;
  studentId?: string | null;
  category: TransportNoticeCategory;
  severity: TransportNoticeSeverity;
  title: string;
  message: string;
  timestampIso: string;
  isException?: boolean;
}

export interface TransportWorkspaceProps {
  viewMode?: TransportViewMode;
  schoolName?: string | null;
  routes: readonly BusRouteSummary[];
  childAssignments: readonly ChildTransportAssignment[];
  boardingEvents?: readonly BoardingEventRecord[];
  notices?: readonly TransportNoticeItem[];
  selectedWardId?: string;
  onSelectWard?: (studentId: string) => void;
  selectedRouteId?: string;
  onSelectRoute?: (routeId: string) => void;
  selectedShift?: TransportShift;
  onSelectShift?: (shift: TransportShift) => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  isLoading?: boolean;
  errorMessage?: string | null;
  staleErrorMessage?: string | null;
  authState?: "ok" | "unauthorized" | "forbidden";
  onRetry?: () => void;
  /** Gates fleet driver/attendant identity labels strictly to authorised staff/operations contexts. */
  showFleetStaffMetadata?: boolean;
  className?: string;
}
