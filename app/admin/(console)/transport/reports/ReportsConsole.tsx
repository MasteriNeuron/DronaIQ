"use client";

import { useEffect, useState } from "react";
import type { TransportOperationsSnapshot } from "@/lib/modules/transport-operations/types";
import {
  buildCsv,
  downloadCsv,
  formatInrFromPaise,
  transportApi,
  type FleetAnalytics,
  type TransportZoneRow,
} from "../_lib/api";
import { summarizeRoutes } from "../_lib/directory";
import {
  TrnBadge,
  TrnBanner,
  TrnCard,
  TrnComplianceMeter,
  TrnEmpty,
  TrnKpi,
  TrnUtilizationMeter,
} from "../_components/TransportUI";

export function ReportsConsole() {
  const [snapshot, setSnapshot] = useState<TransportOperationsSnapshot | null>(null);
  const [analytics, setAnalytics] = useState<FleetAnalytics | null>(null);
  const [zones, setZones] = useState<TransportZoneRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      transportApi.getSnapshot(),
      transportApi.getAnalytics(),
      transportApi.listZones(),
    ])
      .then(([snap, anal, zoneRes]) => {
        if (!active) return;
        setSnapshot(snap);
        setAnalytics(anal);
        setZones(zoneRes.items ?? []);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load fleet analytics.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function exportRoutesCsv() {
    if (!snapshot) return;
    const summaries = summarizeRoutes(snapshot);
    const csv = buildCsv(
      ["Route Code", "Route Name", "Status", "Vehicle", "Driver", "Attendant", "Stops", "Active Students", "AM Start", "PM Start"],
      summaries.map((s) => [
        s.route.route_code,
        s.route.name,
        s.route.status,
        s.route.vehicle_reg_no ?? "",
        s.route.driver_name ?? "",
        s.route.attendant_name ?? "",
        s.stopCount,
        s.activeStudents,
        s.route.morning_start_time ?? "",
        s.route.afternoon_start_time ?? "",
      ]),
    );
    downloadCsv("dronaiq-transport-routes.csv", csv);
  }

  function exportAssignmentsCsv() {
    if (!snapshot) return;
    const csv = buildCsv(
      ["Student", "Class", "Route Code", "Route Name", "Pickup Stop", "Drop Stop", "Effective From", "Status"],
      snapshot.assignments.map((a) => [
        a.student_name,
        a.class_name ?? "",
        a.route_code,
        a.route_name,
        a.pickup_stop_name,
        a.drop_stop_name,
        a.effective_from,
        a.status,
      ]),
    );
    downloadCsv("dronaiq-transport-student-allocations.csv", csv);
  }

  function exportTripsCsv() {
    if (!snapshot) return;
    const csv = buildCsv(
      ["Trip Date", "Route Code", "Direction", "Status", "Delay (min)", "Started At", "Completed At", "Note"],
      snapshot.trips.map((t) => [
        t.trip_date,
        t.route_code,
        t.direction,
        t.status,
        t.delay_minutes ?? 0,
        t.started_at ?? "",
        t.completed_at ?? "",
        t.freshness_note ?? "",
      ]),
    );
    downloadCsv("dronaiq-transport-trips.csv", csv);
  }

  function exportZonesCsv() {
    const csv = buildCsv(
      ["Zone Code", "Zone Name", "Min km", "Max km", "Monthly Fee (INR)", "Campus"],
      zones.map((z) => [
        z.code,
        z.name,
        z.min_distance_km,
        z.max_distance_km,
        (z.monthly_fee_paise / 100).toFixed(2),
        z.campus_code,
      ]),
    );
    downloadCsv("dronaiq-transport-zones.csv", csv);
  }

  return (
    <div>
      <div className="trn-header">
        <div>
          <h1 className="trn-title">Fleet Analytics, Conflicts &amp; Registers</h1>
          <p className="trn-subtitle">
            Utilization metrics, statutory compliance health, route schedule conflicts, and printable / CSV-exportable registers.
          </p>
        </div>
        <div className="trn-actions">
          <button type="button" className="trn-btn trn-btn-primary" onClick={() => window.print()}>
            Print Executive Report
          </button>
        </div>
      </div>

      {error ? (
        <TrnBanner tone="danger" onDismiss={() => setError(null)}>
          {error}
        </TrnBanner>
      ) : null}

      <div className="trn-grid-kpi">
        <TrnKpi
          label="Fleet Utilization"
          value={analytics ? `${analytics.utilization_pct}%` : "—"}
          note={
            analytics
              ? `${analytics.active_assigned_students} / ${analytics.total_capacity_seats} seats`
              : "Loading…"
          }
        />
        <TrnKpi
          label="Active Vehicles"
          value={analytics ? `${analytics.active_vehicles} / ${analytics.total_vehicles}` : "—"}
          note={analytics ? `${analytics.active_routes} active routes` : "Loading…"}
        />
        <TrnKpi
          label="Compliance Status"
          value={analytics ? `${analytics.compliance.compliant} OK` : "—"}
          note={
            analytics
              ? `${analytics.compliance.expiring_soon} soon · ${analytics.compliance.expired} expired`
              : "Loading…"
          }
          tone={analytics && analytics.compliance.expired > 0 ? "danger" : "success"}
        />
        <TrnKpi
          label="Route Conflicts"
          value={analytics ? analytics.route_conflicts_count : "—"}
          note={analytics && analytics.route_conflicts_count > 0 ? "Needs resolution" : "No overlaps"}
          tone={analytics && analytics.route_conflicts_count > 0 ? "warning" : "success"}
        />
        <TrnKpi
          label="Maintenance Spend"
          value={analytics ? formatInrFromPaise(analytics.total_maintenance_cost_paise) : "—"}
        />
        <TrnKpi
          label="Fuel Spend"
          value={analytics ? formatInrFromPaise(analytics.total_fuel_cost_paise) : "—"}
        />
      </div>

      {analytics ? (
        <div style={{ marginBottom: "1.25rem" }}>
          <TrnCard
            title="Capacity & Compliance Visual Breakdown"
            subtitle="Computed live from active assignments, configured bus seating, and statutory documents"
          >
            <div className="trn-grid-2">
              <TrnUtilizationMeter
                assigned={analytics.active_assigned_students}
                capacity={analytics.total_capacity_seats}
                utilizationPct={analytics.utilization_pct}
              />
              <TrnComplianceMeter
                compliant={analytics.compliance.compliant}
                expiringSoon={analytics.compliance.expiring_soon}
                expired={analytics.compliance.expired}
              />
            </div>
          </TrnCard>
        </div>
      ) : null}

      <div className="trn-grid-2">
        <TrnCard
          title="Route Schedule Conflicts"
          subtitle="Detected vehicle or driver overlaps across active morning/afternoon windows"
        >
          {loading ? (
            <TrnEmpty title="Analyzing route schedules…" />
          ) : !analytics || analytics.route_conflicts.length === 0 ? (
            <TrnEmpty title="No schedule conflicts detected" detail="All active vehicles and drivers have non-overlapping windows." />
          ) : (
            <div className="trn-table-wrap">
              <table className="trn-table">
                <thead>
                  <tr>
                    <th>Conflict Type</th>
                    <th>Resource ID</th>
                    <th>Affected Routes</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.route_conflicts.map((c, idx) => (
                    <tr key={`${c.resource_id}-${idx}`}>
                      <td>
                        <TrnBadge tone="warning">{c.type.replace("_", " ")}</TrnBadge>
                      </td>
                      <td className="trn-mono">{c.resource_id.slice(0, 8)}…</td>
                      <td className="trn-mono">{c.route_ids.map((id) => id.slice(0, 8)).join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TrnCard>

        <TrnCard
          title="Exportable Registers (CSV)"
          subtitle="Formula-safe CSV exports for school administration, compliance audits, and transport offices"
        >
          <div style={{ display: "grid", gap: "0.85rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontWeight: 650 }}>Route Roster &amp; Capacity</div>
                <div className="trn-help">{snapshot?.routes.length ?? 0} routes with crew and stop counts</div>
              </div>
              <button
                type="button"
                className="trn-btn trn-btn-secondary trn-btn-sm"
                disabled={!snapshot}
                onClick={exportRoutesCsv}
              >
                Download CSV
              </button>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontWeight: 650 }}>Student Transport Allocations</div>
                <div className="trn-help">{snapshot?.assignments.length ?? 0} pickup/drop assignments</div>
              </div>
              <button
                type="button"
                className="trn-btn trn-btn-secondary trn-btn-sm"
                disabled={!snapshot}
                onClick={exportAssignmentsCsv}
              >
                Download CSV
              </button>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontWeight: 650 }}>Trip Execution Register</div>
                <div className="trn-help">{snapshot?.trips.length ?? 0} logged pickup/drop trips</div>
              </div>
              <button
                type="button"
                className="trn-btn trn-btn-secondary trn-btn-sm"
                disabled={!snapshot}
                onClick={exportTripsCsv}
              >
                Download CSV
              </button>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontWeight: 650 }}>Distance &amp; Fee Zones</div>
                <div className="trn-help">{zones.length} configured distance slabs</div>
              </div>
              <button
                type="button"
                className="trn-btn trn-btn-secondary trn-btn-sm"
                disabled={zones.length === 0}
                onClick={exportZonesCsv}
              >
                Download CSV
              </button>
            </div>
          </div>
        </TrnCard>
      </div>
    </div>
  );
}
