"use client";

import { useCallback, useEffect, useState } from "react";
import {
  analyticsApi,
  AnalyticsApiError,
  extractArray,
  type CatalogEntry,
  type ReportResult,
} from "../_lib/api";
import { ReportResultTable } from "./ReportResultTable";

export function ExplorerClient() {
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [selectedKey, setSelectedKey] = useState("");
  const [paramsJson, setParamsJson] = useState("{}");
  const [useCache, setUseCache] = useState(true);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [running, setRunning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<ReportResult | null>(null);

  const [saveName, setSaveName] = useState("");
  const [sharedRoles, setSharedRoles] = useState("");
  const [saving, setSaving] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setError(null);
    try {
      const payload = await analyticsApi.getCatalog();
      const items = extractArray<CatalogEntry>(payload, ["reports", "catalog", "items"]);
      setCatalog(items);
      if (items.length > 0) {
        setSelectedKey((prev) => prev || items[0]!.key);
      }
    } catch (e) {
      setError(e instanceof AnalyticsApiError ? e.message : "Failed to load report catalog.");
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadCatalog();
    });
    return () => {
      active = false;
    };
  }, [loadCatalog]);

  function parseParams(): Record<string, string | number | boolean | null> | null {
    try {
      const parsed = JSON.parse(paramsJson || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setError("Parameters must be a flat JSON object of scalar values.");
        return null;
      }
      return parsed as Record<string, string | number | boolean | null>;
    } catch {
      setError("Invalid JSON in parameters field.");
      return null;
    }
  }

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedKey) return;
    const params = parseParams();
    if (!params) return;
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await analyticsApi.runReport({
        report_key: selectedKey,
        params,
        use_cache: useCache,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof AnalyticsApiError ? err.message : "Failed to run report.");
      setResult(null);
    } finally {
      setRunning(false);
    }
  }

  async function handleExport(format: "csv" | "xlsx") {
    if (!selectedKey) return;
    const params = parseParams();
    if (!params) return;
    setExporting(true);
    setError(null);
    setNotice(null);
    try {
      const filename = await analyticsApi.exportReport({
        report_key: selectedKey,
        params,
        format,
      });
      setNotice(`Exported ${filename}.`);
    } catch (err) {
      setError(err instanceof AnalyticsApiError ? err.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  }

  async function handleSaveReport(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedKey || saveName.trim().length < 2) {
      setError("Provide a saved report name (at least 2 characters).");
      return;
    }
    const params = parseParams();
    if (!params) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const roles = sharedRoles
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
      await analyticsApi.createSaved({
        name: saveName.trim(),
        report_key: selectedKey,
        params,
        shared_roles: roles,
      });
      setSaveName("");
      setSharedRoles("");
      setNotice("Saved report created.");
    } catch (err) {
      setError(err instanceof AnalyticsApiError ? err.message : "Failed to save report.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="an-stack">
      <section className="an-card" aria-labelledby="an-explorer-title">
        <div className="an-card-head">
          <div>
            <h2 id="an-explorer-title" className="an-card-title">
              Report Catalog &amp; Runner
            </h2>
            <p className="an-card-sub">
              Run database-authorised aggregate reports and export CSV or XLSX snapshots.
            </p>
          </div>
        </div>

        {error && <div className="an-banner an-banner-error">{error}</div>}
        {notice && <div className="an-banner an-banner-ok">{notice}</div>}

        <form className="an-stack" onSubmit={handleRun}>
          <div className="an-form-row">
            <div className="an-field">
              <label htmlFor="an-report-select" className="an-label">
                Report ({catalog.length} available)
              </label>
              <select
                id="an-report-select"
                className="an-select"
                value={selectedKey}
                onChange={(e) => setSelectedKey(e.target.value)}
                disabled={loadingCatalog || catalog.length === 0}
              >
                {catalog.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label || c.key} ({c.key})
                  </option>
                ))}
              </select>
            </div>

            <div className="an-field">
              <label htmlFor="an-params-json" className="an-label">
                Filter Parameters (JSON)
              </label>
              <input
                id="an-params-json"
                className="an-input an-mono"
                value={paramsJson}
                onChange={(e) => setParamsJson(e.target.value)}
                placeholder='{"campus_id": "..."}'
              />
            </div>

            <div className="an-field">
              <label className="an-label" htmlFor="an-cache-select">
                Cache Policy
              </label>
              <select
                id="an-cache-select"
                className="an-select"
                value={useCache ? "true" : "false"}
                onChange={(e) => setUseCache(e.target.value === "true")}
              >
                <option value="true">Use cached snapshot when fresh</option>
                <option value="false">Force fresh computation</option>
              </select>
            </div>
          </div>

          <div className="an-actions">
            <button type="submit" className="an-btn" disabled={running || !selectedKey}>
              {running ? "Running..." : "Run Report"}
            </button>
            <button
              type="button"
              className="an-btn an-btn-secondary"
              disabled={exporting || !selectedKey}
              onClick={() => void handleExport("csv")}
            >
              Export CSV
            </button>
            <button
              type="button"
              className="an-btn an-btn-secondary"
              disabled={exporting || !selectedKey}
              onClick={() => void handleExport("xlsx")}
            >
              Export XLSX
            </button>
          </div>
        </form>
      </section>

      {result && (
        <ReportResultTable
          result={result}
          exporting={exporting}
          onExportCsv={() => void handleExport("csv")}
          onExportXlsx={() => void handleExport("xlsx")}
        />
      )}

      <section className="an-card" aria-labelledby="an-save-title">
        <div className="an-card-head">
          <div>
            <h3 id="an-save-title" className="an-card-title">
              Save Current Configuration
            </h3>
            <p className="an-card-sub">
              Save this report key and filter set for recurring schedules or role-based sharing.
            </p>
          </div>
        </div>
        <form className="an-form-row" onSubmit={handleSaveReport}>
          <div className="an-field">
            <label htmlFor="an-save-name" className="an-label">
              Saved Report Name
            </label>
            <input
              id="an-save-name"
              className="an-input"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="e.g. Monthly Campus Attendance"
              required
            />
          </div>
          <div className="an-field">
            <label htmlFor="an-save-roles" className="an-label">
              Shared Roles (comma-separated, optional)
            </label>
            <input
              id="an-save-roles"
              className="an-input an-mono"
              value={sharedRoles}
              onChange={(e) => setSharedRoles(e.target.value)}
              placeholder="principal, trustee"
            />
          </div>
          <button type="submit" className="an-btn" disabled={saving || !selectedKey}>
            {saving ? "Saving..." : "Save Report"}
          </button>
        </form>
      </section>
    </div>
  );
}
