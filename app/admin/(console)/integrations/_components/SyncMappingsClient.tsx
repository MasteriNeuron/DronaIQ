"use client";

import { useCallback, useEffect, useState } from "react";
import {
  extractList,
  integrationsApi,
  IntegrationsApiError,
  type ConnectionRow,
  type SyncJobRow,
  type SyncRunRow,
} from "../_lib/api";

export function SyncMappingsClient() {
  const [connections, setConnections] = useState<ConnectionRow[]>([]);
  const [syncs, setSyncs] = useState<SyncJobRow[]>([]);
  const [runs, setRuns] = useState<SyncRunRow[]>([]);
  const [selectedSyncId, setSelectedSyncId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Sync creation
  const [connId, setConnId] = useState("");
  const [syncName, setSyncName] = useState("");
  const [resource, setResource] = useState("fees.invoices");
  const [direction, setDirection] = useState<"pull" | "push">("push");

  // Mapping save & preview
  const [mapName, setMapName] = useState("fee_map");
  const [mapDirection, setMapDirection] = useState<"inbound" | "outbound">("outbound");
  const [sampleJson, setSampleJson] = useState('{"student_name": "Aarav"}');
  const [previewResult, setPreviewResult] = useState<Record<string, unknown> | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes, sRes] = await Promise.all([
        integrationsApi.listConnections(),
        integrationsApi.listSyncs(),
      ]);
      const conns = extractList<ConnectionRow>(cRes, ["connections", "items"]);
      setConnections(conns);
      if (conns.length > 0) setConnId((prev) => prev || conns[0]!.id);
      setSyncs(extractList<SyncJobRow>(sRes, ["syncs", "jobs", "items"]));
    } catch (e) {
      setError(e instanceof IntegrationsApiError ? e.message : "Failed to load sync jobs.");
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

  async function handleSaveSync(e: React.FormEvent) {
    e.preventDefault();
    if (!connId || !syncName.trim()) return;
    setBusyId("save-sync");
    setError(null);
    setNotice(null);
    try {
      await integrationsApi.saveConnectionSync(connId, {
        name: syncName.trim(),
        resource: resource.trim(),
        direction,
        schedule_minutes: 60,
        status: "active",
      });
      await integrationsApi.listConnectionSyncs(connId);
      setSyncName("");
      setNotice("Sync job saved.");
      await load();
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Failed to save sync job.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRunSync(id: string) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await integrationsApi.runSync(id);
      setNotice(`Sync execution triggered (status: ${String(res.status ?? "queued")}).`);
      await inspectRuns(id);
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Sync execution failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function inspectRuns(id: string) {
    setSelectedSyncId(id);
    try {
      const res = await integrationsApi.listSyncRuns(id);
      setRuns(extractList<SyncRunRow>(res, ["runs", "items"]));
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Failed to load sync runs.");
    }
  }

  async function handlePreviewAndSaveMapping(save: boolean) {
    setError(null);
    setNotice(null);
    let sample: Record<string, unknown>;
    try {
      sample = JSON.parse(sampleJson || "{}") as Record<string, unknown>;
    } catch {
      setError("Sample payload must be valid JSON.");
      return;
    }
    const rules = [{ from: "student_name", to: "name", transform: "trim", required: true }];
    try {
      if (save && connId) {
        await integrationsApi.saveConnectionMapping(connId, {
          name: mapName.trim(),
          direction: mapDirection,
          rules,
        });
        await integrationsApi.listConnectionMappings(connId);
        setNotice(`Field mapping "${mapName}" saved.`);
      } else {
        const res = await integrationsApi.previewMapping({ rules, sample });
        setPreviewResult(res);
      }
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Mapping operation failed.");
    }
  }

  return (
    <div className="int-stack">
      {error && <div className="int-banner int-banner-error">{error}</div>}
      {notice && <div className="int-banner int-banner-ok">{notice}</div>}

      <section className="int-card" aria-labelledby="int-sync-title">
        <div className="int-card-head">
          <h2 id="int-sync-title" className="int-card-title">
            Data Sync Jobs ({syncs.length})
          </h2>
        </div>

        <form className="int-form-row" onSubmit={handleSaveSync}>
          <div className="int-field">
            <label htmlFor="int-sync-conn" className="int-label">
              Connection
            </label>
            <select
              id="int-sync-conn"
              className="int-select"
              value={connId}
              onChange={(e) => setConnId(e.target.value)}
              disabled={connections.length === 0}
            >
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="int-field">
            <label htmlFor="int-sync-name" className="int-label">
              Job Name
            </label>
            <input
              id="int-sync-name"
              className="int-input int-mono"
              value={syncName}
              onChange={(e) => setSyncName(e.target.value)}
              placeholder="fee_ledger_sync"
              required
            />
          </div>
          <div className="int-field">
            <label htmlFor="int-sync-res" className="int-label">
              Resource
            </label>
            <input
              id="int-sync-res"
              className="int-input int-mono"
              value={resource}
              onChange={(e) => setResource(e.target.value)}
              required
            />
          </div>
          <div className="int-field">
            <label htmlFor="int-sync-dir" className="int-label">
              Direction
            </label>
            <select
              id="int-sync-dir"
              className="int-select"
              value={direction}
              onChange={(e) => setDirection(e.target.value as "pull" | "push")}
            >
              <option value="push">Push</option>
              <option value="pull">Pull</option>
            </select>
          </div>
          <button type="submit" className="int-btn" disabled={!connId || busyId === "save-sync"}>
            Save Sync Job
          </button>
        </form>

        {loading ? (
          <div className="int-empty">Loading sync jobs...</div>
        ) : syncs.length === 0 ? (
          <div className="int-empty">No sync jobs configured yet.</div>
        ) : (
          <div className="int-table-wrap">
            <table className="int-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Resource</th>
                  <th>Direction</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {syncs.map((s) => (
                  <tr key={s.id}>
                    <td className="int-mono">{s.name}</td>
                    <td className="int-mono">{s.resource}</td>
                    <td>{s.direction}</td>
                    <td>
                      <span className="int-badge">{s.status}</span>
                    </td>
                    <td>
                      <div className="int-actions">
                        <button
                          type="button"
                          className="int-btn"
                          disabled={busyId === s.id}
                          onClick={() => void handleRunSync(s.id)}
                        >
                          Run Now
                        </button>
                        <button
                          type="button"
                          className="int-btn int-btn-secondary"
                          onClick={() => void inspectRuns(s.id)}
                        >
                          Runs
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {selectedSyncId && (
          <div className="int-stack">
            <h3 className="int-card-title">Recent Runs for {selectedSyncId}</h3>
            {runs.length === 0 ? (
              <div className="int-empty">No runs recorded for this sync job.</div>
            ) : (
              <div className="int-table-wrap">
                <table className="int-table">
                  <thead>
                    <tr>
                      <th>Status</th>
                      <th>Records</th>
                      <th>Started</th>
                      <th>Finished</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((r) => (
                      <tr key={r.id}>
                        <td>{r.status}</td>
                        <td>{r.records_processed ?? 0}</td>
                        <td className="int-mono">{r.started_at ?? "—"}</td>
                        <td className="int-mono">{r.finished_at ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="int-card" aria-labelledby="int-map-title">
        <div className="int-card-head">
          <h2 id="int-map-title" className="int-card-title">
            Field Mapping Sandbox &amp; Preview
          </h2>
        </div>
        <div className="int-form-row">
          <div className="int-field">
            <label htmlFor="int-map-name" className="int-label">
              Mapping Name
            </label>
            <input
              id="int-map-name"
              className="int-input int-mono"
              value={mapName}
              onChange={(e) => setMapName(e.target.value)}
            />
          </div>
          <div className="int-field">
            <label htmlFor="int-map-dir" className="int-label">
              Direction
            </label>
            <select
              id="int-map-dir"
              className="int-select"
              value={mapDirection}
              onChange={(e) => setMapDirection(e.target.value as "inbound" | "outbound")}
            >
              <option value="outbound">Outbound</option>
              <option value="inbound">Inbound</option>
            </select>
          </div>
          <div className="int-field">
            <label htmlFor="int-map-sample" className="int-label">
              Sample Payload (JSON)
            </label>
            <input
              id="int-map-sample"
              className="int-input int-mono"
              value={sampleJson}
              onChange={(e) => setSampleJson(e.target.value)}
            />
          </div>
          <div className="int-actions">
            <button
              type="button"
              className="int-btn int-btn-secondary"
              onClick={() => void handlePreviewAndSaveMapping(false)}
            >
              Preview Mapping
            </button>
            <button
              type="button"
              className="int-btn"
              disabled={!connId}
              onClick={() => void handlePreviewAndSaveMapping(true)}
            >
              Save Mapping
            </button>
          </div>
        </div>
        {previewResult && <pre className="int-pre">{JSON.stringify(previewResult, null, 2)}</pre>}
      </section>
    </div>
  );
}
