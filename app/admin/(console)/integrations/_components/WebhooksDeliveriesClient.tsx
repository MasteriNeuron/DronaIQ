"use client";

import { useCallback, useEffect, useState } from "react";
import {
  extractList,
  integrationsApi,
  IntegrationsApiError,
  type ConnectionRow,
  type DeliveryRow,
  type EndpointRow,
  type InboundRow,
  type SubscriptionRow,
} from "../_lib/api";

export function WebhooksDeliveriesClient() {
  const [connections, setConnections] = useState<ConnectionRow[]>([]);
  const [endpoints, setEndpoints] = useState<EndpointRow[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRow[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);
  const [inbound, setInbound] = useState<InboundRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create endpoint / subscription forms
  const [connId, setConnId] = useState("");
  const [scheme, setScheme] = useState<"hmac_sha256" | "razorpay" | "cashfree" | "meta">("hmac_sha256");
  const [subName, setSubName] = useState("");
  const [subUrl, setSubUrl] = useState("");
  const [subEvents, setSubEvents] = useState("fee.paid");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes, eRes, sRes, dRes, iRes] = await Promise.all([
        integrationsApi.listConnections(),
        integrationsApi.listEndpoints(),
        integrationsApi.listSubscriptions(),
        integrationsApi.listDeliveries(),
        integrationsApi.listInbound(),
      ]);
      const conns = extractList<ConnectionRow>(cRes, ["connections", "items"]);
      setConnections(conns);
      if (conns.length > 0) setConnId((prev) => prev || conns[0]!.id);
      setEndpoints(extractList<EndpointRow>(eRes, ["endpoints", "items"]));
      setSubscriptions(extractList<SubscriptionRow>(sRes, ["subscriptions", "items"]));
      setDeliveries(extractList<DeliveryRow>(dRes, ["deliveries", "items"]));
      setInbound(extractList<InboundRow>(iRes, ["inbound", "events", "items"]));
    } catch (e) {
      setError(e instanceof IntegrationsApiError ? e.message : "Failed to load webhooks and deliveries.");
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

  async function handleCreateEndpoint(e: React.FormEvent) {
    e.preventDefault();
    if (!connId) return;
    setBusyId("create-ep");
    setError(null);
    setNotice(null);
    try {
      await integrationsApi.createConnectionEndpoint(connId, {
        scheme,
        event_types: [],
        tolerance_seconds: 300,
      });
      await integrationsApi.listConnectionEndpoints(connId);
      setNotice("Inbound webhook endpoint registered.");
      await load();
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Failed to create endpoint.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateSubscription(e: React.FormEvent) {
    e.preventDefault();
    if (!connId || !subName.trim() || !subUrl.trim()) return;
    setBusyId("create-sub");
    setError(null);
    setNotice(null);
    try {
      await integrationsApi.createConnectionSubscription(connId, {
        name: subName.trim(),
        target_url: subUrl.trim(),
        event_types: subEvents
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        payload_fields: [],
      });
      await integrationsApi.listConnectionSubscriptions(connId);
      setSubName("");
      setSubUrl("");
      setNotice("Outbound webhook subscription created.");
      await load();
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Failed to create subscription.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleEndpointStatus(id: string, action: "enable" | "disable") {
    setBusyId(id);
    setError(null);
    try {
      await integrationsApi.setEndpointStatus(id, action);
      setNotice(`Endpoint ${action}d.`);
      await load();
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Endpoint status change failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSubStatus(id: string, action: "pause" | "resume" | "delete") {
    setBusyId(id);
    setError(null);
    try {
      await integrationsApi.setSubscriptionStatus(id, action);
      setNotice(`Subscription action "${action}" completed.`);
      await load();
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : "Subscription update failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelivery(id: string, op: "requeue" | "discard") {
    setBusyId(id);
    setError(null);
    try {
      if (op === "requeue") {
        await integrationsApi.requeueDelivery(id, "Manual requeue from integrations console");
        setNotice("Delivery requeued.");
      } else {
        await integrationsApi.discardDelivery(id, "Manual discard from integrations console");
        setNotice("Delivery discarded.");
      }
      await load();
    } catch (err) {
      setError(err instanceof IntegrationsApiError ? err.message : `Delivery ${op} failed.`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="int-stack">
      {error && <div className="int-banner int-banner-error">{error}</div>}
      {notice && <div className="int-banner int-banner-ok">{notice}</div>}

      <section className="int-card" aria-labelledby="int-ep-title">
        <div className="int-card-head">
          <h2 id="int-ep-title" className="int-card-title">
            Inbound Webhook Endpoints ({endpoints.length})
          </h2>
        </div>
        <form className="int-form-row" onSubmit={handleCreateEndpoint}>
          <div className="int-field">
            <label htmlFor="int-ep-conn" className="int-label">
              Connection
            </label>
            <select
              id="int-ep-conn"
              className="int-select"
              value={connId}
              onChange={(e) => setConnId(e.target.value)}
              disabled={connections.length === 0}
            >
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ({c.provider_key})
                </option>
              ))}
            </select>
          </div>
          <div className="int-field">
            <label htmlFor="int-ep-scheme" className="int-label">
              Verification Scheme
            </label>
            <select
              id="int-ep-scheme"
              className="int-select"
              value={scheme}
              onChange={(e) =>
                setScheme(e.target.value as "hmac_sha256" | "razorpay" | "cashfree" | "meta")
              }
            >
              <option value="hmac_sha256">HMAC-SHA256</option>
              <option value="razorpay">Razorpay</option>
              <option value="cashfree">Cashfree</option>
              <option value="meta">Meta</option>
            </select>
          </div>
          <button type="submit" className="int-btn" disabled={!connId || busyId === "create-ep"}>
            Add Endpoint
          </button>
        </form>

        {loading ? (
          <div className="int-empty">Loading endpoints...</div>
        ) : endpoints.length === 0 ? (
          <div className="int-empty">No inbound webhook endpoints registered.</div>
        ) : (
          <div className="int-table-wrap">
            <table className="int-table">
              <thead>
                <tr>
                  <th>Scheme</th>
                  <th>Status</th>
                  <th>Tolerance (s)</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {endpoints.map((ep) => (
                  <tr key={ep.id}>
                    <td className="int-mono">{ep.scheme}</td>
                    <td>
                      <span className="int-badge">{ep.status ?? "enabled"}</span>
                    </td>
                    <td>{ep.tolerance_seconds ?? 300}</td>
                    <td>
                      <div className="int-actions">
                        <button
                          type="button"
                          className="int-btn int-btn-secondary"
                          disabled={busyId === ep.id}
                          onClick={() => void handleEndpointStatus(ep.id, "enable")}
                        >
                          Enable
                        </button>
                        <button
                          type="button"
                          className="int-btn int-btn-secondary"
                          disabled={busyId === ep.id}
                          onClick={() => void handleEndpointStatus(ep.id, "disable")}
                        >
                          Disable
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

      <section className="int-card" aria-labelledby="int-sub-title">
        <div className="int-card-head">
          <h2 id="int-sub-title" className="int-card-title">
            Outbound Webhook Subscriptions ({subscriptions.length})
          </h2>
        </div>

        <form className="int-form-row" onSubmit={handleCreateSubscription}>
          <div className="int-field">
            <label htmlFor="int-sub-name" className="int-label">
              Subscription Name
            </label>
            <input
              id="int-sub-name"
              className="int-input"
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
              placeholder="e.g. Accounting Sync Hook"
              required
            />
          </div>
          <div className="int-field">
            <label htmlFor="int-sub-url" className="int-label">
              HTTPS Target URL
            </label>
            <input
              id="int-sub-url"
              className="int-input int-mono"
              value={subUrl}
              onChange={(e) => setSubUrl(e.target.value)}
              placeholder="https://example.org/webhook"
              required
            />
          </div>
          <div className="int-field">
            <label htmlFor="int-sub-events" className="int-label">
              Event Types (comma-separated)
            </label>
            <input
              id="int-sub-events"
              className="int-input int-mono"
              value={subEvents}
              onChange={(e) => setSubEvents(e.target.value)}
            />
          </div>
          <button type="submit" className="int-btn" disabled={!connId || busyId === "create-sub"}>
            Add Subscription
          </button>
        </form>

        {subscriptions.length === 0 ? (
          <div className="int-empty">No outbound webhook subscriptions configured.</div>
        ) : (
          <div className="int-table-wrap">
            <table className="int-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Target URL</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {subscriptions.map((sub) => (
                  <tr key={sub.id}>
                    <td>{sub.name}</td>
                    <td className="int-mono">{sub.target_url}</td>
                    <td>
                      <span className="int-badge">{sub.status ?? "active"}</span>
                    </td>
                    <td>
                      <div className="int-actions">
                        <button
                          type="button"
                          className="int-btn int-btn-secondary"
                          disabled={busyId === sub.id}
                          onClick={() => void handleSubStatus(sub.id, "pause")}
                        >
                          Pause
                        </button>
                        <button
                          type="button"
                          className="int-btn int-btn-secondary"
                          disabled={busyId === sub.id}
                          onClick={() => void handleSubStatus(sub.id, "resume")}
                        >
                          Resume
                        </button>
                        <button
                          type="button"
                          className="int-btn int-btn-danger"
                          disabled={busyId === sub.id}
                          onClick={() => void handleSubStatus(sub.id, "delete")}
                        >
                          Delete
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

      <section className="int-card" aria-labelledby="int-del-title">
        <div className="int-card-head">
          <h2 id="int-del-title" className="int-card-title">
            Outbound Deliveries ({deliveries.length}) &amp; Inbound Events ({inbound.length})
          </h2>
        </div>
        {deliveries.length === 0 ? (
          <div className="int-empty">No outbound webhook deliveries recorded yet.</div>
        ) : (
          <div className="int-table-wrap">
            <table className="int-table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Status</th>
                  <th>Attempts</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="int-mono">{d.event_type ?? d.id}</td>
                    <td>
                      <span className="int-badge">{d.status}</span>
                    </td>
                    <td>{d.attempts ?? 0}</td>
                    <td>
                      <div className="int-actions">
                        <button
                          type="button"
                          className="int-btn int-btn-secondary"
                          disabled={busyId === d.id}
                          onClick={() => void handleDelivery(d.id, "requeue")}
                        >
                          Requeue
                        </button>
                        <button
                          type="button"
                          className="int-btn int-btn-danger"
                          disabled={busyId === d.id}
                          onClick={() => void handleDelivery(d.id, "discard")}
                        >
                          Discard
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
