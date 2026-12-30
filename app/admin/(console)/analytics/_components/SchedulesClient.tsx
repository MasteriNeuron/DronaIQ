"use client";

import { useCallback, useEffect, useState } from "react";
import {
  analyticsApi,
  AnalyticsApiError,
  extractArray,
  type SavedReportRow,
  type ScheduleRow,
} from "../_lib/api";

export function SchedulesClient() {
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [savedReports, setSavedReports] = useState<SavedReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [savedId, setSavedId] = useState("");
  const [cadence, setCadence] = useState<"daily" | "weekly" | "monthly">("weekly");
  const [weekday, setWeekday] = useState("1");
  const [monthDay, setMonthDay] = useState("1");
  const [hourIst, setHourIst] = useState("7");
  const [format, setFormat] = useState<"csv" | "xlsx">("csv");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [schedRes, savedRes] = await Promise.all([
        analyticsApi.listSchedules(),
        analyticsApi.listSaved(),
      ]);
      setSchedules(extractArray<ScheduleRow>(schedRes, ["schedules", "items"]));
      const sv = extractArray<SavedReportRow>(savedRes, ["saved", "reports", "items"]);
      setSavedReports(sv);
      if (sv.length > 0) {
        setSavedId((prev) => prev || sv[0]!.id);
      }
    } catch (e) {
      setError(e instanceof AnalyticsApiError ? e.message : "Failed to load schedules.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!savedId) return;
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      await analyticsApi.createSchedule({
        saved_id: savedId,
        cadence,
        weekday: cadence === "weekly" ? Number(weekday) : null,
        month_day: cadence === "monthly" ? Number(monthDay) : null,
        hour_ist: Number(hourIst),
        format,
      });
      setNotice("Scheduled report delivery created.");
      await load();
    } catch (err) {
      setError(err instanceof AnalyticsApiError ? err.message : "Failed to create schedule.");
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleActive(row: ScheduleRow) {
    setBusyId(row.id);
    setError(null);
    setNotice(null);
    try {
      await analyticsApi.setScheduleActive(row.id, !row.active);
      setNotice(row.active ? "Schedule paused." : "Schedule resumed.");
      await load();
    } catch (err) {
      setError(err instanceof AnalyticsApiError ? err.message : "Failed to update schedule.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSubscription(row: ScheduleRow, subscribe: boolean) {
    setBusyId(row.id);
    setError(null);
    setNotice(null);
    try {
      if (subscribe) {
        await analyticsApi.subscribeSchedule(row.id);
        setNotice("Subscribed to scheduled delivery.");
      } else {
        await analyticsApi.unsubscribeSchedule(row.id);
        setNotice("Unsubscribed from scheduled delivery.");
      }
      await load();
    } catch (err) {
      setError(err instanceof AnalyticsApiError ? err.message : "Subscription update failed.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="an-stack">
      <section className="an-card" aria-labelledby="an-sched-create">
        <div className="an-card-head">
          <div>
            <h2 id="an-sched-create" className="an-card-title">
              Create Delivery Schedule
            </h2>
            <p className="an-card-sub">
              Schedule recurring CSV or XLSX snapshots for any saved report (times in IST).
            </p>
          </div>
        </div>

        {error && <div className="an-banner an-banner-error">{error}</div>}
        {notice && <div className="an-banner an-banner-ok">{notice}</div>}

        <form className="an-form-row" onSubmit={handleCreate}>
          <div className="an-field">
            <label htmlFor="an-sched-saved" className="an-label">
              Saved Report
            </label>
            <select
              id="an-sched-saved"
              className="an-select"
              value={savedId}
              onChange={(e) => setSavedId(e.target.value)}
              disabled={savedReports.length === 0}
            >
              {savedReports.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.report_key})
                </option>
              ))}
            </select>
          </div>

          <div className="an-field">
            <label htmlFor="an-sched-cadence" className="an-label">
              Cadence
            </label>
            <select
              id="an-sched-cadence"
              className="an-select"
              value={cadence}
              onChange={(e) => setCadence(e.target.value as "daily" | "weekly" | "monthly")}
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>

          {cadence === "weekly" && (
            <div className="an-field">
              <label htmlFor="an-sched-weekday" className="an-label">
                Weekday (1=Mon..7=Sun)
              </label>
              <input
                id="an-sched-weekday"
                type="number"
                min={1}
                max={7}
                className="an-input"
                value={weekday}
                onChange={(e) => setWeekday(e.target.value)}
              />
            </div>
          )}

          {cadence === "monthly" && (
            <div className="an-field">
              <label htmlFor="an-sched-monthday" className="an-label">
                Day of Month (1..28)
              </label>
              <input
                id="an-sched-monthday"
                type="number"
                min={1}
                max={28}
                className="an-input"
                value={monthDay}
                onChange={(e) => setMonthDay(e.target.value)}
              />
            </div>
          )}

          <div className="an-field">
            <label htmlFor="an-sched-hour" className="an-label">
              Hour (IST, 0..23)
            </label>
            <input
              id="an-sched-hour"
              type="number"
              min={0}
              max={23}
              className="an-input"
              value={hourIst}
              onChange={(e) => setHourIst(e.target.value)}
            />
          </div>

          <div className="an-field">
            <label htmlFor="an-sched-format" className="an-label">
              Format
            </label>
            <select
              id="an-sched-format"
              className="an-select"
              value={format}
              onChange={(e) => setFormat(e.target.value as "csv" | "xlsx")}
            >
              <option value="csv">CSV</option>
              <option value="xlsx">XLSX</option>
            </select>
          </div>

          <button type="submit" className="an-btn" disabled={creating || !savedId}>
            {creating ? "Creating..." : "Create Schedule"}
          </button>
        </form>
      </section>

      <section className="an-card" aria-labelledby="an-sched-list">
        <div className="an-card-head">
          <h2 id="an-sched-list" className="an-card-title">
            Active &amp; Paused Schedules
          </h2>
          <button type="button" className="an-btn an-btn-secondary" onClick={() => void load()}>
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="an-empty">Loading schedules...</div>
        ) : schedules.length === 0 ? (
          <div className="an-empty">No scheduled reports configured yet.</div>
        ) : (
          <div className="an-table-wrap">
            <table className="an-table">
              <thead>
                <tr>
                  <th>Report</th>
                  <th>Cadence</th>
                  <th>Format</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {schedules.map((row) => (
                  <tr key={row.id}>
                    <td>{row.saved_name || row.report_key || row.saved_id}</td>
                    <td>
                      {row.cadence} · {String(row.hour_ist).padStart(2, "0")}:00 IST
                    </td>
                    <td className="an-mono">{row.format.toUpperCase()}</td>
                    <td>
                      <span className={row.active ? "an-badge an-badge-ok" : "an-badge an-badge-muted"}>
                        {row.active ? "Active" : "Paused"}
                      </span>
                    </td>
                    <td>
                      <div className="an-actions">
                        <button
                          type="button"
                          className="an-btn an-btn-secondary"
                          disabled={busyId === row.id}
                          onClick={() => void handleToggleActive(row)}
                        >
                          {row.active ? "Pause" : "Resume"}
                        </button>
                        <button
                          type="button"
                          className="an-btn an-btn-secondary"
                          disabled={busyId === row.id}
                          onClick={() => void handleSubscription(row, !row.subscribed)}
                        >
                          {row.subscribed ? "Unsubscribe" : "Subscribe"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
