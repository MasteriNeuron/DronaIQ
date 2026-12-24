"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  deriveItCapabilities,
  formatLabel,
  itApi,
  type ItAssignment,
  type ItCapabilities,
  type ItDashboard,
  type ItExpiringSummary,
  type ItReportData,
} from "./_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  IntegrationBoundaryNote,
  KpiCard,
  PageHero,
  StatusPill,
} from "./_components/ItAssetsUI";

export default function ItDashboardPage() {
  const [dash, setDash] = useState<ItDashboard | null>(null);
  const [caps, setCaps] = useState<ItCapabilities>(() => deriveItCapabilities([]));
  const [report, setReport] = useState<ItReportData | null>(null);
  const [expiring, setExpiring] = useState<ItExpiringSummary | null>(null);
  const [myDevices, setMyDevices] = useState<ItAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [d, mine] = await Promise.all([itApi.dashboard(), itApi.myDevices()]);
      setDash(d);
      setMyDevices(mine);
      const derived = deriveItCapabilities(d.duties);
      setCaps(derived);

      const extras: Promise<void>[] = [];
      if (derived.canViewReports) {
        extras.push(
          itApi
            .report()
            .then((r) => setReport(r))
            .catch(() => setReport(null)),
        );
      } else {
        setReport(null);
      }
      if (derived.hasAnyDuty) {
        extras.push(
          itApi
            .expiring(60)
            .then((ex) => setExpiring(ex))
            .catch(() => setExpiring(null)),
        );
      } else {
        setExpiring(null);
      }
      await Promise.all(extras);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load IT Assets dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  return (
    <div className="itm-stack">
      <PageHero
        title="IT Assets & Classroom Devices"
        subtitle="Operational registry for school devices, classroom & lab readiness, verified repairs, warranty/AMC tracking, software entitlement, and physical verification audits."
        actions={
          <div className="itm-actions">
            <Link href="/admin/it-assets/directory" className="itm-btn itm-btn-gold">
              Open Asset Directory
            </Link>
            <Link href="/admin/it-assets/repairs" className="itm-btn itm-btn-secondary">
              Report Fault / Request
            </Link>
          </div>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}

      <GlassCard
        title="Your Active M36 IT Duties"
        actions={
          <Link href="/admin/it-assets/reports" className="itm-btn itm-btn-secondary itm-btn-sm">
            Duties & Governance
          </Link>
        }
      >
        {loading ? (
          <EmptyState message="Loading your assigned IT duties..." />
        ) : caps.roles.length === 0 ? (
          <Banner
            kind="info"
            message="You have no active M36 IT duties. In DronaIQ, principal, administrator, or teacher roles do not automatically grant IT device permissions. You can still view devices assigned to you, acknowledge receipts, and report faults."
          />
        ) : (
          <div className="itm-actions">
            {(dash?.duties ?? []).map((d) => (
              <span key={d.id} className="itm-pill itm-pill-gold">
                {formatLabel(d.role)}
                {d.campus_id ? ` · Campus Scoped` : " · School-Wide"}
                {d.expires_at ? ` · Expires ${d.expires_at.slice(0, 10)}` : ""}
              </span>
            ))}
          </div>
        )}
      </GlassCard>

      <div className="itm-kpi-grid">
        <KpiCard
          label="My Assigned Devices"
          value={dash?.my_devices ?? 0}
          note="Staff self-service holdings"
          accent="gold"
        />
        <KpiCard
          label="My Open Requests"
          value={dash?.open_requests_mine ?? 0}
          note="Faults or support tickets raised by you"
        />
        {caps.hasAnyDuty ? (
          <>
            <KpiCard
              label="Devices Visible"
              value={dash?.devices_visible ?? 0}
              note="Within your campus & duty scope"
            />
            <KpiCard
              label="Open IT Tickets"
              value={dash?.open_requests ?? 0}
              note="Active repair & support queue"
              accent={(dash?.open_requests ?? 0) > 0 ? "danger" : "default"}
            />
          </>
        ) : null}
        {report ? (
          <>
            <KpiCard
              label="Available / Assigned"
              value={`${report.available} / ${report.assigned}`}
              note={`Total in scope: ${report.total}`}
              accent="success"
            />
            <KpiCard
              label="Warranties Expiring (60d)"
              value={report.warranty_expiring_60d}
              note={`${report.warranty_expired} already expired · ${report.contracts_expiring_60d} AMC/contracts`}
              accent={report.warranty_expiring_60d > 0 ? "danger" : "default"}
            />
            <KpiCard
              label="Restricted / Damaged"
              value={`${report.restricted} / ${report.damaged}`}
              note="Blocked from assignment until cleared"
              accent={report.restricted > 0 ? "danger" : "default"}
            />
            <KpiCard
              label="Classroom Readiness"
              value={`${report.classroom_readiness.ready} / ${report.classroom_readiness.rooms}`}
              note="Rooms passing all 4 tech checks"
            />
          </>
        ) : null}
      </div>

      {report?.compliance ? (
        <GlassCard title="Provider Security Compliance Summary (Cleared Roles Only)">
          <div className="itm-kpi-grid">
            <KpiCard
              label="Provider Compliant"
              value={report.compliance.provider_compliant}
              note="Reported via active M30 connection"
              accent="success"
            />
            <KpiCard
              label="Provider Non-Compliant"
              value={report.compliance.provider_non_compliant}
              note="Requires remediation"
              accent={report.compliance.provider_non_compliant > 0 ? "danger" : "default"}
            />
            <KpiCard
              label="No Provider Data"
              value={report.compliance.no_provider_data}
              note="M30 has no live MDM/endpoint integration yet"
            />
          </div>
        </GlassCard>
      ) : null}

      <div className="itm-two-col">
        <GlassCard
          title="My Assigned Devices"
          actions={
            <Link href="/admin/it-assets/assignments" className="itm-btn itm-btn-secondary itm-btn-sm">
              Manage / Acknowledge
            </Link>
          }
        >
          {myDevices.length === 0 ? (
            <EmptyState message="No devices are currently assigned to your staff profile." />
          ) : (
            <div className="itm-table-wrap">
              <table className="itm-table">
                <thead>
                  <tr>
                    <th>Device</th>
                    <th>Condition</th>
                    <th>Acknowledgement</th>
                  </tr>
                </thead>
                <tbody>
                  {myDevices.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <Link
                          href={`/admin/it-assets/directory/${m.asset_id}`}
                          style={{ fontWeight: 600, color: "var(--itm-navy)", textDecoration: "underline" }}
                        >
                          {m.asset_tag ?? m.asset_id.slice(0, 8)}
                        </Link>
                        {m.asset_name ? (
                          <div className="itm-muted" style={{ fontSize: "0.78rem" }}>
                            {m.asset_name}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <StatusPill status={m.issue_condition ?? "good"} />
                      </td>
                      <td>
                        {m.acknowledged_at ? (
                          <StatusPill status="verified" />
                        ) : (
                          <span className="itm-pill itm-pill-warn">Acknowledgement Pending</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>

        <GlassCard
          title="Expiring in Next 60 Days"
          actions={
            <Link href="/admin/it-assets/warranty" className="itm-btn itm-btn-secondary itm-btn-sm">
              Warranty & AMC
            </Link>
          }
        >
          {!caps.hasAnyDuty ? (
            <EmptyState message="Expiry horizon is visible to staff holding an M36 IT duty." />
          ) : !expiring ? (
            <EmptyState message="Loading expiring warranties, contracts, and licences..." />
          ) : expiring.warranties.length + expiring.contracts.length + expiring.licences.length === 0 ? (
            <EmptyState message="No warranties, contracts, or licences expiring within 60 days." />
          ) : (
            <div className="itm-stack" style={{ gap: "0.65rem" }}>
              <div className="itm-kv-grid">
                <div className="itm-kv-item">
                  <div className="itm-kv-label">Device Warranties</div>
                  <div className="itm-kv-val itm-tabular">{expiring.warranties.length}</div>
                </div>
                <div className="itm-kv-item">
                  <div className="itm-kv-label">AMC / Support Contracts</div>
                  <div className="itm-kv-val itm-tabular">{expiring.contracts.length}</div>
                </div>
                <div className="itm-kv-item">
                  <div className="itm-kv-label">Software Licences</div>
                  <div className="itm-kv-val itm-tabular">{expiring.licences.length}</div>
                </div>
              </div>
              {expiring.warranties.slice(0, 4).map((w) => (
                <div key={w.asset_id} style={{ fontSize: "0.83rem", display: "flex", justifyContent: "space-between" }}>
                  <Link href={`/admin/it-assets/directory/${w.asset_id}`} style={{ fontWeight: 600, color: "var(--itm-navy)" }}>
                    Warranty · {w.asset_tag}
                  </Link>
                  <span className="itm-tabular itm-muted">Expires {w.expires_on}</span>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>

      <IntegrationBoundaryNote message="Platform Integration Boundaries: M30 has no MDM/endpoint provider integration (manual security posture is always labelled unverified); M17 has no stock-to-asset or spare-part issue contract; M29 has no IT-asset approval adapter; M26 & M38 are not integrated; there is deliberately no public QR route." />
    </div>
  );
}
