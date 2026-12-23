"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { TransportOperationsSnapshot } from "@/lib/modules/transport-operations/types";
import {
  formatInrFromPaise,
  transportApi,
  type FleetAnalytics,
  type GpsProviderStatus,
} from "./_lib/api";
import { formatDateTime, formatShortTime, summarizeRoutes } from "./_lib/directory";
import {
  TrnBadge,
  TrnBanner,
  TrnCard,
  TrnComplianceMeter,
  TrnEmpty,
  TrnGpsStatusBadge,
  TrnKpi,
  TrnUtilizationMeter,
} from "./_components/TransportUI";

export function TransportOverviewConsole() {
  const [snapshot, setSnapshot] = useState<TransportOperationsSnapshot | null>(null);
  const [analytics, setAnalytics] = useState<FleetAnalytics | null>(null);
  const [gpsStatus, setGpsStatus] = useState<GpsProviderStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([
      transportApi.getSnapshot(),
      transportApi.getAnalytics(),
      transportApi.getGpsStatus(),
    ])
      .then(([snap, anal, gps]) => {
        if (!active) return;
        setSnapshot(snap);
        setAnalytics(anal);
        setGpsStatus(gps);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load transport overview.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const routeSummaries = snapshot ? summarizeRoutes(snapshot) : [];
  const activeTrips = snapshot ? snapshot.trips.filter((t) => t.status === "in_progress") : [];
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayTrips = snapshot ? snapshot.trips.filter((t) => t.trip_date === todayStr) : [];

  return (
    <div>
      <section className="trn-hero">
        <div className="trn-hero-row">
          <div>
            <div className="trn-hero-eyebrow">DronaIQ Fleet Command · Safety &amp; Operations</div>
            <h1 className="trn-hero-title">Transport &amp; Fleet Operations</h1>
            <p className="trn-hero-subtitle">
              Real-time trip supervision, route capacity utilization, statutory compliance health, and fail-safe GPS status.
            </p>
          </div>
          <div className="trn-actions">
            <TrnGpsStatusBadge status={gpsStatus} />
            <button
              type="button"
              className="trn-btn trn-btn-ghost-dark"
              onClick={() => {
                setLoading(true);
                setRefreshTick((n) => n + 1);
              }}
              disabled={loading}
            >
              {loading ? "Refreshing…" : "Refresh"}
            </button>
            <Link href="/admin/transport/operations" className="trn-btn trn-btn-gold">
              Live Dispatch →
            </Link>
          </div>
        </div>
      </section>

      {error ? (
        <TrnBanner tone="danger" onDismiss={() => setError(null)}>
          {error}
        </TrnBanner>
      ) : null}

      {gpsStatus && !gpsStatus.enabled ? (
        <TrnBanner tone="warning">
          <span>
            <strong>GPS Provider Unconfigured (Fail-Safe):</strong>{" "}
            {gpsStatus.reason ?? "External GPS polling is disabled. No live coordinates are fabricated."}
          </span>
        </TrnBanner>
      ) : null}

      {analytics && analytics.compliance.expired > 0 ? (
        <TrnBanner tone="danger">
          <span>
            <strong>Compliance Alert:</strong> {analytics.compliance.expired} vehicle or crew document(s) have
            expired and {analytics.compliance.expiring_soon} are expiring soon. Seat allocation is blocked on
            non-compliant vehicles.
          </span>
        </TrnBanner>
      ) : null}

      {analytics && analytics.route_conflicts_count > 0 ? (
        <TrnBanner tone="warning">
          <span>
            <strong>Route Conflict Detected:</strong> {analytics.route_conflicts_count} active vehicle or driver
            schedule overlap(s) need attention.{" "}
            <Link href="/admin/transport/reports" style={{ textDecoration: "underline", fontWeight: 650 }}>
              Inspect conflict report
            </Link>
          </span>
        </TrnBanner>
      ) : null}

      <div className="trn-grid-kpi">
        <TrnKpi
          label="Active Vehicles"
          value={analytics ? `${analytics.active_vehicles} / ${analytics.total_vehicles}` : "—"}
          note={analytics ? `${analytics.total_capacity_seats} total seats` : "Loading…"}
        />
        <TrnKpi
          label="Active Routes"
          value={analytics ? analytics.active_routes : "—"}
          note={snapshot ? `${snapshot.routes.length} configured` : "Loading…"}
        />
        <TrnKpi
          label="Seat Utilization"
          value={analytics ? `${analytics.utilization_pct}%` : "—"}
          note={analytics ? `${analytics.active_assigned_students} active students` : "Loading…"}
          tone={analytics && analytics.utilization_pct >= 90 ? "warning" : "success"}
        />
        <TrnKpi
          label="Active Trips"
          value={snapshot ? activeTrips.length : "—"}
          note={snapshot ? `${todayTrips.length} trips today` : "Loading…"}
          tone={activeTrips.length > 0 ? "info" : "neutral"}
        />
        <TrnKpi
          label="Open Incidents"
          value={analytics ? analytics.open_incidents_count : "—"}
          note={analytics && analytics.open_incidents_count > 0 ? "Action required" : "All clear"}
          tone={analytics && analytics.open_incidents_count > 0 ? "danger" : "success"}
        />
        <TrnKpi
          label="Fleet Spend"
          value={
            analytics
              ? formatInrFromPaise(analytics.total_maintenance_cost_paise + analytics.total_fuel_cost_paise)
              : "—"
          }
          note={analytics ? `Fuel ${formatInrFromPaise(analytics.total_fuel_cost_paise)}` : "Loading…"}
        />
      </div>

      <div className="trn-grid-2">
        <TrnCard
          title="Active & Recent Trips"
          subtitle="Live pickup and drop runs across school routes"
          action={
            <Link href="/admin/transport/operations" className="trn-btn trn-btn-secondary trn-btn-sm">
              Manage Trips
            </Link>
          }
        >
          {!snapshot || snapshot.trips.length === 0 ? (
            <TrnEmpty title="No trips recorded yet" detail="Start a pickup or drop trip from Live Operations." />
          ) : (
            <div className="trn-table-wrap">
              <table className="trn-table">
                <thead>
                  <tr>
                    <th>Route</th>
                    <th>Direction</th>
                    <th>Status</th>
                    <th>Delay</th>
                    <th>Last Ping</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.trips.slice(0, 8).map((trip) => (
                    <tr key={trip.id}>
                      <td>
                        <div style={{ fontWeight: 650 }}>{trip.route_code}</div>
                        <div className="trn-help">{trip.trip_date}</div>
                      </td>
                      <td style={{ textTransform: "capitalize" }}>{trip.direction}</td>
                      <td>
                        <TrnBadge
                          tone={
                            trip.status === "in_progress"
                              ? "info"
                              : trip.status === "completed"
                                ? "success"
                                : trip.status === "cancelled"
                                  ? "danger"
                                  : "neutral"
                          }
                        >
                          {trip.status.replace("_", " ")}
                        </TrnBadge>
                      </td>
                      <td>{trip.delay_minutes ? `${trip.delay_minutes} min` : "On time"}</td>
                      <td>{formatDateTime(trip.last_ping_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TrnCard>

        <TrnCard
          title="Fleet Capacity & Statutory Compliance"
          subtitle="Live seat allocation ratio and vehicle/crew document health"
          action={
            <Link href="/admin/transport/reports" className="trn-btn trn-btn-secondary trn-btn-sm">
              Full Analytics
            </Link>
          }
        >
          {analytics ? (
            <div style={{ display: "grid", gap: "1.25rem" }}>
              <TrnUtilizationMeter
                assigned={analytics.active_assigned_students}
                capacity={analytics.total_capacity_seats}
                utilizationPct={analytics.utilization_pct}
              />
              <div>
                <div style={{ fontSize: "0.82rem", fontWeight: 650, color: "var(--trn-deep-navy)", marginBottom: "0.45rem" }}>
                  Document Compliance Health
                </div>
                <TrnComplianceMeter
                  compliant={analytics.compliance.compliant}
                  expiringSoon={analytics.compliance.expiring_soon}
                  expired={analytics.compliance.expired}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "0.4rem", borderTop: "1px solid var(--trn-border)" }}>
                <span style={{ fontSize: "0.84rem", color: "var(--trn-ink-muted)" }}>Active route schedule conflicts</span>
                <TrnBadge tone={analytics.route_conflicts_count > 0 ? "warning" : "success"}>
                  {analytics.route_conflicts_count}
                </TrnBadge>
              </div>
            </div>
          ) : (
            <TrnEmpty title="Loading fleet analytics…" />
          )}
        </TrnCard>

        <TrnCard
          title="Route Capacity & Coverage"
          subtitle="Assigned students, stops, and schedule windows"
          action={
            <Link href="/admin/transport/routes" className="trn-btn trn-btn-secondary trn-btn-sm">
              Configure Routes
            </Link>
          }
        >
          {routeSummaries.length === 0 ? (
            <TrnEmpty title="No routes configured" detail="Create your first route and stop sequence." />
          ) : (
            <div className="trn-table-wrap">
              <table className="trn-table">
                <thead>
                  <tr>
                    <th>Route</th>
                    <th>Vehicle / Driver</th>
                    <th>Stops</th>
                    <th>Students</th>
                    <th>Timings</th>
                  </tr>
                </thead>
                <tbody>
                  {routeSummaries.slice(0, 8).map((item) => (
                    <tr key={item.route.id}>
                      <td>
                        <div style={{ fontWeight: 650 }}>
                          {item.route.route_code} — {item.route.name}
                        </div>
                        <TrnBadge tone={item.route.status === "active" ? "success" : "neutral"}>
                          {item.route.status}
                        </TrnBadge>
                      </td>
                      <td>
                        <div>{item.route.vehicle_reg_no ?? "Unassigned"}</div>
                        <div className="trn-help">{item.route.driver_name ?? "No driver"}</div>
                      </td>
                      <td>{item.stopCount}</td>
                      <td>{item.activeStudents}</td>
                      <td>
                        <div className="trn-help">AM {formatShortTime(item.route.morning_start_time)}</div>
                        <div className="trn-help">PM {formatShortTime(item.route.afternoon_start_time)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TrnCard>

        <TrnCard
          title="Active Transport Notices"
          subtitle="Delay alerts and announcements visible to authorized guardians"
          action={
            <Link href="/admin/transport/operations" className="trn-btn trn-btn-secondary trn-btn-sm">
              Post Notice
            </Link>
          }
        >
          {!snapshot || snapshot.notices.length === 0 ? (
            <TrnEmpty title="No active transport notices" detail="Publish route delays or advisories from Live Operations." />
          ) : (
            <div style={{ display: "grid", gap: "0.75rem" }}>
              {snapshot.notices.slice(0, 5).map((notice) => (
                <div
                  key={notice.id}
                  style={{
                    border: "1px solid var(--trn-border)",
                    borderRadius: "0.75rem",
                    padding: "0.85rem",
                    background: "var(--trn-warm-white)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                    <strong style={{ fontSize: "0.875rem", color: "var(--trn-deep-navy)" }}>{notice.title}</strong>
                    <TrnBadge
                      tone={
                        notice.severity === "urgent"
                          ? "danger"
                          : notice.severity === "delay"
                            ? "warning"
                            : "info"
                      }
                    >
                      {notice.severity}
                    </TrnBadge>
                  </div>
                  <p style={{ margin: "0.35rem 0", fontSize: "0.8125rem", color: "var(--trn-ink-muted)" }}>
                    {notice.body}
                  </p>
                  <div className="trn-help">Expires {formatDateTime(notice.expires_at)}</div>
                </div>
              ))}
            </div>
          )}
        </TrnCard>
      </div>
    </div>
  );
}
