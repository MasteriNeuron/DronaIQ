"use client";

import { useCallback, useEffect, useState } from "react";
import { PERMISSIONS } from "@/lib/auth/rbac";
import {
  canDecideAccessRequest,
  EXTRA_ROLES,
  iamApi,
  IamApiError,
  REQUEST_STATUSES,
  type ExtraRole,
  type IamAccessRequestRow,
} from "../_lib/api";
import {
  formatIamDateTime,
  IamBanner,
  IamErrorNotice,
  IamPermissionDenied,
  IamPill,
  statusTone,
} from "./IamUI";

type RequestKind = "extra_role" | "campus_scope" | "permission";

export function IamRequestsClient({ actorUserId }: { actorUserId: string }) {
  const [statusFilter, setStatusFilter] = useState("pending");
  const [mineOnly, setMineOnly] = useState<"false" | "true">("false");
  const [rows, setRows] = useState<IamAccessRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Create form
  const [kind, setKind] = useState<RequestKind>("extra_role");
  const [reqRole, setReqRole] = useState<ExtraRole>("teacher");
  const [reqCampusId, setReqCampusId] = useState("");
  const [reqPermission, setReqPermission] = useState<string>(PERMISSIONS[0]);
  const [reqDays, setReqDays] = useState("7");
  const [reqReason, setReqReason] = useState("");

  // Decision notes per request ID
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDenied(false);
    try {
      const list = await iamApi.listRequests({
        status: statusFilter || undefined,
        mine: mineOnly === "true" ? "true" : undefined,
      });
      setRows(Array.isArray(list) ? list : []);
    } catch (err) {
      if (err instanceof IamApiError && err.status === 403) {
        setDenied(true);
      } else {
        setError(err);
      }
    } finally {
      setLoading(false);
    }
  }, [statusFilter, mineOnly]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (kind === "extra_role") {
        await iamApi.createRequest({ kind: "extra_role", role: reqRole, reason: reqReason.trim() });
      } else if (kind === "campus_scope") {
        await iamApi.createRequest({
          kind: "campus_scope",
          campus_id: reqCampusId.trim(),
          reason: reqReason.trim(),
        });
      } else {
        await iamApi.createRequest({
          kind: "permission",
          permission: reqPermission,
          days: Number(reqDays),
          reason: reqReason.trim(),
        });
      }
      setNotice("Access request submitted for maker-checker review.");
      setReqReason("");
      setReqCampusId("");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function onDecide(id: string, approve: boolean) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await iamApi.decideRequest(id, { approve, note: notes[id]?.trim() || null });
      setNotice(approve ? "Access request approved." : "Access request rejected.");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function onCancel(id: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await iamApi.cancelRequest(id);
      setNotice("Access request cancelled.");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="iam-stack">
      <IamBanner tone="info" title="Maker-checker separation of duties">
        A requester can cancel their own pending request, but can never approve or reject it.
        Approvals are enforced both in the UI and server-side.
      </IamBanner>

      <IamErrorNotice error={error} onRetry={() => void load()} />
      {notice ? <IamBanner tone="success">{notice}</IamBanner> : null}

      <section className="iam-card" aria-labelledby="iam-req-new">
        <h2 id="iam-req-new" className="iam-card-title">
          Submit Access Request
        </h2>
        <form className="iam-form-grid" onSubmit={onCreate}>
          <div className="iam-field">
            <label className="iam-label" htmlFor="iam-rq-kind">
              Request type
            </label>
            <select
              id="iam-rq-kind"
              className="iam-select"
              value={kind}
              onChange={(e) => setKind(e.target.value as RequestKind)}
            >
              <option value="extra_role">Extra role</option>
              <option value="campus_scope">Campus scope</option>
              <option value="permission">Temporary permission</option>
            </select>
          </div>

          {kind === "extra_role" ? (
            <div className="iam-field">
              <label className="iam-label" htmlFor="iam-rq-role">
                Extra role
              </label>
              <select
                id="iam-rq-role"
                className="iam-select"
                value={reqRole}
                onChange={(e) => setReqRole(e.target.value as ExtraRole)}
              >
                {EXTRA_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {kind === "campus_scope" ? (
            <div className="iam-field">
              <label className="iam-label" htmlFor="iam-rq-campus">
                Campus UUID
              </label>
              <input
                id="iam-rq-campus"
                className="iam-input iam-mono"
                required
                value={reqCampusId}
                onChange={(e) => setReqCampusId(e.target.value)}
                placeholder="Target campus UUID"
              />
            </div>
          ) : null}

          {kind === "permission" ? (
            <>
              <div className="iam-field">
                <label className="iam-label" htmlFor="iam-rq-perm">
                  Permission
                </label>
                <select
                  id="iam-rq-perm"
                  className="iam-select"
                  value={reqPermission}
                  onChange={(e) => setReqPermission(e.target.value)}
                >
                  {PERMISSIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div className="iam-field">
                <label className="iam-label" htmlFor="iam-rq-days">
                  Duration (1–90 days)
                </label>
                <input
                  id="iam-rq-days"
                  type="number"
                  min={1}
                  max={90}
                  required
                  className="iam-input"
                  value={reqDays}
                  onChange={(e) => setReqDays(e.target.value)}
                />
              </div>
            </>
          ) : null}

          <div className="iam-field iam-field-full">
            <label className="iam-label" htmlFor="iam-rq-reason">
              Business justification (min 3 chars)
            </label>
            <input
              id="iam-rq-reason"
              className="iam-input"
              required
              minLength={3}
              value={reqReason}
              onChange={(e) => setReqReason(e.target.value)}
              placeholder="Explain why this access is needed"
            />
          </div>

          <div className="iam-field">
            <button type="submit" className="iam-btn iam-btn-primary" disabled={busy}>
              Submit request
            </button>
          </div>
        </form>
      </section>

      {denied ? (
        <IamPermissionDenied area="Access Request Queue" />
      ) : (
        <section className="iam-card" aria-labelledby="iam-req-queue">
          <div className="iam-card-head">
            <div>
              <h2 id="iam-req-queue" className="iam-card-title">
                Access Request Queue
              </h2>
              <p className="iam-card-sub">Filter pending, approved, rejected, or personal requests.</p>
            </div>
            <div className="iam-row">
              <select
                aria-label="Filter by request status"
                className="iam-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">All statuses</option>
                {REQUEST_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter scope"
                className="iam-select"
                value={mineOnly}
                onChange={(e) => setMineOnly(e.target.value as "false" | "true")}
              >
                <option value="false">All visible requests</option>
                <option value="true">My requests only</option>
              </select>
            </div>
          </div>

          {rows.length === 0 ? (
            <div className="iam-empty">
              {loading ? "Loading access requests…" : "No access requests match the selected filter."}
            </div>
          ) : (
            <div className="iam-table-wrap">
              <table className="iam-table">
                <thead>
                  <tr>
                    <th>Type &amp; Details</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th>Decision / Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const isMine = r.requester_user_id === actorUserId;
                    const canDecide = canDecideAccessRequest(actorUserId, r);
                    return (
                      <tr key={r.id}>
                        <td>
                          <div className="iam-row">
                            <IamPill tone="navy">{r.kind}</IamPill>
                            {isMine ? <IamPill tone="gold">Yours</IamPill> : null}
                          </div>
                          <div className="iam-muted iam-mono">
                            {r.payload ? JSON.stringify(r.payload) : r.id.slice(0, 8)}
                          </div>
                        </td>
                        <td>{r.reason ?? "—"}</td>
                        <td>
                          <IamPill tone={statusTone(r.status)}>{r.status}</IamPill>
                          {r.decision_note ? <div className="iam-muted">{r.decision_note}</div> : null}
                        </td>
                        <td>{formatIamDateTime(r.created_at)}</td>
                        <td>
                          {r.status === "pending" ? (
                            <div className="iam-stack">
                              {canDecide ? (
                                <>
                                  <input
                                    aria-label={`Decision note for request ${r.id}`}
                                    className="iam-input"
                                    value={notes[r.id] ?? ""}
                                    onChange={(e) =>
                                      setNotes((prev) => ({ ...prev, [r.id]: e.target.value }))
                                    }
                                    placeholder="Optional decision note"
                                  />
                                  <div className="iam-row">
                                    <button
                                      type="button"
                                      className="iam-btn iam-btn-primary iam-btn-sm"
                                      disabled={busy}
                                      onClick={() => void onDecide(r.id, true)}
                                    >
                                      Approve
                                    </button>
                                    <button
                                      type="button"
                                      className="iam-btn iam-btn-danger iam-btn-sm"
                                      disabled={busy}
                                      onClick={() => void onDecide(r.id, false)}
                                    >
                                      Reject
                                    </button>
                                  </div>
                                </>
                              ) : (
                                <span className="iam-muted">Self-approval blocked (maker-checker)</span>
                              )}
                              {isMine ? (
                                <div>
                                  <button
                                    type="button"
                                    className="iam-btn iam-btn-secondary iam-btn-sm"
                                    disabled={busy}
                                    onClick={() => void onCancel(r.id)}
                                  >
                                    Cancel my request
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          ) : (
                            <span className="iam-muted">Decided {formatIamDateTime(r.decided_at)}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
