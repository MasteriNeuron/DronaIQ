"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Calendar, ChevronLeft, ChevronRight, MapPin, RefreshCw } from "lucide-react";
import {
  EVENT_CATEGORIES,
  buildMonthGrid,
  eventSpansDate,
  eventsApi,
  type SchoolEvent,
} from "../_lib/api";
import {
  EvBadge,
  EvEmptyState,
  EvErrorNotice,
  categoryTone,
  formatEvDate,
  formatEvTimeRange,
  statusTone,
} from "../_components/EventsUI";

type CalendarMode = "month" | "week" | "agenda";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export default function CalendarConsole() {
  const now = new Date();
  const [year, setYear] = useState(now.getUTCFullYear());
  const [month, setMonth] = useState(now.getUTCMonth());
  const [mode, setMode] = useState<CalendarMode>("month");
  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<SchoolEvent | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  // Filters
  const [calendarType, setCalendarType] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [campusId, setCampusId] = useState("");
  const [venueQuery, setVenueQuery] = useState("");

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await eventsApi.events.list({
        calendar_type: calendarType || undefined,
        category: category || undefined,
        status: status || undefined,
        campus_id: campusId.trim() || undefined,
      });
      setEvents(res.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [calendarType, category, status, campusId]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const res = await eventsApi.events.list();
        if (active) setEvents(res.items ?? []);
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

  const filteredEvents = useMemo(() => {
    const vq = venueQuery.trim().toLowerCase();
    return events
      .filter((e) => (!vq ? true : (e.venue ?? "").toLowerCase().includes(vq)))
      .sort((a, b) => a.starts_on.localeCompare(b.starts_on));
  }, [events, venueQuery]);

  const monthCells = useMemo(() => buildMonthGrid(year, month), [year, month]);
  const todayYmd = new Date().toISOString().slice(0, 10);

  const currentWeekCells = useMemo(() => {
    const todayIdx = monthCells.findIndex((c) => c.dateYmd === todayYmd);
    const start = todayIdx >= 0 ? Math.floor(todayIdx / 7) * 7 : 0;
    return monthCells.slice(start, start + 7);
  }, [monthCells, todayYmd]);

  const monthLabel = new Date(Date.UTC(year, month, 1)).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(year, month + delta, 1));
    setYear(d.getUTCFullYear());
    setMonth(d.getUTCMonth());
  };

  const chipStyleFor = (cat: string) => {
    const tone = categoryTone(cat);
    const bgMap: Record<string, string> = {
      blue: "var(--ev-blue-bg)",
      teal: "var(--ev-teal-bg)",
      plum: "var(--ev-plum-bg)",
      gold: "var(--ev-gold-soft)",
      amber: "var(--ev-amber-bg)",
      navy: "rgba(16,36,61,0.1)",
    };
    const colorMap: Record<string, string> = {
      blue: "var(--ev-blue)",
      teal: "var(--ev-teal)",
      plum: "var(--ev-plum)",
      gold: "#8b6514",
      amber: "var(--ev-amber)",
      navy: "var(--ev-navy)",
    };
    return {
      background: bgMap[tone] ?? "rgba(16,36,61,0.08)",
      color: colorMap[tone] ?? "var(--ev-navy)",
    };
  };

  return (
    <>
      <section className="ev-hero">
        <div className="ev-hero-top">
          <div>
            <span className="ev-eyebrow">
              <Calendar size={13} aria-hidden />
              Academic &amp; Cultural Calendar
            </span>
            <h1 className="ev-hero-title ev-display">Events Calendar</h1>
            <p className="ev-hero-subtitle">
              Switch seamlessly between Month, Week, and mobile-friendly Agenda views with campus, venue, category, and
              approval status filters. All schedules display in India Standard Time (IST).
            </p>
          </div>
          <div className="ev-hero-actions">
            <Link href="/admin/events/manage" className="ev-btn ev-btn-gold">
              Manage Events
            </Link>
          </div>
        </div>
      </section>

      <div className="ev-card" style={{ padding: "0.95rem 1.25rem" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
            <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
              <ChevronLeft size={15} aria-hidden />
            </button>
            <strong className="ev-display" style={{ minWidth: "155px", textAlign: "center", color: "var(--ev-navy)" }}>
              {monthLabel}
            </strong>
            <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" aria-label="Next month" onClick={() => shiftMonth(1)}>
              <ChevronRight size={15} aria-hidden />
            </button>
          </div>

          <div style={{ display: "flex", gap: "0.35rem" }} role="tablist" aria-label="Calendar layout">
            {(["month", "week", "agenda"] as const).map((m) => (
              <button
                key={m}
                type="button"
                className="ev-tab"
                data-active={mode === m}
                onClick={() => setMode(m)}
              >
                {m[0]?.toUpperCase()}
                {m.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
          <select className="ev-select" style={{ width: "auto" }} aria-label="Calendar type" value={calendarType} onChange={(e) => setCalendarType(e.target.value)}>
            <option value="">All calendars</option>
            <option value="academic">Academic</option>
            <option value="cultural">Cultural</option>
          </select>
          <select className="ev-select" style={{ width: "auto" }} aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {EVENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c.replace(/_/g, " ")}
              </option>
            ))}
          </select>
          <select className="ev-select" style={{ width: "auto" }} aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="planned">Planned</option>
            <option value="registration_open">Registration open</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <input
            className="ev-input"
            style={{ width: "175px" }}
            placeholder="Filter by venue…"
            value={venueQuery}
            onChange={(e) => setVenueQuery(e.target.value)}
          />
          <input
            className="ev-input"
            style={{ width: "210px" }}
            placeholder="Campus UUID (optional)"
            value={campusId}
            onChange={(e) => setCampusId(e.target.value)}
          />
          <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" onClick={() => void loadEvents()}>
            <RefreshCw size={14} aria-hidden />
            Refresh
          </button>
        </div>
      </div>

      <EvErrorNotice error={error} onRetry={() => void loadEvents()} />

      {loading ? (
        <div className="ev-skeleton" style={{ height: 320 }} />
      ) : mode === "agenda" ? (
        <section className="ev-card">
          <div className="ev-card-header">
            <div>
              <h2 className="ev-card-title ev-display">Agenda View ({filteredEvents.length})</h2>
              <p className="ev-card-desc">Chronological list of all matching events.</p>
            </div>
          </div>
          {filteredEvents.length === 0 ? (
            <EvEmptyState icon={<Calendar size={22} aria-hidden />} title="No events match these filters" description="Try broadening your category, status, or venue filter." />
          ) : (
            <div className="ev-table-wrap">
              <table className="ev-table">
                <thead>
                  <tr>
                    <th>Date &amp; Time (IST)</th>
                    <th>Event</th>
                    <th>Venue</th>
                    <th>Visibility</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEvents.map((ev) => (
                    <tr key={ev.id} style={{ cursor: "pointer" }} onClick={() => setSelectedEvent(ev)}>
                      <td className="ev-tabular" style={{ whiteSpace: "nowrap" }}>
                        <div style={{ fontWeight: 700, color: "var(--ev-navy)" }}>{formatEvDate(ev.starts_on)}</div>
                        <div style={{ fontSize: "0.75rem", color: "var(--ev-muted)" }}>{formatEvTimeRange(ev.starts_at, ev.ends_at)}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{ev.title}</div>
                        <div style={{ marginTop: "0.2rem", display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                          <EvBadge tone={categoryTone(ev.category)}>{ev.category.replace(/_/g, " ")}</EvBadge>
                          <EvBadge tone="neutral">{ev.calendar_type}</EvBadge>
                        </div>
                      </td>
                      <td>{ev.venue || "TBD"}</td>
                      <td>
                        <EvBadge tone={statusTone(ev.visibility)}>{ev.visibility ?? "school"}</EvBadge>
                      </td>
                      <td>
                        <EvBadge tone={statusTone(ev.status)}>{ev.status.replace(/_/g, " ")}</EvBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="ev-card" style={{ padding: "1rem" }}>
          <div className="ev-cal-grid">
            {WEEKDAYS.map((wd) => (
              <div key={wd} className="ev-cal-head">
                {wd}
              </div>
            ))}
            {(mode === "month" ? monthCells : currentWeekCells).map((cell) => {
              const dayEvents = filteredEvents.filter((ev) => eventSpansDate(ev, cell.dateYmd));
              return (
                <div
                  key={cell.dateYmd}
                  className="ev-cal-cell"
                  data-outside={!cell.inMonth ? "true" : "false"}
                  data-today={cell.dateYmd === todayYmd ? "true" : "false"}
                >
                  <div className="ev-cal-day ev-tabular">{cell.day}</div>
                  {dayEvents.slice(0, 3).map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      className="ev-cal-chip"
                      style={chipStyleFor(ev.category)}
                      onClick={() => setSelectedEvent(ev)}
                      title={`${ev.title} (${formatEvTimeRange(ev.starts_at, ev.ends_at)})`}
                    >
                      {ev.title}
                    </button>
                  ))}
                  {dayEvents.length > 3 ? (
                    <span style={{ fontSize: "0.7rem", color: "var(--ev-muted)", fontWeight: 600 }}>
                      +{dayEvents.length - 3} more
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {selectedEvent ? (
        <section className="ev-card">
          <div className="ev-card-header">
            <div>
              <h2 className="ev-card-title ev-display">{selectedEvent.title}</h2>
              <p className="ev-card-desc">
                {formatEvDate(selectedEvent.starts_on)}
                {selectedEvent.ends_on !== selectedEvent.starts_on ? ` – ${formatEvDate(selectedEvent.ends_on)}` : ""} ·{" "}
                {formatEvTimeRange(selectedEvent.starts_at, selectedEvent.ends_at)}
              </p>
            </div>
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
              <EvBadge tone={categoryTone(selectedEvent.category)}>{selectedEvent.category.replace(/_/g, " ")}</EvBadge>
              <EvBadge tone={statusTone(selectedEvent.approval_status)}>approval: {selectedEvent.approval_status}</EvBadge>
              <EvBadge tone={statusTone(selectedEvent.status)}>{selectedEvent.status.replace(/_/g, " ")}</EvBadge>
            </div>
          </div>
          {selectedEvent.description ? <p style={{ margin: 0, fontSize: "0.87rem", lineHeight: 1.55 }}>{selectedEvent.description}</p> : null}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "1rem", fontSize: "0.83rem", color: "var(--ev-muted)" }}>
            <span>
              <MapPin size={14} style={{ display: "inline", marginRight: 4 }} aria-hidden />
              Venue: <strong style={{ color: "var(--ev-ink)" }}>{selectedEvent.venue || "Not specified"}</strong>
            </span>
            <span>
              Visibility: <strong style={{ color: "var(--ev-ink)" }}>{selectedEvent.visibility ?? "school"}</strong>
            </span>
            <span>
              Capacity: <strong style={{ color: "var(--ev-ink)" }}>{selectedEvent.max_participants ?? "Unlimited"}</strong>
            </span>
          </div>
        </section>
      ) : null}
    </>
  );
}
