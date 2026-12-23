"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Users,
} from "lucide-react";
import {
  EVENT_CATEGORIES,
  eventsApi,
  type EventAnalyticsResponse,
  type SchoolEvent,
} from "./_lib/api";
import {
  EvBadge,
  EvBanner,
  EvEmptyState,
  EvErrorNotice,
  EvKpiCard,
  categoryTone,
  formatEvDate,
  formatEvTimeRange,
  statusTone,
} from "./_components/EventsUI";

export default function EventsDashboardConsole() {
  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [analytics, setAnalytics] = useState<EventAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [campusId, setCampusId] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [runningReminders, setRunningReminders] = useState(false);
  const [reminderNotice, setReminderNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [evRes, anRes] = await Promise.all([
        eventsApi.events.list({
          campus_id: campusId.trim() || undefined,
          category: categoryFilter || undefined,
          status: statusFilter || undefined,
        }),
        eventsApi.events.analytics().catch(() => null),
      ]);
      setEvents(evRes.items ?? []);
      setAnalytics(anRes);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [campusId, categoryFilter, statusFilter]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const [evRes, anRes] = await Promise.all([
          eventsApi.events.list(),
          eventsApi.events.analytics().catch(() => null),
        ]);
        if (!active) return;
        setEvents(evRes.items ?? []);
        setAnalytics(anRes);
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

  const handleRunReminders = async () => {
    setRunningReminders(true);
    setError(null);
    setReminderNotice(null);
    try {
      const res = await eventsApi.events.runReminders();
      setReminderNotice(
        `Reminder run for ${res.on} checked ${res.events} event(s) and queued ${res.reminders_sent} reminder(s) to M18. Delivery depends on M18 template configuration (activities.event.reminder).`,
      );
    } catch (err) {
      setError(err);
    } finally {
      setRunningReminders(false);
    }
  };

  const todayYmd = new Date().toISOString().slice(0, 10);
  const upcomingEvents = events.filter(
    (e) => e.status !== "cancelled" && e.status !== "completed" && e.ends_on >= todayYmd,
  );
  const ongoingEvents = events.filter(
    (e) => e.status !== "cancelled" && e.status !== "completed" && e.starts_on <= todayYmd && e.ends_on >= todayYmd,
  );
  const completedCount = events.filter((e) => e.status === "completed").length;
  const cancelledCount = events.filter((e) => e.status === "cancelled").length;
  const pendingApproval = events.filter((e) => e.approval_status === "pending" && e.status !== "cancelled");

  return (
    <>
      <section className="ev-hero">
        <div className="ev-hero-top">
          <div>
            <span className="ev-eyebrow">
              <Sparkles size={13} aria-hidden />
              M24 · Events &amp; Activities
            </span>
            <h1 className="ev-hero-title ev-display">Campus Events &amp; Student Life</h1>
            <p className="ev-hero-subtitle">
              Plan academic, cultural, and sporting events with campus-scoped visibility, principal approval,
              registration capacity and waitlists, M23 venue booking, M21 guest lists, M22 medical cover, and house
              competitions.
            </p>
          </div>
          <div className="ev-hero-actions">
            <Link href="/admin/events/manage" className="ev-btn ev-btn-gold">
              <Plus size={16} aria-hidden />
              Create Event
            </Link>
            <Link href="/admin/events/calendar" className="ev-btn ev-btn-ghost">
              <Calendar size={15} aria-hidden />
              Open Calendar
            </Link>
            <button
              type="button"
              className="ev-btn ev-btn-ghost"
              disabled={runningReminders}
              onClick={() => void handleRunReminders()}
            >
              <Bell size={15} aria-hidden />
              {runningReminders ? "Running…" : "Run Due Reminders"}
            </button>
          </div>
        </div>
      </section>

      <div className="ev-card" style={{ padding: "0.95rem 1.25rem" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.65rem" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.55rem" }}>
            <input
              className="ev-input"
              style={{ width: "235px", maxWidth: "100%" }}
              placeholder="Filter by Campus UUID (optional)"
              aria-label="Campus UUID filter"
              value={campusId}
              onChange={(e) => setCampusId(e.target.value)}
            />
            <select
              className="ev-select"
              style={{ width: "auto" }}
              aria-label="Category filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="">All categories</option>
              {EVENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c.replace(/_/g, " ")}
                </option>
              ))}
            </select>
            <select
              className="ev-select"
              style={{ width: "auto" }}
              aria-label="Status filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="planned">Planned</option>
              <option value="registration_open">Registration open</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" onClick={() => void loadData()} disabled={loading}>
              <RefreshCw size={14} aria-hidden />
              Apply
            </button>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
            <Link href="/admin/events/registrations" className="ev-btn ev-btn-secondary ev-btn-sm">
              Registrations &amp; Check-In
            </Link>
            <Link href="/admin/events/coordination" className="ev-btn ev-btn-secondary ev-btn-sm">
              Rooms, Budget &amp; Guests
            </Link>
          </div>
        </div>
      </div>

      {reminderNotice ? (
        <EvBanner tone="info" title="Reminder ledger updated">
          {reminderNotice}
        </EvBanner>
      ) : null}

      <EvErrorNotice error={error} onRetry={() => void loadData()} />

      {loading ? (
        <div className="ev-kpi-grid">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="ev-skeleton" style={{ height: 108 }} />
          ))}
        </div>
      ) : (
        <div className="ev-kpi-grid">
          <EvKpiCard
            label="Upcoming & Ongoing"
            value={upcomingEvents.length}
            hint={`${ongoingEvents.length} active today`}
            icon={<Calendar size={16} aria-hidden />}
            tone="navy"
          />
          <EvKpiCard
            label="Pending Approval"
            value={pendingApproval.length}
            hint="New or rescheduled events"
            icon={<Clock size={16} aria-hidden />}
            tone={pendingApproval.length > 0 ? "amber" : "teal"}
          />
          <EvKpiCard
            label="Total Participants"
            value={analytics?.total_participants ?? 0}
            hint={
              analytics
                ? `${analytics.checked_in} checked in (${Math.round(analytics.attendance_rate * 100)}%)`
                : "Approved event registrations"
            }
            icon={<Users size={16} aria-hidden />}
            tone="blue"
          />
          <EvKpiCard
            label="Completed Events"
            value={completedCount}
            hint={`${cancelledCount} cancelled`}
            icon={<CheckCircle2 size={16} aria-hidden />}
            tone="teal"
          />
          <EvKpiCard
            label="Capacity Utilisation"
            value={
              analytics && analytics.capacity_utilization !== null
                ? `${Math.round(analytics.capacity_utilization * 100)}%`
                : "—"
            }
            hint="Across capped events"
            icon={<Sparkles size={16} aria-hidden />}
            tone="gold"
          />
        </div>
      )}

      <div className="ev-grid-2">
        <section className="ev-card">
          <div className="ev-card-header">
            <div>
              <h2 className="ev-card-title ev-display">Pending Principal Approvals</h2>
              <p className="ev-card-desc">Events awaiting initial sign-off or re-approval after schedule changes.</p>
            </div>
            <Link href="/admin/events/manage" className="ev-btn ev-btn-secondary ev-btn-sm">
              Review Queue
            </Link>
          </div>
          {pendingApproval.length === 0 ? (
            <EvEmptyState
              icon={<CheckCircle2 size={22} aria-hidden />}
              title="All visible events reviewed"
              description="No events are currently waiting for principal approval."
            />
          ) : (
            <div className="ev-table-wrap">
              <table className="ev-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Dates</th>
                    <th>Visibility</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingApproval.slice(0, 8).map((ev) => (
                    <tr key={ev.id}>
                      <td>
                        <div style={{ fontWeight: 700, color: "var(--ev-navy)" }}>{ev.title}</div>
                        <div style={{ fontSize: "0.75rem", color: "var(--ev-muted)" }}>
                          <EvBadge tone={categoryTone(ev.category)}>{ev.category.replace(/_/g, " ")}</EvBadge>
                          {ev.venue ? ` · ${ev.venue}` : ""}
                        </div>
                      </td>
                      <td className="ev-tabular" style={{ whiteSpace: "nowrap" }}>
                        {formatEvDate(ev.starts_on)}
                      </td>
                      <td>
                        <EvBadge tone={statusTone(ev.visibility)}>{ev.visibility ?? "school"}</EvBadge>
                      </td>
                      <td>
                        <EvBadge tone="amber">pending approval</EvBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="ev-card">
          <div className="ev-card-header">
            <div>
              <h2 className="ev-card-title ev-display">Upcoming Schedule</h2>
              <p className="ev-card-desc">Next active campus and school-wide events in your authorized scope.</p>
            </div>
            <Link href="/admin/events/calendar" className="ev-btn ev-btn-secondary ev-btn-sm">
              Full Calendar
            </Link>
          </div>
          {upcomingEvents.length === 0 ? (
            <EvEmptyState
              icon={<Calendar size={22} aria-hidden />}
              title="No upcoming events"
              description="Create a new event to publish it to the campus calendar."
            />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
              {upcomingEvents.slice(0, 6).map((ev) => (
                <div
                  key={ev.id}
                  style={{
                    padding: "0.82rem 0.95rem",
                    borderRadius: "0.85rem",
                    border: "1px solid var(--ev-border)",
                    background: "var(--ev-surface-warm)",
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.6rem",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, color: "var(--ev-navy)" }}>{ev.title}</div>
                    <div style={{ fontSize: "0.78rem", color: "var(--ev-muted)", marginTop: "0.18rem" }}>
                      {formatEvDate(ev.starts_on)}
                      {ev.ends_on !== ev.starts_on ? ` – ${formatEvDate(ev.ends_on)}` : ""} ·{" "}
                      {formatEvTimeRange(ev.starts_at, ev.ends_at)}
                      {ev.venue ? ` · ${ev.venue}` : ""}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                    <EvBadge tone={categoryTone(ev.category)}>{ev.category.replace(/_/g, " ")}</EvBadge>
                    <EvBadge tone={statusTone(ev.status)}>{ev.status.replace(/_/g, " ")}</EvBadge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {cancelledCount > 0 ? (
        <EvBanner tone="warn" title="Cancelled events notice">
          <ShieldAlert size={14} style={{ display: "inline", marginRight: 5 }} aria-hidden />
          {cancelledCount} cancelled event(s) remain in history with released resources and cancelled registrations.
        </EvBanner>
      ) : null}
    </>
  );
}
