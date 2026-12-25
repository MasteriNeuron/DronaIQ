"use client";

import { useCallback, useEffect, useState } from "react";
import {
  analyticsApi,
  AnalyticsApiError,
  extractArray,
  type ReportResult,
  type SavedReportRow,
} from "../_lib/api";
import { ReportResultTable } from "./ReportResultTable";

export function SavedReportsClient() {
  const [saved, setSaved] = useState<SavedReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeResult, setActiveResult] = useState<ReportResult | null>(null);
  const [activeSavedId, setActiveSavedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<SavedReportRow | null>(null);
  const [editName, setEditName] = useState("");
  const [editRoles, setEditRoles] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await analyticsApi.listSaved();
      setSaved(extractArray<SavedReportRow>(res, ["saved", "reports", "items"]));
    } catch (e) {
      setError(e instanceof AnalyticsApiError ? e.message : "Failed to load saved reports.");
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

  async function handleRun(id: string) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await analyticsApi.runSaved(id);
      setActiveSavedId(id);
      setActiveResult(res);
    } catch (e) {
      setError(e instanceof AnalyticsApiError ? e.message : "Failed to run saved report.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleExport(id: string, format: "csv" | "xlsx") {
    setBusyId(id);
    setError(null);
    try {
      const filename = await analyticsApi.exportSaved(id, format);
      setNotice(`Downloaded ${filename}.`);
    } catch (e) {
      setError(e instanceof AnalyticsApiError ? e.message : "Failed to export saved report.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleArchive(id: string) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await analyticsApi.archiveSaved(id);
      setNotice("Saved report archived.");
      if (activeSavedId === id) {
        setActiveSavedId(null);
        setActiveResult(null);
      }
      await load();
    } catch (e) {
      setError(e instanceof AnalyticsApiError ? e.message : "Failed to archive saved report.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusyId(editing.id);
    setError(null);
    setNotice(null);
    try {
      await analyticsApi.updateSaved(editing.id, {
        name: editName.trim(),
        report_key: editing.report_key,
        params: (editing.params ?? {}) as Record<string, string | number | boolean | null>,
        shared_roles: editRoles
          .split(",")
          .map((r) => r.trim())
          .filter(Boolean),
        expected_version: editing.version,
      });
      setEditing(null);
      setNotice("Saved report updated.");
      await load();
    } catch (e) {
      setError(e instanceof AnalyticsApiError ? e.message : "Failed to update saved report.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="an-stack">
      <section className="an-card" aria-labelledby="an-saved-title">
        <div className="an-card-head">
          <div>
            <h2 id="an-saved-title" className="an-card-title">
              Saved Reports
            </h2>
            <p className="an-card-sub">
              Re-run, export, update sharing roles, or archive saved report definitions.
            </p>
          </div>
          <button type="button" className="an-btn an-btn-secondary" onClick={() => void load()}>
            Refresh
          </button>
        </div>

        {error && <div className="an-banner an-banner-error">{error}</div>}
        {notice && <div className="an-banner an-banner-ok">{notice}</div>}

        {loading ? (
          <div className="an-empty">Loading saved reports...</div>
        ) : saved.length === 0 ? (
          <div className="an-empty">
            No saved reports yet. Create one from the Report Explorer tab.
          </div>
        ) : (
          <div className="an-table-wrap">
            <table className="an-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Report Key</th>
                  <th>Shared Roles</th>
                  <th>Version</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {saved.map((row) => (
                  <tr key={row.id}>
                    <td>{row.name}</td>
                    <td className="an-mono">{row.report_key}</td>
                    <td>{(row.shared_roles ?? []).join(", ") || "Private"}</td>
                    <td>{row.version ?? 1}</td>
                    <td>
                      <div className="an-actions">
                        <button
                          type="button"
                          className="an-btn"
                          disabled={busyId === row.id}
                          onClick={() => void handleRun(row.id)}
                        >
                          Run
                        </button>
                        <button
                          type="button"
                          className="an-btn an-btn-secondary"
                          disabled={busyId === row.id}
                          onClick={() => void handleExport(row.id, "csv")}
                        >
                          CSV
                        </button>
                        <button
                          type="button"
                          className="an-btn an-btn-secondary"
                          disabled={busyId === row.id}
                          onClick={() => void handleExport(row.id, "xlsx")}
                        >
                          XLSX
                        </button>
                        <button
                          type="button"
                          className="an-btn an-btn-secondary"
                          disabled={busyId === row.id}
                          onClick={() => {
                            setEditing(row);
                            setEditName(row.name);
                            setEditRoles((row.shared_roles ?? []).join(", "));
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="an-btn an-btn-danger"
                          disabled={busyId === row.id}
                          onClick={() => void handleArchive(row.id)}
                        >
                          Archive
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

      {editing && (
        <section className="an-card" aria-labelledby="an-edit-saved-title">
          <div className="an-card-head">
            <h3 id="an-edit-saved-title" className="an-card-title">
              Edit Saved Report
            </h3>
          </div>
          <form className="an-form-row" onSubmit={handleUpdate}>
            <div className="an-field">
              <label htmlFor="an-edit-name" className="an-label">
                Name
              </label>
              <input
                id="an-edit-name"
                className="an-input"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </div>
            <div className="an-field">
              <label htmlFor="an-edit-roles" className="an-label">
                Shared Roles
              </label>
              <input
                id="an-edit-roles"
                className="an-input an-mono"
                value={editRoles}
                onChange={(e) => setEditRoles(e.target.value)}
              />
            </div>
            <div className="an-actions">
              <button type="submit" className="an-btn" disabled={busyId === editing.id}>
                Save Changes
              </button>
              <button
                type="button"
                className="an-btn an-btn-secondary"
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {activeResult && activeSavedId && (
        <ReportResultTable
          result={activeResult}
          exporting={busyId === activeSavedId}
          onExportCsv={() => void handleExport(activeSavedId, "csv")}
          onExportXlsx={() => void handleExport(activeSavedId, "xlsx")}
        />
      )}
    </div>
  );
}
