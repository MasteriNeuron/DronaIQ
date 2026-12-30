"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import {
  EXTRA_ROLES,
  iamApi,
  IamApiError,
  isSelfTarget,
  MANAGED_ROLES,
  STATUS_ACTIONS,
  type ExtraRole,
  type IamEffectiveResponse,
  type IamMemberDetailResponse,
  type ManagedRole,
  type StatusAction,
} from "../_lib/api";
import {
  formatIamDate,
  formatIamDateTime,
  IamBanner,
  IamErrorNotice,
  IamPermissionDenied,
  IamPill,
  statusTone,
} from "./IamUI";

export function IamMemberDetailClient({
  membershipId,
  actorUserId,
}: {
  membershipId: string;
  actorUserId: string;
}) {
  const [detail, setDetail] = useState<IamMemberDetailResponse | null>(null);
  const [effective, setEffective] = useState<IamEffectiveResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Status form
  const [statusAction, setStatusAction] = useState<StatusAction>("suspend");
  const [statusReason, setStatusReason] = useState("");

  // Role form
  const [newRole, setNewRole] = useState<ManagedRole>("teacher");
  const [newDesignation, setNewDesignation] = useState("");
  const [roleReason, setRoleReason] = useState("");

  // Extra role form
  const [extraRole, setExtraRole] = useState<ExtraRole>("teacher");
  const [extraEndsAt, setExtraEndsAt] = useState("");
  const [extraReason, setExtraReason] = useState("");

  // Campus scope form
  const [scopeCampusId, setScopeCampusId] = useState("");
  const [scopeDesignation, setScopeDesignation] = useState("");
  const [scopeReason, setScopeReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDenied(false);
    try {
      const [d, eff] = await Promise.all([
        iamApi.getMember(membershipId),
        iamApi.getEffective(membershipId),
      ]);
      setDetail(d);
      setEffective(eff);
      if ((MANAGED_ROLES as readonly string[]).includes(d.role)) {
        setNewRole(d.role as ManagedRole);
      }
      setNewDesignation(d.designation ?? "");
    } catch (err) {
      if (err instanceof IamApiError && err.status === 403) {
        setDenied(true);
      } else {
        setError(err);
      }
    } finally {
      setLoading(false);
    }
  }, [membershipId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  const selfTarget = isSelfTarget(actorUserId, detail?.user_id);

  async function runMutation(fn: () => Promise<unknown>, successMsg: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(successMsg);
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (denied) {
    return (
      <div className="iam-stack">
        <Link href="/admin/iam/members" className="iam-btn iam-btn-secondary iam-btn-sm">
          <ArrowLeft size={14} aria-hidden />
          <span>Back to Identity Directory</span>
        </Link>
        <IamPermissionDenied area="Member Access Detail" />
      </div>
    );
  }

  return (
    <div className="iam-stack">
      <div className="iam-between">
        <Link href="/admin/iam/members" className="iam-btn iam-btn-secondary iam-btn-sm">
          <ArrowLeft size={14} aria-hidden />
          <span>Back to Identity Directory</span>
        </Link>
        {detail ? (
          <div className="iam-row">
            <IamPill tone="navy">{detail.role}</IamPill>
            <IamPill tone={statusTone(detail.status)}>{detail.status}</IamPill>
            {selfTarget ? <IamPill tone="gold">Your Own Account</IamPill> : null}
          </div>
        ) : null}
      </div>

      <IamErrorNotice error={error} onRetry={() => void load()} />
      {notice ? <IamBanner tone="success">{notice}</IamBanner> : null}

      {selfTarget ? (
        <IamBanner tone="warn" title="Self-modification blocked">
          Separation of duties prevents changing your own role, status, or campus scope. Ask
          another authorized principal or super admin to perform account changes for you.
        </IamBanner>
      ) : null}

      {!detail ? (
        <div className="iam-empty">{loading ? "Loading membership detail…" : "Membership not found."}</div>
      ) : (
        <>
          <section className="iam-card" aria-labelledby="iam-member-summary">
            <div className="iam-card-head">
              <div>
                <h2 id="iam-member-summary" className="iam-card-title">
                  {detail.person?.name ?? `Member ${detail.membership_id.slice(0, 8)}`}
                </h2>
                <p className="iam-card-sub">
                  Membership <span className="iam-mono">{detail.membership_id}</span> · User{" "}
                  <span className="iam-mono">{detail.user_id}</span> · Last active:{" "}
                  {formatIamDate(detail.last_active_at)}
                </p>
              </div>
              {effective?.current.mfa_required ? (
                <IamPill tone="amber">MFA Required</IamPill>
              ) : (
                <IamPill tone="neutral">MFA Optional</IamPill>
              )}
            </div>

            {effective?.explain?.length ? (
              <div className="iam-stack">
                <div className="iam-label">Authoritative Effective Access Explanation</div>
                <ul className="iam-muted">
                  {effective.explain.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <div className="iam-grid-2">
            {/* Lifecycle status */}
            <section className="iam-card" aria-labelledby="iam-status-heading">
              <h3 id="iam-status-heading" className="iam-card-title">
                Account Status Lifecycle
              </h3>
              <p className="iam-card-sub">
                Suspend, reactivate, terminate, or reinstate membership via{" "}
                <span className="iam-mono">POST /status</span>.
              </p>
              <form
                className="iam-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runMutation(
                    () => iamApi.setStatus(membershipId, { action: statusAction, reason: statusReason.trim() }),
                    `Status action "${statusAction}" applied.`,
                  );
                }}
              >
                <div className="iam-field">
                  <label className="iam-label" htmlFor="iam-st-action">
                    Action
                  </label>
                  <select
                    id="iam-st-action"
                    className="iam-select"
                    value={statusAction}
                    onChange={(e) => setStatusAction(e.target.value as StatusAction)}
                    disabled={selfTarget || busy}
                  >
                    {STATUS_ACTIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="iam-field">
                  <label className="iam-label" htmlFor="iam-st-reason">
                    Audit reason (min 3 chars)
                  </label>
                  <input
                    id="iam-st-reason"
                    className="iam-input"
                    required
                    minLength={3}
                    value={statusReason}
                    onChange={(e) => setStatusReason(e.target.value)}
                    placeholder="Document reason for audit log"
                    disabled={selfTarget || busy}
                  />
                </div>
                <div>
                  <button
                    type="submit"
                    className="iam-btn iam-btn-danger"
                    disabled={selfTarget || busy || statusReason.trim().length < 3}
                  >
                    <ShieldAlert size={14} aria-hidden />
                    <span>Apply status change</span>
                  </button>
                </div>
              </form>
            </section>

            {/* Primary role */}
            <section className="iam-card" aria-labelledby="iam-role-heading">
              <h3 id="iam-role-heading" className="iam-card-title">
                Primary Role &amp; Designation
              </h3>
              <p className="iam-card-sub">
                Uses optimistic concurrency (<span className="iam-mono">expected_role</span>) via{" "}
                <span className="iam-mono">PUT /role</span>.
              </p>
              <form
                className="iam-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runMutation(
                    () =>
                      iamApi.setRole(membershipId, {
                        role: newRole,
                        designation: newDesignation.trim() || null,
                        reason: roleReason.trim(),
                        expected_role: detail.role,
                      }),
                    `Primary role updated to ${newRole}.`,
                  );
                }}
              >
                <div className="iam-form-grid">
                  <div className="iam-field">
                    <label className="iam-label" htmlFor="iam-new-role">
                      Managed role
                    </label>
                    <select
                      id="iam-new-role"
                      className="iam-select"
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value as ManagedRole)}
                      disabled={selfTarget || busy}
                    >
                      {MANAGED_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="iam-field">
                    <label className="iam-label" htmlFor="iam-new-desig">
                      Designation (optional)
                    </label>
                    <input
                      id="iam-new-desig"
                      className="iam-input"
                      value={newDesignation}
                      onChange={(e) => setNewDesignation(e.target.value)}
                      placeholder="e.g. vice_principal"
                      disabled={selfTarget || busy}
                    />
                  </div>
                </div>
                <div className="iam-field">
                  <label className="iam-label" htmlFor="iam-role-reason">
                    Audit reason (min 3 chars)
                  </label>
                  <input
                    id="iam-role-reason"
                    className="iam-input"
                    required
                    minLength={3}
                    value={roleReason}
                    onChange={(e) => setRoleReason(e.target.value)}
                    placeholder="Reason for role change"
                    disabled={selfTarget || busy}
                  />
                </div>
                <div>
                  <button
                    type="submit"
                    className="iam-btn iam-btn-primary"
                    disabled={selfTarget || busy || roleReason.trim().length < 3}
                  >
                    Save role &amp; designation
                  </button>
                </div>
              </form>
            </section>

            {/* Extra roles */}
            <section className="iam-card" aria-labelledby="iam-extra-heading">
              <h3 id="iam-extra-heading" className="iam-card-title">
                Secondary / Extra Roles
              </h3>
              <div className="iam-row">
                {detail.extra_roles?.length ? (
                  detail.extra_roles.map((er) => (
                    <span key={er.role} className="iam-row">
                      <IamPill tone="blue">
                        {er.role}
                        {er.ends_at ? ` (ends ${formatIamDate(er.ends_at)})` : ""}
                      </IamPill>
                      {!selfTarget && (EXTRA_ROLES as readonly string[]).includes(er.role) ? (
                        <button
                          type="button"
                          className="iam-btn iam-btn-danger iam-btn-sm"
                          disabled={busy}
                          onClick={() =>
                            void runMutation(
                              () =>
                                iamApi.removeExtraRole(membershipId, {
                                  role: er.role as ExtraRole,
                                  reason: extraReason.trim() || "Removed from IAM member console",
                                }),
                              `Extra role "${er.role}" removed.`,
                            )
                          }
                        >
                          Remove
                        </button>
                      ) : null}
                    </span>
                  ))
                ) : (
                  <span className="iam-muted">No extra roles assigned.</span>
                )}
              </div>
              <form
                className="iam-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runMutation(
                    () =>
                      iamApi.addExtraRole(membershipId, {
                        role: extraRole,
                        ends_at: extraEndsAt ? new Date(extraEndsAt).toISOString() : null,
                        reason: extraReason.trim(),
                      }),
                    `Extra role "${extraRole}" granted.`,
                  );
                }}
              >
                <div className="iam-form-grid">
                  <div className="iam-field">
                    <label className="iam-label" htmlFor="iam-er-select">
                      Extra role
                    </label>
                    <select
                      id="iam-er-select"
                      className="iam-select"
                      value={extraRole}
                      onChange={(e) => setExtraRole(e.target.value as ExtraRole)}
                      disabled={selfTarget || busy}
                    >
                      {EXTRA_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="iam-field">
                    <label className="iam-label" htmlFor="iam-er-ends">
                      Ends at (optional)
                    </label>
                    <input
                      id="iam-er-ends"
                      type="date"
                      className="iam-input"
                      value={extraEndsAt}
                      onChange={(e) => setExtraEndsAt(e.target.value)}
                      disabled={selfTarget || busy}
                    />
                  </div>
                </div>
                <div className="iam-field">
                  <label className="iam-label" htmlFor="iam-er-reason">
                    Audit reason (min 3 chars)
                  </label>
                  <input
                    id="iam-er-reason"
                    className="iam-input"
                    required
                    minLength={3}
                    value={extraReason}
                    onChange={(e) => setExtraReason(e.target.value)}
                    placeholder="Reason for extra role change"
                    disabled={selfTarget || busy}
                  />
                </div>
                <div>
                  <button
                    type="submit"
                    className="iam-btn iam-btn-secondary"
                    disabled={selfTarget || busy || extraReason.trim().length < 3}
                  >
                    Add extra role
                  </button>
                </div>
              </form>
            </section>

            {/* Campus scope */}
            <section className="iam-card" aria-labelledby="iam-scope-heading">
              <h3 id="iam-scope-heading" className="iam-card-title">
                Campus Scope Assignments
              </h3>
              <div className="iam-stack">
                {detail.campuses?.length ? (
                  detail.campuses.map((c) => (
                    <div key={c.campus_id} className="iam-between">
                      <div>
                        <strong>{c.campus_name ?? c.campus_id}</strong>{" "}
                        {c.designation ? <IamPill tone="neutral">{c.designation}</IamPill> : null}
                      </div>
                      {!selfTarget ? (
                        <button
                          type="button"
                          className="iam-btn iam-btn-danger iam-btn-sm"
                          disabled={busy}
                          onClick={() =>
                            void runMutation(
                              () =>
                                iamApi.clearScope(membershipId, {
                                  campus_id: c.campus_id,
                                  reason: scopeReason.trim() || "Cleared from IAM member console",
                                }),
                              "Campus scope removed.",
                            )
                          }
                        >
                          Remove scope
                        </button>
                      ) : null}
                    </div>
                  ))
                ) : (
                  <span className="iam-muted">No explicit campus scopes assigned.</span>
                )}
              </div>
              <form
                className="iam-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runMutation(
                    () =>
                      iamApi.setScope(membershipId, {
                        campus_id: scopeCampusId.trim() || null,
                        designation: scopeDesignation.trim() || null,
                        reason: scopeReason.trim(),
                      }),
                    "Campus scope updated.",
                  );
                }}
              >
                <div className="iam-form-grid">
                  <div className="iam-field">
                    <label className="iam-label" htmlFor="iam-sc-id">
                      Campus UUID (blank = school-wide)
                    </label>
                    <input
                      id="iam-sc-id"
                      className="iam-input iam-mono"
                      value={scopeCampusId}
                      onChange={(e) => setScopeCampusId(e.target.value)}
                      placeholder="UUID or leave blank"
                      disabled={selfTarget || busy}
                    />
                  </div>
                  <div className="iam-field">
                    <label className="iam-label" htmlFor="iam-sc-desig">
                      Campus designation
                    </label>
                    <input
                      id="iam-sc-desig"
                      className="iam-input"
                      value={scopeDesignation}
                      onChange={(e) => setScopeDesignation(e.target.value)}
                      placeholder="Optional"
                      disabled={selfTarget || busy}
                    />
                  </div>
                </div>
                <div className="iam-field">
                  <label className="iam-label" htmlFor="iam-sc-reason">
                    Audit reason (min 3 chars)
                  </label>
                  <input
                    id="iam-sc-reason"
                    className="iam-input"
                    required
                    minLength={3}
                    value={scopeReason}
                    onChange={(e) => setScopeReason(e.target.value)}
                    placeholder="Reason for campus scope change"
                    disabled={selfTarget || busy}
                  />
                </div>
                <div>
                  <button
                    type="submit"
                    className="iam-btn iam-btn-secondary"
                    disabled={selfTarget || busy || scopeReason.trim().length < 3}
                  >
                    Assign / update campus scope
                  </button>
                </div>
              </form>
            </section>
          </div>

          <section className="iam-card" aria-labelledby="iam-history-heading">
            <h3 id="iam-history-heading" className="iam-card-title">
              Immutable Access History
            </h3>
            {detail.history?.length ? (
              <div className="iam-table-wrap">
                <table className="iam-table">
                  <thead>
                    <tr>
                      <th>Timestamp</th>
                      <th>Action</th>
                      <th>Actor Role</th>
                      <th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.history.map((ev, idx) => (
                      <tr key={ev.id ?? idx}>
                        <td>{formatIamDateTime(ev.created_at)}</td>
                        <td className="iam-mono">{ev.action}</td>
                        <td>{ev.actor_role ?? "—"}</td>
                        <td>{ev.reason ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="iam-empty">No IAM history events recorded for this membership yet.</div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
