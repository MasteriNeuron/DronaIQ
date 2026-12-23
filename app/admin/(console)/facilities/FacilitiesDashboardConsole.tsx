"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  IndianRupee,
  Play,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import {
  facilitiesApi,
  type FacilitiesDashboardResponse,
  type WorkOrder,
} from "./_lib/api";
import {
  FacBadge,
  FacBanner,
  FacEmptyState,
  FacErrorNotice,
  FacKpiCard,
  formatFacDate,
  statusTone,
} from "./_components/FacilitiesUI";

const WO_STATUS_ORDER = [
  "pending_approval",
  "approved",
  "assigned",
  "in_progress",
  "on_hold",
  "completed",
  "closed",
] as const;

export default function FacilitiesDashboardConsole() {
  const [campusFilter, setCampusFilter] = useState("");
  const [dashboard, setDashboard] = useState<FacilitiesDashboardResponse | null>(null);
  const [urgentOrders, setUrgentOrders] = useState<WorkOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [runningMaint, setRunningMaint] = useState(false);
  const [maintBanner, setMaintBanner] = useState<string | null>(null);

  const loadData = useCallback(async (campusId: string) => {
    setLoading(true);
    setError(null);
    try {
      const q = campusId.trim() ? { campus_id: campusId.trim() } : undefined;
      const [dashRes, woRes] = await Promise.all([
        facilitiesApi.dashboard(q),
        facilitiesApi.workOrders.list({
          open_only: "true",
          campus_id: campusId.trim() || undefined,
          limit: 8,
        }),
      ]);
      setDashboard(dashRes);
      setUrgentOrders(woRes.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const [dashRes, woRes] = await Promise.all([
          facilitiesApi.dashboard(),
          facilitiesApi.workOrders.list({ open_only: "true", limit: 8 }),
        ]);
        if (!active) return;
        setDashboard(dashRes);
        setUrgentOrders(woRes.items ?? []);
      } catch (err) {
        if (active) setError(err);
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, []);

  const handleRunMaintenance = async () => {
    setRunningMaint(true);
    setMaintBanner(null);
    setError(null);
    try {
      const res = await facilitiesApi.maintenance();
      const summary = Object.entries(res)
        .filter(([, v]) => typeof v === "number" || typeof v === "string")
        .map(([k, v]) => `${k.replace(/_/g, " ")}: ${String(v)}`)
        .join(" · ");
      setMaintBanner(summary ? `Daily maintenance sweep completed (${summary}).` : "Daily maintenance sweep completed.");
      await loadData(campusFilter);
    } catch (err) {
      setError(err);
    } finally {
      setRunningMaint(false);
    }
  };

  const isManagerScope = dashboard?.scope === "facilities";
  const woMap = dashboard?.work_orders_by_status ?? {};
  const totalWoCount = Object.values(woMap).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);

  return (
    <>
      <section className="fac-hero">
        <div className="fac-hero-top">
          <div>
            <span className="fac-eyebrow">
              <Building2 size={13} aria-hidden />
              M23 · Facilities &amp; Maintenance
            </span>
            <h1 className="fac-hero-title fac-display">Campus Facilities Command</h1>
            <p className="fac-hero-subtitle">
              Unified operational overview for buildings, M17 maintained assets, work orders, preventive schedules,
              emergencies, compliance renewals, and M12 cost governance.
            </p>
          </div>
          <div className="fac-hero-actions">
            <Link href="/admin/facilities/emergencies" className="fac-btn fac-btn-danger">
              <ShieldAlert size={16} aria-hidden />
              Declare Emergency
            </Link>
            <Link href="/admin/facilities/requests" className="fac-btn fac-btn-gold">
              <ClipboardList size={16} aria-hidden />
              New Request
            </Link>
            {isManagerScope ? (
              <button
                type="button"
                className="fac-btn fac-btn-ghost"
                onClick={() => void handleRunMaintenance()}
                disabled={runningMaint}
              >
                <Play size={15} aria-hidden />
                {runningMaint ? "Running sweep…" : "Run Daily Sweep"}
              </button>
            ) : null}
          </div>
        </div>
      </section>

      <div className="fac-card" style={{ padding: "0.95rem 1.25rem" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.65rem" }}>
            <FacBadge tone={isManagerScope ? "navy" : "blue"}>
              {dashboard ? (isManagerScope ? "Manager / Principal Scope" : "Personal / Technician Scope") : "Loading scope…"}
            </FacBadge>
            <input
              type="text"
              className="fac-input"
              style={{ width: "260px", maxWidth: "100%" }}
              placeholder="Filter by Campus UUID (optional)"
              aria-label="Campus UUID filter"
              value={campusFilter}
              onChange={(e) => setCampusFilter(e.target.value)}
            />
            <button
              type="button"
              className="fac-btn fac-btn-secondary fac-btn-sm"
              onClick={() => void loadData(campusFilter)}
              disabled={loading}
            >
              <RefreshCw size={14} aria-hidden />
              Refresh
            </button>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            <Link href="/admin/facilities/work-orders" className="fac-btn fac-btn-secondary fac-btn-sm">
              Work Orders
            </Link>
            <Link href="/admin/facilities/preventive" className="fac-btn fac-btn-secondary fac-btn-sm">
              Preventive &amp; Compliance
            </Link>
            <Link href="/admin/facilities/costs" className="fac-btn fac-btn-secondary fac-btn-sm">
              Parts &amp; Costs
            </Link>
          </div>
        </div>
      </div>

      {maintBanner ? (
        <FacBanner tone="success" title="Daily maintenance sweep">
          {maintBanner}
        </FacBanner>
      ) : null}

      <FacErrorNotice error={error} onRetry={() => void loadData(campusFilter)} />

      {loading ? (
        <div className="fac-kpi-grid">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="fac-skeleton" style={{ height: 108 }} />
          ))}
        </div>
      ) : dashboard && isManagerScope ? (
        <>
          <div className="fac-kpi-grid">
            <FacKpiCard
              label="Open Emergencies"
              value={dashboard.open_emergencies ?? 0}
              hint={`${dashboard.emergencies_to_review ?? 0} awaiting principal review`}
              icon={<ShieldAlert size={16} aria-hidden />}
              tone={(dashboard.open_emergencies ?? 0) > 0 ? "coral" : "teal"}
            />
            <FacKpiCard
              label="Overdue Work Orders"
              value={dashboard.overdue_work_orders ?? 0}
              hint={`${totalWoCount} total tracked WOs`}
              icon={<Wrench size={16} aria-hidden />}
              tone={(dashboard.overdue_work_orders ?? 0) > 0 ? "amber" : "navy"}
            />
            <FacKpiCard
              label="Requests Waiting"
              value={dashboard.requests_waiting ?? 0}
              hint="Awaiting triage or approval"
              icon={<ClipboardList size={16} aria-hidden />}
              tone="blue"
            />
            <FacKpiCard
              label="Unsafe / Down"
              value={`${dashboard.unsafe_locations ?? 0} / ${dashboard.locations_down ?? 0}`}
              hint="Unsafe rooms / active downtime"
              icon={<AlertTriangle size={16} aria-hidden />}
              tone={(dashboard.unsafe_locations ?? 0) > 0 || (dashboard.locations_down ?? 0) > 0 ? "coral" : "teal"}
            />
            <FacKpiCard
              label="Compliance & AMC (60d)"
              value={(dashboard.compliance_expiring_60d ?? 0) + (dashboard.contracts_expiring_60d ?? 0)}
              hint={`${dashboard.compliance_expiring_60d ?? 0} compliance · ${dashboard.contracts_expiring_60d ?? 0} contracts`}
              icon={<CalendarClock size={16} aria-hidden />}
              tone="amber"
            />
            <FacKpiCard
              label="Parts & Costs Queue"
              value={(dashboard.parts_waiting ?? 0) + (dashboard.costs_to_approve ?? 0)}
              hint={`${dashboard.parts_waiting ?? 0} parts · ${dashboard.costs_to_approve ?? 0} costs`}
              icon={<IndianRupee size={16} aria-hidden />}
              tone="navy"
            />
          </div>

          <div className="fac-grid-2">
            <section className="fac-card">
              <div className="fac-card-header">
                <div>
                  <h2 className="fac-card-title fac-display">Work Orders by Status</h2>
                  <p className="fac-card-desc">Live distribution across approval, execution, and closure stages.</p>
                </div>
                <Link href="/admin/facilities/work-orders" className="fac-btn fac-btn-secondary fac-btn-sm">
                  Open Board
                </Link>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                {WO_STATUS_ORDER.map((status) => {
                  const count = woMap[status] ?? 0;
                  const pct = totalWoCount > 0 ? Math.round((count / totalWoCount) * 100) : 0;
                  return (
                    <div key={status} style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.84rem" }}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
                          <FacBadge tone={statusTone(status)}>{status.replace(/_/g, " ")}</FacBadge>
                        </span>
                        <span className="fac-tabular" style={{ fontWeight: 700, color: "var(--fac-navy)" }}>
                          {count} <span style={{ color: "var(--fac-muted)", fontWeight: 500 }}>({pct}%)</span>
                        </span>
                      </div>
                      <div className="fac-bar-track">
                        <div className="fac-bar-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="fac-card">
              <div className="fac-card-header">
                <div>
                  <h2 className="fac-card-title fac-display">Operational Alerts &amp; Due Windows</h2>
                  <p className="fac-card-desc">Preventive schedules, safety inspections, and upcoming renewals.</p>
                </div>
                <Link href="/admin/facilities/preventive" className="fac-btn fac-btn-secondary fac-btn-sm">
                  Review Preventive
                </Link>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
                <div className="fac-banner fac-banner-info">
                  <CalendarClock size={17} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden />
                  <div>
                    <strong>{dashboard.inspections_due_week ?? 0}</strong> safety/facility inspections due this week ·{" "}
                    <strong>{dashboard.preventive_due_30d ?? 0}</strong> preventive schedules due in the next 30 days.
                  </div>
                </div>
                {(dashboard.emergencies_to_review ?? 0) > 0 ? (
                  <div className="fac-banner fac-banner-danger">
                    <ShieldAlert size={17} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden />
                    <div>
                      <strong>{dashboard.emergencies_to_review}</strong> emergency work order(s) require principal review
                      before closure.
                    </div>
                  </div>
                ) : (
                  <div className="fac-banner fac-banner-success">
                    <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden />
                    <div>No emergency work orders pending principal sign-off.</div>
                  </div>
                )}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "0.65rem" }}>
                  <Link href="/admin/facilities/directory" className="fac-btn fac-btn-secondary">
                    Check Unsafe Rooms ({dashboard.unsafe_locations ?? 0})
                  </Link>
                  <Link href="/admin/facilities/costs" className="fac-btn fac-btn-secondary">
                    Approve Costs ({dashboard.costs_to_approve ?? 0})
                  </Link>
                </div>
              </div>
            </section>
          </div>
        </>
      ) : dashboard ? (
        <div className="fac-kpi-grid">
          <FacKpiCard
            label="My Open Work Orders"
            value={dashboard.my_open_work_orders ?? 0}
            hint="Assigned directly or via your team"
            icon={<Wrench size={16} aria-hidden />}
            tone="navy"
          />
          <FacKpiCard
            label="My Open Requests"
            value={dashboard.my_open_requests ?? 0}
            hint="Submitted maintenance requests"
            icon={<ClipboardList size={16} aria-hidden />}
            tone="blue"
          />
          <FacKpiCard
            label="My Inspections Due"
            value={dashboard.my_inspections_due ?? 0}
            hint="Assigned inspection checklists"
            icon={<CalendarClock size={16} aria-hidden />}
            tone="amber"
          />
        </div>
      ) : null}

      <section className="fac-card">
        <div className="fac-card-header">
          <div>
            <h2 className="fac-card-title fac-display">Active Open Work Orders</h2>
            <p className="fac-card-desc">Recent open work orders visible within your role and campus scope.</p>
          </div>
          <Link href="/admin/facilities/work-orders" className="fac-btn fac-btn-primary fac-btn-sm">
            Manage All Work Orders
          </Link>
        </div>
        {urgentOrders.length === 0 ? (
          <FacEmptyState
            icon={<Wrench size={24} aria-hidden />}
            title="No open work orders right now"
            description="All visible work orders are closed or none have been raised yet for this campus scope."
          />
        ) : (
          <div className="fac-table-wrap">
            <table className="fac-table">
              <thead>
                <tr>
                  <th>WO #</th>
                  <th>Title &amp; Flags</th>
                  <th>Category</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Due By</th>
                </tr>
              </thead>
              <tbody>
                {urgentOrders.map((wo) => (
                  <tr key={wo.id}>
                    <td className="fac-tabular" style={{ fontWeight: 700, color: "var(--fac-navy)", whiteSpace: "nowrap" }}>
                      {wo.wo_no}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{wo.title}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginTop: "0.25rem" }}>
                        {wo.emergency ? <FacBadge tone="coral">Emergency</FacBadge> : null}
                        {wo.safety_critical ? <FacBadge tone="amber">Safety-critical</FacBadge> : null}
                        {wo.kind === "preventive" ? <FacBadge tone="blue">Preventive</FacBadge> : null}
                      </div>
                    </td>
                    <td>{wo.category.replace(/_/g, " ")}</td>
                    <td>
                      <FacBadge tone={statusTone(wo.priority)}>{wo.priority}</FacBadge>
                    </td>
                    <td>
                      <FacBadge tone={statusTone(wo.status)}>{wo.status.replace(/_/g, " ")}</FacBadge>
                    </td>
                    <td className="fac-tabular" style={{ whiteSpace: "nowrap" }}>
                      {formatFacDate(wo.due_by)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
