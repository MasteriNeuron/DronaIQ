"use client";

import { useCallback, useEffect, useState } from "react";
import {
  extractList,
  integrationsApi,
  IntegrationsApiError,
  type EventRow,
  type IncidentRow,
} from "../_lib/api";

export function IncidentsEventsClient() {
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<"" | "open" | "resolved">("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (filter?: "" | "open" | "resolved") => {
    setLoading(true);
    setError(null);
    try {
      const [incRes, evRes] = await Promise.all([
        integrationsApi.listIncidents(filter || undefined),
        integrationsApi.listEvents(100),
      ]);
      setIncidents(extractList<IncidentRow>(incRes, ["incidents", "items"]));
      setEvents(extractList<EventRow>(evRes, ["events", "items"]));
    } catch (e) {
      setError(e instanceof IntegrationsApiError ? e.message : "Failed to load incidents and audit log.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load(statusFilter);
    });
    return () => {
      active = false;
    };
  }, [load, statusFilter]);

  return (
    <div className="int-stack">
      {error && <div className="int-banner int-banner-error">{error}</div>}

      <section className="int-card" aria-labelledby="int-inc-title">
        <div className="int-card-head">
          <div>
            <h2 id="int-inc-title" className="int-card-title">
              Integration Incidents ({incidents.length})
            </h2>
            <p className="int-card-sub">
              Circuit-breaker trips, delivery failures, and credential health alerts.
            </p>
          </div>
          <div className="int-actions">
            <select
              aria-label="Filter incident status"
              className="int-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "" | "open" | "resolved")}
            >
              <option value="">All statuses</option>
              <option value="open">Open only</option>
              <option value="resolved">Resolved only</option>
            </select>
            <button
              type="button"
              className="int-btn int-btn-secondary"
              onClick={() => void load(statusFilter)}
            >
              Refresh
            </button>
          </div>
        </div>

        {loading ? (
          <div className="int-empty">Loading incidents...</div>
        ) : incidents.length === 0 ? (
          <div className="int-empty">No integration incidents recorded for this filter.</div>
        ) : (
          <div className="int-table-wrap">
            <table className="int-table">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Severity</th>
                  <th>Summary</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {incidents.map((inc) => (
                  <tr key={inc.id}>
                    <td>
                      <span className="int-badge">{inc.status}</span>
                    </td>
                    <td>{inc.severity ?? "—"}</td>
                    <td>{inc.summary ?? inc.id}</td>
                    <td className="int-mono">{inc.created_at ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="int-card" aria-labelledby="int-ev-title">
        <div className="int-card-head">
          <div>
            <h2 id="int-ev-title" className="int-card-title">
              Integration Audit Events ({events.length})
            </h2>
            <p className="int-card-sub">
              Immutable trail of connection changes, credential rotations, and security events.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="int-empty">Loading audit events...</div>
        ) : events.length === 0 ? (
          <div className="int-empty">No integration events returned.</div>
        ) : (
          <div className="int-table-wrap">
            <table className="int-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Category</th>
                  <th>Action</th>
                  <th>Connection</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev, idx) => (
                  <tr key={ev.id ?? idx}>
                    <td className="int-mono">{ev.created_at ?? "—"}</td>
                    <td>
                      <span className="int-badge">{ev.category ?? "—"}</span>
                    </td>
                    <td className="int-mono">{ev.action ?? "—"}</td>
                    <td className="int-mono">{ev.connection_id ?? "—"}</td>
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
