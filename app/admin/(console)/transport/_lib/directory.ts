import type {
  TransportAssignmentRow,
  TransportOperationsSnapshot,
  TransportRouteRow,
  TransportTripRow,
} from "@/lib/modules/transport-operations/types";

export interface RouteAssignmentSummary {
  route: TransportRouteRow;
  activeStudents: number;
  pausedStudents: number;
  endedStudents: number;
  stopCount: number;
  activeTrip: TransportTripRow | null;
}

export function summarizeRoutes(snapshot: TransportOperationsSnapshot): RouteAssignmentSummary[] {
  const byRoute = new Map<string, { active: number; paused: number; ended: number }>();
  for (const a of snapshot.assignments) {
    const cur = byRoute.get(a.route_id) ?? { active: 0, paused: 0, ended: 0 };
    if (a.status === "active") cur.active += 1;
    else if (a.status === "paused") cur.paused += 1;
    else cur.ended += 1;
    byRoute.set(a.route_id, cur);
  }

  const activeTripByRoute = new Map<string, TransportTripRow>();
  for (const t of snapshot.trips) {
    if (t.status === "in_progress" && !activeTripByRoute.has(t.route_id)) {
      activeTripByRoute.set(t.route_id, t);
    }
  }

  return snapshot.routes.map((route) => {
    const counts = byRoute.get(route.id) ?? { active: 0, paused: 0, ended: 0 };
    return {
      route,
      activeStudents: counts.active,
      pausedStudents: counts.paused,
      endedStudents: counts.ended,
      stopCount: route.stops.length,
      activeTrip: activeTripByRoute.get(route.id) ?? null,
    };
  });
}

export function filterRoutes(
  routes: TransportRouteRow[],
  query: string,
  statusFilter: "all" | "active" | "inactive",
): TransportRouteRow[] {
  const q = query.trim().toLowerCase();
  return routes.filter((r) => {
    if (statusFilter !== "all" && r.status !== statusFilter) return false;
    if (!q) return true;
    return (
      r.route_code.toLowerCase().includes(q) ||
      r.name.toLowerCase().includes(q) ||
      (r.vehicle_reg_no ?? "").toLowerCase().includes(q) ||
      (r.driver_name ?? "").toLowerCase().includes(q) ||
      r.stops.some((s) => s.name.toLowerCase().includes(q))
    );
  });
}

export function filterAssignments(
  assignments: TransportAssignmentRow[],
  query: string,
  routeId: string,
  status: "all" | "active" | "paused" | "ended",
): TransportAssignmentRow[] {
  const q = query.trim().toLowerCase();
  return assignments.filter((a) => {
    if (routeId !== "all" && a.route_id !== routeId) return false;
    if (status !== "all" && a.status !== status) return false;
    if (!q) return true;
    return (
      a.student_name.toLowerCase().includes(q) ||
      (a.class_name ?? "").toLowerCase().includes(q) ||
      a.route_code.toLowerCase().includes(q) ||
      a.pickup_stop_name.toLowerCase().includes(q) ||
      a.drop_stop_name.toLowerCase().includes(q)
    );
  });
}

export function formatShortTime(value: string | null | undefined): string {
  if (!value) return "—";
  return value.length >= 5 ? value.slice(0, 5) : value;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
