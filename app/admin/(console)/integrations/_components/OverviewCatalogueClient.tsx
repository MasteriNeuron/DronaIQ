"use client";

import { useCallback, useEffect, useState } from "react";
import {
  extractList,
  integrationsApi,
  IntegrationsApiError,
  type CatalogueItem,
} from "../_lib/api";

export function OverviewCatalogueClient() {
  const [health, setHealth] = useState<Record<string, unknown> | null>(null);
  const [usage, setUsage] = useState<Record<string, unknown> | null>(null);
  const [catalogue, setCatalogue] = useState<CatalogueItem[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<CatalogueItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [hRes, uRes, cRes] = await Promise.all([
        integrationsApi.getHealth(),
        integrationsApi.getUsage(7),
        integrationsApi.listCatalogue(),
      ]);
      setHealth(hRes);
      setUsage(uRes);
      setCatalogue(extractList<CatalogueItem>(cRes, ["providers", "catalogue", "items"]));
    } catch (e) {
      setError(e instanceof IntegrationsApiError ? e.message : "Failed to load integration telemetry.");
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

  async function inspectProvider(key: string) {
    setError(null);
    try {
      const item = await integrationsApi.getCatalogueItem(key);
      setSelectedDetail(item);
    } catch (e) {
      setError(e instanceof IntegrationsApiError ? e.message : "Failed to inspect provider.");
    }
  }

  const healthScalars = health
    ? Object.entries(health).filter(
        ([, v]) => typeof v === "string" || typeof v === "number" || typeof v === "boolean",
      )
    : [];

  const usageScalars = usage
    ? Object.entries(usage).filter(
        ([, v]) => typeof v === "string" || typeof v === "number" || typeof v === "boolean",
      )
    : [];

  return (
    <div className="int-stack">
      {error && <div className="int-banner int-banner-error">{error}</div>}

      <section className="int-card" aria-labelledby="int-health-title">
        <div className="int-card-head">
          <div>
            <h2 id="int-health-title" className="int-card-title">
              Live Platform Health &amp; 7-Day Usage
            </h2>
            <p className="int-card-sub">
              Reported directly from <span className="int-mono">GET /api/v1/integrations/health</span>{" "}
              and <span className="int-mono">/usage?days=7</span>. Never fabricated.
            </p>
          </div>
          <button type="button" className="int-btn int-btn-secondary" onClick={() => void load()}>
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="int-empty">Loading live integration health...</div>
        ) : (
          <div className="int-kpi-grid">
            {healthScalars.map(([k, v]) => (
              <div key={`h-${k}`} className="int-kpi">
                <div className="int-kpi-label">{k.replace(/_/g, " ")}</div>
                <div className="int-kpi-value">{String(v)}</div>
              </div>
            ))}
            {usageScalars.map(([k, v]) => (
              <div key={`u-${k}`} className="int-kpi">
                <div className="int-kpi-label">Usage · {k.replace(/_/g, " ")}</div>
                <div className="int-kpi-value">{String(v)}</div>
              </div>
            ))}
            {healthScalars.length === 0 && usageScalars.length === 0 && (
              <div className="int-empty">No live integration metrics returned yet.</div>
            )}
          </div>
        )}
      </section>

      <section className="int-card" aria-labelledby="int-cat-title">
        <div className="int-card-head">
          <div>
            <h2 id="int-cat-title" className="int-card-title">
              Supported Provider Catalogue ({catalogue.length})
            </h2>
            <p className="int-card-sub">
              Verified adapters available for school connections.
            </p>
          </div>
        </div>

        {catalogue.length === 0 ? (
          <div className="int-empty">No catalogue providers loaded.</div>
        ) : (
          <div className="int-table-wrap">
            <table className="int-table">
              <thead>
                <tr>
                  <th>Provider Key</th>
                  <th>Name</th>
                  <th>Kind</th>
                  <th>Owner Module</th>
                  <th>Inspect</th>
                </tr>
              </thead>
              <tbody>
                {catalogue.map((item) => (
                  <tr key={item.key}>
                    <td className="int-mono">{item.key}</td>
                    <td>{item.name || item.label || item.key}</td>
                    <td>
                      <span className="int-badge">{item.kind}</span>
                    </td>
                    <td className="int-mono">{item.owner_module ?? "—"}</td>
                    <td>
                      <button
                        type="button"
                        className="int-btn int-btn-secondary"
                        onClick={() => void inspectProvider(item.key)}
                      >
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {selectedDetail && (
          <div className="int-banner int-banner-info">
            <strong>{selectedDetail.name || selectedDetail.key}</strong> ({selectedDetail.kind}) —{" "}
            {selectedDetail.description || "Adapter contract verified on server."}
          </div>
        )}
      </section>
    </div>
  );
}
