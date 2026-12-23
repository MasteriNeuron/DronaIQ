"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  type DashboardHostelRow,
  describeHostelError,
  hostelApi,
  occupancyPct,
} from "./_lib/api";
import {
  EmptyState,
  FeedbackBanner,
  KpiTile,
  LoadingBlock,
  OccupancyBar,
  PageHero,
  StatusBadge,
} from "./_components/HostelUI";

export function HostelDashboardConsole() {
  const [rows, setRows] = useState<DashboardHostelRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await hostelApi.dashboard();
      setRows(Array.isArray(data.hostels) ? data.hostels : []);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(id);
  }, [load]);

  const filtered = useMemo(() => {
    return rows.filter((h) => {
      if (kindFilter !== "all" && h.kind !== kindFilter) return false;
      if (statusFilter !== "all" && h.status !== statusFilter) return false;
      return true;
    });
  }, [rows, kindFilter, statusFilter]);

  const totals = useMemo(() => {
    let beds = 0;
    let occupied = 0;
    let reserved = 0;
    let vacant = 0;
    let waitlisted = 0;
    let appsWaiting = 0;
    let leavesWaiting = 0;
    let onLeave = 0;
    let overdue = 0;
    let missing = 0;
    let transfersWaiting = 0;
    let visitorsWaiting = 0;
    let visitorsInside = 0;
    let openRequests = 0;
    let openIncidents = 0;
    let hasIncidentAccess = false;
    let billingBlocked = 0;

    for (const h of filtered) {
      beds += h.occupancy.beds_total;
      occupied += h.occupancy.occupied;
      reserved += h.occupancy.reserved;
      vacant += h.occupancy.vacant;
      waitlisted += h.occupancy.waitlisted;
      appsWaiting += h.applications_waiting;
      leavesWaiting += h.leaves_waiting;
      onLeave += h.on_leave;
      overdue += h.overdue;
      missing += h.missing;
      transfersWaiting += h.transfers_waiting;
      visitorsWaiting += h.visitors_waiting;
      visitorsInside += h.visitors_inside;
      openRequests += h.open_requests;
      if (typeof h.open_incidents === "number") {
        hasIncidentAccess = true;
        openIncidents += h.open_incidents;
      }
      billingBlocked += h.billing_blocked;
    }

    const occRate = beds > 0 ? Math.round((occupied / beds) * 100) : 0;
    return {
      beds,
      occupied,
      reserved,
      vacant,
      occRate,
      waitlisted,
      appsWaiting,
      leavesWaiting,
      onLeave,
      overdue,
      missing,
      transfersWaiting,
      visitorsWaiting,
      visitorsInside,
      openRequests,
      openIncidents,
      hasIncidentAccess,
      billingBlocked,
    };
  }, [filtered]);

  return (
    <main className="hst-page">
      <PageHero
        eyebrow="Module 31 · Boarding Operations"
        title="Hostel & Boarding Command Centre"
        subtitle="Live occupancy, boarding admissions, leave safeguarding, roll-call readiness, visitors, and hostel maintenance across your authorised hostels."
        actions={
          <>
            <button
              type="button"
              className="hst-btn hst-btn-hero"
              onClick={() => void load()}
              disabled={loading}
            >
              {loading ? "Refreshing..." : "Refresh"}
            </button>
            <Link href="/admin/hostel/attendance" className="hst-btn hst-btn-gold">
              Open Roll-Call
            </Link>
          </>
        }
      />

      {error ? (
        <FeedbackBanner tone="danger" message={error} onDismiss={() => setError(null)} />
      ) : null}

      {totals.missing > 0 || totals.overdue > 0 ? (
        <FeedbackBanner
          tone="danger"
          message={`Safeguarding alert: ${totals.missing} boarder(s) marked missing and ${totals.overdue} overdue from approved leave. Open Leave & Pass immediately to verify return status.`}
        />
      ) : null}

      {totals.billingBlocked > 0 ? (
        <FeedbackBanner
          tone="warn"
          message={`${totals.billingBlocked} checked-in allocation(s) have blocked M11 fee billing. Open Allocations to retry invoice issuance once M11 fee structures are ready.`}
        />
      ) : null}

      <section className="hst-kpi-grid" aria-label="Hostel key metrics">
        <KpiTile
          label="Occupancy Rate"
          value={`${totals.occRate}%`}
          sub={`${totals.occupied} / ${totals.beds} active beds · ${totals.reserved} reserved`}
          tone="gold"
        />
        <KpiTile
          label="Vacant Beds"
          value={totals.vacant}
          sub={`${totals.waitlisted} waitlisted · ${totals.appsWaiting} apps waiting`}
          tone="ok"
        />
        <KpiTile
          label="Leave & Safeguarding"
          value={totals.onLeave}
          sub={`${totals.leavesWaiting} waiting · ${totals.overdue} overdue · ${totals.missing} missing`}
          tone={totals.missing > 0 || totals.overdue > 0 ? "danger" : "default"}
        />
        <KpiTile
          label="Transfers & Visitors"
          value={totals.transfersWaiting + totals.visitorsWaiting}
          sub={`${totals.transfersWaiting} transfers · ${totals.visitorsWaiting} visits waiting · ${totals.visitorsInside} inside`}
          tone={totals.transfersWaiting + totals.visitorsWaiting > 0 ? "warn" : "default"}
        />
        <KpiTile
          label="Open Requests"
          value={totals.openRequests}
          sub={
            totals.hasIncidentAccess
              ? `${totals.openIncidents} restricted incident(s) open`
              : "Incident counts restricted to authorised staff"
          }
          tone={totals.openIncidents > 0 ? "danger" : "default"}
        />
        <KpiTile
          label="M11 Billing Blocked"
          value={totals.billingBlocked}
          sub="Retry from Allocations once fee structure is active"
          tone={totals.billingBlocked > 0 ? "warn" : "ok"}
        />
      </section>

      <section className="hst-toolbar" aria-label="Dashboard filters">
        <div className="hst-toolbar-group">
          <label className="hst-label" htmlFor="hst-kind-filter">
            Hostel Type
          </label>
          <select
            id="hst-kind-filter"
            className="hst-select"
            style={{ width: "auto" }}
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
          >
            <option value="all">All types</option>
            <option value="boys">Boys</option>
            <option value="girls">Girls</option>
            <option value="mixed">Mixed</option>
          </select>

          <label className="hst-label" htmlFor="hst-status-filter">
            Status
          </label>
          <select
            id="hst-status-filter"
            className="hst-select"
            style={{ width: "auto" }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="closed">Closed</option>
          </select>
        </div>

        <div className="hst-toolbar-group">
          <Link href="/admin/hostel/structure" className="hst-btn hst-btn-ghost hst-btn-sm">
            Manage Hostels &amp; Rooms
          </Link>
          <Link href="/admin/hostel/applications" className="hst-btn hst-btn-ghost hst-btn-sm">
            Review Applications
          </Link>
          <Link href="/admin/hostel/leave" className="hst-btn hst-btn-ghost hst-btn-sm">
            Leave &amp; Pass
          </Link>
          <Link href="/admin/hostel/reports" className="hst-btn hst-btn-ghost hst-btn-sm">
            Reports &amp; Audit
          </Link>
        </div>
      </section>

      <section className="hst-card">
        <div className="hst-card-head">
          <div>
            <h2 className="hst-card-title">Authorised Hostels ({filtered.length})</h2>
            <p className="hst-card-sub">
              Scoped strictly to your campus and hostel duty assignments.
            </p>
          </div>
        </div>

        {loading ? (
          <LoadingBlock label="Loading hostel dashboard..." />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No hostels match your current filter"
            detail="Create a hostel in Structure & Staff or adjust your type/status filters."
            action={
              <Link href="/admin/hostel/structure" className="hst-btn hst-btn-primary">
                Go to Structure &amp; Staff
              </Link>
            }
          />
        ) : (
          <div className="hst-table-wrap">
            <table className="hst-table">
              <thead>
                <tr>
                  <th>Hostel</th>
                  <th>Occupancy</th>
                  <th>Admissions</th>
                  <th>Leave / Alerts</th>
                  <th>Visitors / Ops</th>
                  <th>Billing</th>
                  <th>Quick Links</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((h) => (
                  <tr key={h.id}>
                    <td>
                      <div style={{ fontWeight: 700, color: "var(--hst-navy)" }}>
                        {h.name}{" "}
                        <span className="hst-mono" style={{ color: "var(--hst-subtle)" }}>
                          {h.code}
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                        <StatusBadge value={h.kind} />
                        <StatusBadge value={h.status} />
                      </div>
                    </td>
                    <td style={{ minWidth: 220 }}>
                      <OccupancyBar occupancy={h.occupancy} />
                      <div className="hst-hint hst-num" style={{ marginTop: 2 }}>
                        {occupancyPct(h.occupancy)}% full · {h.occupancy.upcoming} upcoming
                      </div>
                    </td>
                    <td className="hst-num">
                      <div>{h.applications_waiting} apps waiting</div>
                      <div className="hst-hint">
                        {h.occupancy.waitlisted} waitlisted · {h.transfers_waiting} transfers
                      </div>
                    </td>
                    <td className="hst-num">
                      <div>
                        {h.on_leave} away · {h.leaves_waiting} pending
                      </div>
                      <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                        {h.overdue > 0 ? (
                          <StatusBadge value="overdue" label={`${h.overdue} overdue`} />
                        ) : null}
                        {h.missing > 0 ? (
                          <StatusBadge value="missing" label={`${h.missing} missing`} />
                        ) : null}
                        {h.overdue === 0 && h.missing === 0 ? (
                          <span className="hst-hint">All returns on time</span>
                        ) : null}
                      </div>
                    </td>
                    <td className="hst-num">
                      <div>
                        {h.visitors_inside} inside · {h.visitors_waiting} awaiting
                      </div>
                      <div className="hst-hint">
                        {h.open_requests} requests
                        {typeof h.open_incidents === "number"
                          ? ` · ${h.open_incidents} incidents`
                          : ""}
                      </div>
                    </td>
                    <td>
                      {h.billing_blocked > 0 ? (
                        <StatusBadge value="blocked" label={`${h.billing_blocked} blocked`} />
                      ) : (
                        <StatusBadge value="billed" label="Clear" />
                      )}
                    </td>
                    <td>
                      <div className="hst-row-actions">
                        <Link
                          href={`/admin/hostel/structure?hostel=${h.id}`}
                          className="hst-btn hst-btn-ghost hst-btn-sm"
                        >
                          Rooms
                        </Link>
                        <Link
                          href={`/admin/hostel/allocations?hostel=${h.id}`}
                          className="hst-btn hst-btn-ghost hst-btn-sm"
                        >
                          Boarders
                        </Link>
                        <Link
                          href={`/admin/hostel/attendance?hostel=${h.id}`}
                          className="hst-btn hst-btn-ghost hst-btn-sm"
                        >
                          Roll-Call
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
