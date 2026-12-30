"use client";

import { useCallback, useEffect, useState } from "react";
import {
  extractList,
  integrationsApi,
  IntegrationsApiError,
  type ConnectionRow,
  type CredentialMetaRow,
  type SecretKind,
} from "../_lib/api";

const SECRET_KINDS: SecretKind[] = [
  "api_key",
  "oauth_token",
  "client_secret",
  "basic",
  "webhook_secret",
];

function badgeClass(status: string): string {
  if (status === "active") return "int-badge int-badge-active";
  if (status === "pending_approval" || status === "suspended") return "int-badge int-badge-warn";
  if (status === "deactivated") return "int-badge int-badge-danger";
  return "int-badge";
}

export function ConnectionsClient() {
  const [connections, setConnections] = useState<ConnectionRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<ConnectionRow | null>(null);
  const [creds, setCreds] = useState<CredentialMetaRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create connection form
  const [providerKey, setProviderKey] = useState("razorpay");
  const [environment, setEnvironment] = useState<"sandbox" | "production">("sandbox");
  const [label, setLabel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [creating, setCreating] = useState(false);

  // Update label/rate form
  const [editLabel, setEditLabel] = useState("");
  const [editRate, setEditRate] = useState("");

  // Write-only credential form (NEVER pre-filled, cleared immediately on submit)
  const [credKind, setCredKind] = useState<SecretKind>("api_key");
  const [credSecret, setCredSecret] = useState("");
  const [revokeReason, setRevokeReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await integrationsApi.listConnections();
      setConnections(extractList<ConnectionRow>(res, ["connections", "items"]));
    } catch (e) {
      setError(e instanceof IntegrationsApiError ? e.message : "Failed to load connections.");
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

  async function selectConnection(id: string) {
    setSelectedId(id);
    setError(null);
    setNotice(null);
    try {
      const [detail, credRes] = await Promise.all([
        integrationsApi.getConnection(id),
        integrationsApi.listCredentials(id),
      ]);
      setSelectedDetail(detail);
      setEditLabel(detail.label ?? "");
      setEditRate(detail.rate_per_minute ? String(detail.rate_per_minute) : "");
      setCreds(extractList<CredentialMetaRow>(credRes, ["credentials", "items"]));
    } catch (e) {
      setError(e instanceof IntegrationsApiError ? e.message : "Failed to load connection details.");
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      await integrationsApi.createConnection({
        provider_key: providerKey.trim(),
        environment,
        label: label.trim(),
        base_url: baseUrl.trim() || null,
      });
      setLabel("");
      setBaseUrl("");
      setNotice("Connection draft created. Configure credentials and submit for activation.");
      await load();
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Failed to create connection.");
    } finally {
      setCreating(false);
    }
  }

  async function handleStatusAction(
    id: string,
    action: "activate" | "suspend" | "resume" | "deactivate",
  ) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await integrationsApi.setConnectionStatus(id, { action });
      setNotice(`Connection action "${action}" recorded.`);
      await load();
      if (selectedId === id) await selectConnection(id);
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : `Action "${action}" failed.`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDecision(id: string, approve: boolean) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await integrationsApi.decideConnection(id, {
        approve,
        note: approve ? "Approved in integrations console" : "Rejected in integrations console",
      });
      setNotice(approve ? "Connection approved." : "Connection rejected.");
      await load();
      if (selectedId === id) await selectConnection(id);
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Approval decision failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleTest(id: string) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await integrationsApi.testConnection(id);
      const ok = Boolean(res.ok ?? res.reachable ?? res.status === "ok");
      setNotice(
        ok
          ? "Live connection test succeeded."
          : `Connection test returned status: ${String(res.status ?? "unverified")}.`,
      );
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Live connection test failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleUpdateConnection(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    setBusyId(selectedId);
    setError(null);
    setNotice(null);
    try {
      await integrationsApi.updateConnection(selectedId, {
        label: editLabel.trim() || undefined,
        rate_per_minute: editRate ? Number(editRate) : undefined,
      });
      setNotice("Connection configuration updated.");
      await load();
      await selectConnection(selectedId);
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Update failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSetCredential(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId || !credSecret) return;
    setBusyId(selectedId);
    setError(null);
    setNotice(null);
    const valueToSend = credSecret;
    setCredSecret(""); // Clear secret from React state immediately
    try {
      await integrationsApi.setCredential(selectedId, {
        kind: credKind,
        secret: valueToSend,
      });
      setNotice(
        `Credential "${credKind}" encrypted and stored on server. Raw secret values are never displayed.`,
      );
      await selectConnection(selectedId);
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Failed to store credential.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevokeCredential(kind: SecretKind) {
    if (!selectedId) return;
    const reason = revokeReason.trim() || "Rotated or revoked by administrator";
    setBusyId(selectedId);
    setError(null);
    setNotice(null);
    try {
      await integrationsApi.revokeCredential(selectedId, { kind, reason });
      setRevokeReason("");
      setNotice(`Credential "${kind}" revoked.`);
      await selectConnection(selectedId);
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Revocation failed.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="int-stack">
      {error && <div className="int-banner int-banner-error">{error}</div>}
      {notice && <div className="int-banner int-banner-ok">{notice}</div>}

      <section className="int-card" aria-labelledby="int-conn-create">
        <div className="int-card-head">
          <div>
            <h2 id="int-conn-create" className="int-card-title">
              Register New Connection
            </h2>
            <p className="int-card-sub">
              Connections start in draft state until credentials are stored and activated.
            </p>
          </div>
        </div>
        <form className="int-form-row" onSubmit={handleCreate}>
          <div className="int-field">
            <label htmlFor="int-prov" className="int-label">
              Provider Key
            </label>
            <input
              id="int-prov"
              className="int-input int-mono"
              value={providerKey}
              onChange={(e) => setProviderKey(e.target.value)}
              required
            />
          </div>
          <div className="int-field">
            <label htmlFor="int-env" className="int-label">
              Environment
            </label>
            <select
              id="int-env"
              className="int-select"
              value={environment}
              onChange={(e) => setEnvironment(e.target.value as "sandbox" | "production")}
            >
              <option value="sandbox">Sandbox</option>
              <option value="production">Production</option>
            </select>
          </div>
          <div className="int-field">
            <label htmlFor="int-label" className="int-label">
              Display Label
            </label>
            <input
              id="int-label"
              className="int-input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Primary Fee Gateway"
              required
            />
          </div>
          <div className="int-field">
            <label htmlFor="int-url" className="int-label">
              HTTPS Base URL (optional)
            </label>
            <input
              id="int-url"
              className="int-input int-mono"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://..."
            />
          </div>
          <button type="submit" className="int-btn" disabled={creating}>
            {creating ? "Creating..." : "Create Draft"}
          </button>
        </form>
      </section>

      <section className="int-card" aria-labelledby="int-conn-list">
        <div className="int-card-head">
          <h2 id="int-conn-list" className="int-card-title">
            Configured Connections
          </h2>
          <button type="button" className="int-btn int-btn-secondary" onClick={() => void load()}>
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="int-empty">Loading connections...</div>
        ) : connections.length === 0 ? (
          <div className="int-empty">No external connections configured yet.</div>
        ) : (
          <div className="int-table-wrap">
            <table className="int-table">
              <thead>
                <tr>
                  <th>Label</th>
                  <th>Provider</th>
                  <th>Env</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {connections.map((c) => (
                  <tr key={c.id}>
                    <td>{c.label}</td>
                    <td className="int-mono">{c.provider_key}</td>
                    <td>{c.environment}</td>
                    <td>
                      <span className={badgeClass(c.status)}>{c.status}</span>
                    </td>
                    <td>
                      <div className="int-actions">
                        <button
                          type="button"
                          className="int-btn"
                          onClick={() => void selectConnection(c.id)}
                        >
                          Manage
                        </button>
                        <button
                          type="button"
                          className="int-btn int-btn-secondary"
                          disabled={busyId === c.id}
                          onClick={() => void handleTest(c.id)}
                        >
                          Test
                        </button>
                        {c.status === "pending_approval" && (
                          <>
                            <button
                              type="button"
                              className="int-btn"
                              disabled={busyId === c.id}
                              onClick={() => void handleDecision(c.id, true)}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="int-btn int-btn-danger"
                              disabled={busyId === c.id}
                              onClick={() => void handleDecision(c.id, false)}
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {c.status === "draft" && (
                          <button
                            type="button"
                            className="int-btn int-btn-secondary"
                            disabled={busyId === c.id}
                            onClick={() => void handleStatusAction(c.id, "activate")}
                          >
                            Activate
                          </button>
                        )}
                        {c.status === "active" && (
                          <button
                            type="button"
                            className="int-btn int-btn-secondary"
                            disabled={busyId === c.id}
                            onClick={() => void handleStatusAction(c.id, "suspend")}
                          >
                            Suspend
                          </button>
                        )}
                        {c.status === "suspended" && (
                          <button
                            type="button"
                            className="int-btn int-btn-secondary"
                            disabled={busyId === c.id}
                            onClick={() => void handleStatusAction(c.id, "resume")}
                          >
                            Resume
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedDetail && selectedId && (
        <section className="int-card" aria-labelledby="int-cred-title">
          <div className="int-card-head">
            <div>
              <h2 id="int-cred-title" className="int-card-title">
                Manage Connection: {selectedDetail.label}
              </h2>
              <p className="int-card-sub">
                Credentials are encrypted server-side and write-only. Secrets are never displayed
                back in the browser.
              </p>
            </div>
          </div>

          <form className="int-form-row" onSubmit={handleUpdateConnection}>
            <div className="int-field">
              <label htmlFor="int-edit-label" className="int-label">
                Label
              </label>
              <input
                id="int-edit-label"
                className="int-input"
                value={editLabel}
                onChange={(e) => setEditLabel(e.target.value)}
              />
            </div>
            <div className="int-field">
              <label htmlFor="int-edit-rate" className="int-label">
                Rate Limit / Minute
              </label>
              <input
                id="int-edit-rate"
                type="number"
                min={1}
                max={6000}
                className="int-input"
                value={editRate}
                onChange={(e) => setEditRate(e.target.value)}
              />
            </div>
            <button type="submit" className="int-btn int-btn-secondary" disabled={busyId === selectedId}>
              Save Settings
            </button>
          </form>

          <form className="int-form-row" onSubmit={handleSetCredential}>
            <div className="int-field">
              <label htmlFor="int-cred-kind" className="int-label">
                Credential Kind
              </label>
              <select
                id="int-cred-kind"
                className="int-select"
                value={credKind}
                onChange={(e) => setCredKind(e.target.value as SecretKind)}
              >
                {SECRET_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div className="int-field">
              <label htmlFor="int-cred-secret" className="int-label">
                Write-Only Secret Value
              </label>
              <input
                id="int-cred-secret"
                type="password"
                autoComplete="new-password"
                className="int-input"
                value={credSecret}
                onChange={(e) => setCredSecret(e.target.value)}
                placeholder="Enter secret (never shown again)"
                required
              />
            </div>
            <button type="submit" className="int-btn" disabled={busyId === selectedId || !credSecret}>
              Rotate / Save Secret
            </button>
          </form>

          <div className="int-table-wrap">
            <table className="int-table">
              <thead>
                <tr>
                  <th>Kind</th>
                  <th>Status</th>
                  <th>Rotated / Expires</th>
                  <th>Revoke</th>
                </tr>
              </thead>
              <tbody>
                {creds.length === 0 ? (
                  <tr>
                    <td colSpan={4}>No credential metadata stored for this connection.</td>
                  </tr>
                ) : (
                  creds.map((cr, idx) => (
                    <tr key={cr.id ?? idx}>
                      <td className="int-mono">{cr.kind}</td>
                      <td>
                        <span className="int-badge">{cr.status ?? "configured"}</span>
                      </td>
                      <td className="int-mono">{cr.rotated_at ?? cr.expires_at ?? "—"}</td>
                      <td>
                        <div className="int-actions">
                          <input
                            aria-label={`Revoke reason for ${cr.kind}`}
                            className="int-input"
                            value={revokeReason}
                            onChange={(e) => setRevokeReason(e.target.value)}
                            placeholder="Reason"
                          />
                          <button
                            type="button"
                            className="int-btn int-btn-danger"
                            disabled={busyId === selectedId}
                            onClick={() => void handleRevokeCredential(cr.kind)}
                          >
                            Revoke
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
