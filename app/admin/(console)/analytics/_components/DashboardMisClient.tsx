"use client";

import { useCallback, useEffect, useState } from "react";
import { analyticsApi, AnalyticsApiError } from "../_lib/api";

type MisTab = "financial" | "attendance" | "academics" | "admissions";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function renderScalarEntries(data: Record<string, unknown>) {
  return Object.entries(data).filter(
    ([, v]) => typeof v === "string" || typeof v === "number" || typeof v === "boolean",
  );
}

export function DashboardMisClient() {
  const [campusId, setCampusId] = useState("");
  const [dashboard, setDashboard] = useState<Record<string, unknown> | null>(null);
  const [dashLoading, setDashLoading] = useState(true);
  const [dashError, setDashError] = useState<string | null>(null);

  const [misTab, setMisTab] = useState<MisTab>("financial");
  const [misFrom, setMisFrom] = useState("");
  const [misTo, setMisTo] = useState("");
  const [misSessionId, setMisSessionId] = useState("");
  const [misExamTermId, setMisExamTermId] = useState("");
  const [misData, setMisData] = useState<Record<string, unknown> | null>(null);
  const [misLoading, setMisLoading] = useState(false);
  const [misError, setMisError] = useState<string | null>(null);

  const loadDashboard = useCallback(async (targetCampus?: string) => {
    setDashLoading(true);
    setDashError(null);
    try {
      const trimmed = (targetCampus ?? "").trim();
      if (trimmed && !UUID_RE.test(trimmed)) {
        setDashError("Campus filter must be a valid UUID or left blank for your default scope.");
        setDashLoading(false);
        return;
      }
      const res = await analyticsApi.getDashboard(trimmed || undefined);
      setDashboard(res);
    } catch (e) {
      setDashError(e instanceof AnalyticsApiError ? e.message : "Unable to load dashboard.");
      setDashboard(null);
    } finally {
      setDashLoading(false);
    }
  }, []);

  const loadMis = useCallback(
    async (tab: MisTab) => {
      setMisLoading(true);
      setMisError(null);
      try {
        let res: Record<string, unknown>;
        if (tab === "financial") {
          res = await analyticsApi.getMisFinancial({
            academic_session_id: misSessionId.trim() || undefined,
            from: misFrom || undefined,
            to: misTo || undefined,
          });
        } else if (tab === "attendance") {
          res = await analyticsApi.getMisAttendance({
            academic_session_id: misSessionId.trim() || undefined,
            from: misFrom || undefined,
            to: misTo || undefined,
          });
        } else if (tab === "academics") {
          res = await analyticsApi.getMisAcademics(misExamTermId.trim() || undefined);
        } else {
          res = await analyticsApi.getMisAdmissions(misSessionId.trim() || undefined);
        }
        setMisData(res);
      } catch (e) {
        setMisError(e instanceof AnalyticsApiError ? e.message : "Unable to load MIS summary.");
        setMisData(null);
      } finally {
        setMisLoading(false);
      }
    },
    [misExamTermId, misFrom, misSessionId, misTo],
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadDashboard();
        void loadMis("financial");
      }
    });
    return () => {
      active = false;
    };
  }, [loadDashboard, loadMis]);

  const scalarMetrics = dashboard ? renderScalarEntries(dashboard) : [];
  const misScalars = misData ? renderScalarEntries(misData) : [];

  return (
    <div className="an-stack">
      <section className="an-card" aria-labelledby="an-dash-title">
        <div className="an-card-head">
          <div>
            <h2 id="an-dash-title" className="an-card-title">
              Executive Dashboard
            </h2>
            <p className="an-card-sub">
              Live school-level or campus-scoped KPIs returned by <span className="an-mono">GET /api/v1/reports/dashboard</span>.
            </p>
          </div>
          <form
            className="an-form-row"
            onSubmit={(e) => {
              e.preventDefault();
              void loadDashboard(campusId);
            }}
          >
            <div className="an-field">
              <label htmlFor="an-campus-filter" className="an-label">
                Campus UUID (optional)
              </label>
              <input
                id="an-campus-filter"
                className="an-input an-mono"
                value={campusId}
                onChange={(e) => setCampusId(e.target.value)}
                placeholder="Blank = your assigned scope"
              />
            </div>
            <button type="submit" className="an-btn" disabled={dashLoading}>
              {dashLoading ? "Loading..." : "Apply Scope"}
            </button>
          </form>
        </div>

        {dashError && <div className="an-banner an-banner-error">{dashError}</div>}

        {!dashLoading && !dashError && dashboard && (
          <>
            {scalarMetrics.length > 0 ? (
              <div className="an-kpi-grid">
                {scalarMetrics.map(([k, v]) => (
                  <div key={k} className="an-kpi">
                    <div className="an-kpi-label">{k.replace(/_/g, " ")}</div>
                    <div className="an-kpi-value">{String(v)}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="an-empty">
                Dashboard returned structured sections. Inspect details below.
              </div>
            )}
          </>
        )}
      </section>

      <section className="an-card" aria-labelledby="an-mis-title">
        <div className="an-card-head">
          <div>
            <h2 id="an-mis-title" className="an-card-title">
              MIS Domain Summaries
            </h2>
            <p className="an-card-sub">
              Role-gated operational summaries (accountants are restricted to Financial Summary).
            </p>
          </div>
          <div className="an-actions">
            {(["financial", "attendance", "academics", "admissions"] as MisTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                className={misTab === tab ? "an-btn" : "an-btn an-btn-secondary"}
                onClick={() => {
                  setMisTab(tab);
                  void loadMis(tab);
                }}
              >
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <form
          className="an-form-row"
          onSubmit={(e) => {
            e.preventDefault();
            void loadMis(misTab);
          }}
        >
          {misTab === "academics" ? (
            <div className="an-field">
              <label htmlFor="mis-term" className="an-label">
                Exam Term UUID (optional)
              </label>
              <input
                id="mis-term"
                className="an-input an-mono"
                value={misExamTermId}
                onChange={(e) => setMisExamTermId(e.target.value)}
                placeholder="exam_term_id"
              />
            </div>
          ) : (
            <div className="an-field">
              <label htmlFor="mis-session" className="an-label">
                Academic Session UUID (optional)
              </label>
              <input
                id="mis-session"
                className="an-input an-mono"
                value={misSessionId}
                onChange={(e) => setMisSessionId(e.target.value)}
                placeholder="academic_session_id"
              />
            </div>
          )}
          {(misTab === "financial" || misTab === "attendance") && (
            <>
              <div className="an-field">
                <label htmlFor="mis-from" className="an-label">
                  From Date
                </label>
                <input
                  id="mis-from"
                  type="date"
                  className="an-input"
                  value={misFrom}
                  onChange={(e) => setMisFrom(e.target.value)}
                />
              </div>
              <div className="an-field">
                <label htmlFor="mis-to" className="an-label">
                  To Date
                </label>
                <input
                  id="mis-to"
                  type="date"
                  className="an-input"
                  value={misTo}
                  onChange={(e) => setMisTo(e.target.value)}
                />
              </div>
            </>
          )}
          <button type="submit" className="an-btn" disabled={misLoading}>
            {misLoading ? "Refreshing..." : "Refresh MIS"}
          </button>
        </form>

        {misError && <div className="an-banner an-banner-warn">{misError}</div>}

        {!misLoading && !misError && misData && (
          <div className="an-kpi-grid">
            {misScalars.length > 0 ? (
              misScalars.map(([k, v]) => (
                <div key={k} className="an-kpi">
                  <div className="an-kpi-label">{k.replace(/_/g, " ")}</div>
                  <div className="an-kpi-value">{String(v)}</div>
                </div>
              ))
            ) : (
              <div className="an-empty">MIS endpoint returned no scalar totals for these filters.</div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
