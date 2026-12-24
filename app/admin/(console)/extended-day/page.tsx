"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { extApi, type ExtAuditRow, type ExtDashboard, type ExtProgramme } from "./_lib/api";
import { Banner, EmptyState, GlassCard, KpiCard, PageHero, StatusPill } from "./_components/ExtDayUI";

export default function ExtendedDayDashboardPage() {
  const [dash, setDash] = useState<ExtDashboard | null>(null);
  const [programmes, setProgrammes] = useState<ExtProgramme[]>([]);
  const [audit, setAudit] = useState<ExtAuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [announceProgId, setAnnounceProgId] = useState("");
  const [announceKind, setAnnounceKind] = useState<"announcement" | "cancellation" | "reschedule" | "pickup_reminder">("announcement");
  const [announceTitle, setAnnounceTitle] = useState("");
  const [announceBody, setAnnounceBody] = useState("");
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [d, p, a] = await Promise.all([
        extApi.dashboard(),
        extApi.listProgrammes(),
        extApi.listAudit(12),
      ]);
      setDash(d);
      setProgrammes(p);
      setAudit(a);
      if (p.length > 0 && !announceProgId) {
        setAnnounceProgId(p[0]!.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load Extended Day dashboard");
    } finally {
      setLoading(false);
    }
  }, [announceProgId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handleNotify(e: React.FormEvent) {
    e.preventDefault();
    if (!announceProgId || !announceTitle.trim() || !announceBody.trim()) return;
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await extApi.notifyProgramme({
        programme_id: announceProgId,
        kind: announceKind,
        title: announceTitle.trim(),
        body: announceBody.trim(),
      });
      setNotice(
        `Notification queued via M18 (${res.delivery_status}) for ${res.queued_recipients} guardian recipient(s). Delivery confirmation is handled asynchronously by M18.`
      );
      setAnnounceTitle("");
      setAnnounceBody("");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to queue programme notification");
    } finally {
      setSending(false);
    }
  }

  return (
    <div>
      <PageHero
        title="Extended Day & Clubs Command"
        subtitle="Operational overview of before-school, after-school, club-extended, and holiday programmes with live child check-in/out safety and M24/M11/M18 integration."
        actions={
          <>
            <Link href="/admin/extended-day/check-in-out" className="ext-btn ext-btn-gold">
              Open Check-In / Pickup Console
            </Link>
            <Link href="/admin/extended-day/programmes" className="ext-btn ext-btn-secondary">
              Manage Programmes
            </Link>
          </>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}
      {dash && dash.restricted_pickup_alerts > 0 ? (
        <Banner
          kind="safety"
          message={`Active Safety Notice: ${dash.restricted_pickup_alerts} student(s) currently have active restricted pickup alerts on file. Verify authorised pickup records before every release.`}
        />
      ) : null}

      <div className="ext-kpi-grid">
        <KpiCard label="Checked-In Now" value={loading ? "…" : dash?.checked_in_now ?? 0} note="Currently in extended-day care" accent="gold" />
        <KpiCard label="Today's Sessions" value={loading ? "…" : dash?.today_sessions ?? 0} note="Active scheduled instances" />
        <KpiCard label="Published Programmes" value={loading ? "…" : dash?.published_programmes ?? 0} note="Open in catalogue" />
        <KpiCard label="Active Enrolments" value={loading ? "…" : dash?.active_enrolments ?? 0} note="Confirmed seats" />
        <KpiCard label="Waitlisted" value={loading ? "…" : dash?.waitlisted_count ?? 0} note="Ordered waitlist queue" />
        <KpiCard label="Pending Approvals" value={loading ? "…" : dash?.pending_approvals ?? 0} note="Guardian requests awaiting decision" />
        <KpiCard
          label="Restricted Pickup Alerts"
          value={loading ? "…" : dash?.restricted_pickup_alerts ?? 0}
          note="Enforced at checkout"
          accent={dash && dash.restricted_pickup_alerts > 0 ? "danger" : "default"}
        />
        <KpiCard label="M24 Club Links" value={loading ? "…" : dash?.club_links_active ?? 0} note="Operational extensions" />
      </div>

      <div className="ext-grid-2">
        <GlassCard title="Queue Programme Notice (M18)">
          <p style={{ fontSize: 12.5, color: "var(--ext-muted)", marginTop: 0 }}>
            Dispatches notifications to active enrolled students&apos; guardians via M18. Status is accurately recorded as <strong>queued</strong> until M18 completes delivery.
          </p>
          <form onSubmit={handleNotify} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="ext-form-grid">
              <div className="ext-field">
                <label htmlFor="dash-prog">Programme</label>
                <select
                  id="dash-prog"
                  className="ext-select"
                  value={announceProgId}
                  onChange={(e) => setAnnounceProgId(e.target.value)}
                  required
                >
                  <option value="">Select programme…</option>
                  {programmes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ext-field">
                <label htmlFor="dash-kind">Notice Kind</label>
                <select
                  id="dash-kind"
                  className="ext-select"
                  value={announceKind}
                  onChange={(e) => setAnnounceKind(e.target.value as typeof announceKind)}
                >
                  <option value="announcement">Announcement</option>
                  <option value="pickup_reminder">Pickup Reminder</option>
                  <option value="reschedule">Reschedule</option>
                  <option value="cancellation">Cancellation</option>
                </select>
              </div>
            </div>
            <div className="ext-field">
              <label htmlFor="dash-title">Title</label>
              <input
                id="dash-title"
                className="ext-input"
                value={announceTitle}
                onChange={(e) => setAnnounceTitle(e.target.value)}
                placeholder="e.g. Friday Pickup Gate Update"
                required
              />
            </div>
            <div className="ext-field">
              <label htmlFor="dash-body">Message</label>
              <textarea
                id="dash-body"
                className="ext-textarea"
                rows={3}
                value={announceBody}
                onChange={(e) => setAnnounceBody(e.target.value)}
                placeholder="Clear operational details for guardians…"
                required
              />
            </div>
            <div className="ext-actions">
              <button type="submit" className="ext-btn ext-btn-primary" disabled={sending || !announceProgId}>
                {sending ? "Queueing…" : "Queue M18 Notification"}
              </button>
            </div>
          </form>
        </GlassCard>

        <GlassCard
          title="Recent Immutable Audit Trail"
          actions={
            <Link href="/admin/extended-day/reports" className="ext-btn ext-btn-secondary ext-btn-sm">
              Full Audit &amp; Reports
            </Link>
          }
        >
          {audit.length === 0 ? (
            <EmptyState message={loading ? "Loading audit events…" : "No extended-day audit events recorded yet."} />
          ) : (
            <div className="ext-table-wrap">
              <table className="ext-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Action</th>
                    <th>Entity</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.map((row) => (
                    <tr key={row.id}>
                      <td className="ext-tabular">{new Date(row.occurred_at).toLocaleString()}</td>
                      <td>
                        <StatusPill status={row.action.replace(/\./g, "_")} />
                      </td>
                      <td>{row.ref_type ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
