"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PERMISSIONS, RBAC_MATRIX, ROLES, type Role } from "@/lib/auth/rbac";
import { iamApi, IamApiError, type IamGrantRow } from "../_lib/api";
import {
  formatIamDateTime,
  IamBanner,
  IamErrorNotice,
  IamPermissionDenied,
  IamPill,
} from "./IamUI";

export function IamRolesGrantsClient({ actorUserId }: { actorUserId: string }) {
  const [selectedRole, setSelectedRole] = useState<Role>("principal");
  const [permQuery, setPermQuery] = useState("");

  const [grants, setGrants] = useState<IamGrantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // New grant form
  const [membershipId, setMembershipId] = useState("");
  const [permission, setPermission] = useState<string>(PERMISSIONS[0]);
  const [days, setDays] = useState("7");
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDenied(false);
    try {
      const list = await iamApi.listGrants();
      setGrants(Array.isArray(list) ? list : []);
    } catch (err) {
      if (err instanceof IamApiError && err.status === 403) {
        setDenied(true);
      } else {
        setError(err);
      }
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

  const rolePerms = useMemo(() => {
    const all = RBAC_MATRIX[selectedRole] ?? [];
    const needle = permQuery.trim().toLowerCase();
    return needle ? all.filter((p) => p.toLowerCase().includes(needle)) : all;
  }, [selectedRole, permQuery]);

  async function onCreateGrant(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await iamApi.createGrant({
        membership_id: membershipId.trim(),
        permission,
        days: Number(days),
        reason: reason.trim(),
      });
      setNotice(`Temporary grant "${permission}" issued for ${days} days.`);
      setMembershipId("");
      setReason("");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function onRevoke(grantId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await iamApi.revokeGrant(grantId, { reason: "Revoked via IAM Roles & Grants console" });
      setNotice("Temporary grant revoked.");
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="iam-stack">
      <IamBanner tone="info" title="Single authoritative RBAC engine">
        Role definitions below reflect the live server catalogue in{" "}
        <span className="iam-mono">lib/auth/rbac.ts</span>. Temporary grants extend a member&apos;s
        capabilities within policy caps (1–90 days) without creating a second RBAC engine.
      </IamBanner>

      <section className="iam-card" aria-labelledby="iam-rbac-heading">
        <div className="iam-card-head">
          <div>
            <h2 id="iam-rbac-heading" className="iam-card-title">
              Authoritative Role &amp; Permission Catalogue
            </h2>
            <p className="iam-card-sub">
              Inspect verified permissions granted to each school role ({PERMISSIONS.length} total
              permissions registered).
            </p>
          </div>
          <IamPill tone="navy">{rolePerms.length} shown</IamPill>
        </div>

        <div className="iam-form-grid">
          <div className="iam-field">
            <label className="iam-label" htmlFor="iam-cat-role">
              Inspect role
            </label>
            <select
              id="iam-cat-role"
              className="iam-select"
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value as Role)}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r} ({RBAC_MATRIX[r].length} permissions)
                </option>
              ))}
            </select>
          </div>
          <div className="iam-field">
            <label className="iam-label" htmlFor="iam-cat-q">
              Filter permissions
            </label>
            <input
              id="iam-cat-q"
              className="iam-input"
              value={permQuery}
              onChange={(e) => setPermQuery(e.target.value)}
              placeholder="e.g. finance:, exams:, console:"
            />
          </div>
        </div>

        <div className="iam-row">
          {rolePerms.length ? (
            rolePerms.map((p) => (
              <IamPill key={p} tone="neutral">
                <span className="iam-mono">{p}</span>
              </IamPill>
            ))
          ) : (
            <span className="iam-muted">No permissions match that filter for {selectedRole}.</span>
          )}
        </div>
      </section>

      <IamErrorNotice error={error} onRetry={() => void load()} />
      {notice ? <IamBanner tone="success">{notice}</IamBanner> : null}

      {denied ? (
        <IamPermissionDenied area="Temporary Permission Grants" />
      ) : (
        <div className="iam-grid-2">
          <section className="iam-card" aria-labelledby="iam-grant-new">
            <h2 id="iam-grant-new" className="iam-card-title">
              Issue Time-Boxed Permission Grant
            </h2>
            <p className="iam-card-sub">
              Backend enforces policy <span className="iam-mono">max_grant_days</span>, role rank,
              and blocks self-grants.
            </p>
            <form className="iam-stack" onSubmit={onCreateGrant}>
              <div className="iam-field">
                <label className="iam-label" htmlFor="iam-g-mid">
                  Target membership UUID
                </label>
                <input
                  id="iam-g-mid"
                  className="iam-input iam-mono"
                  required
                  value={membershipId}
                  onChange={(e) => setMembershipId(e.target.value)}
                  placeholder="UUID from Identity Directory"
                />
              </div>
              <div className="iam-form-grid">
                <div className="iam-field">
                  <label className="iam-label" htmlFor="iam-g-perm">
                    Permission
                  </label>
                  <select
                    id="iam-g-perm"
                    className="iam-select"
                    value={permission}
                    onChange={(e) => setPermission(e.target.value)}
                  >
                    {PERMISSIONS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="iam-field">
                  <label className="iam-label" htmlFor="iam-g-days">
                    Duration (1–90 days)
                  </label>
                  <input
                    id="iam-g-days"
                    type="number"
                    min={1}
                    max={90}
                    required
                    className="iam-input"
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                  />
                </div>
              </div>
              <div className="iam-field">
                <label className="iam-label" htmlFor="iam-g-reason">
                  Audit justification (min 3 chars)
                </label>
                <input
                  id="iam-g-reason"
                  className="iam-input"
                  required
                  minLength={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Document business need"
                />
              </div>
              <div>
                <button type="submit" className="iam-btn iam-btn-primary" disabled={busy}>
                  Issue temporary grant
                </button>
              </div>
            </form>
          </section>

          <section className="iam-card" aria-labelledby="iam-grant-list">
            <div className="iam-card-head">
              <div>
                <h2 id="iam-grant-list" className="iam-card-title">
                  Active &amp; Recent Temporary Grants
                </h2>
                <p className="iam-card-sub">
                  Actor: <span className="iam-mono">{actorUserId.slice(0, 8)}…</span>
                </p>
              </div>
              <IamPill tone="teal">{grants.length} grants</IamPill>
            </div>
            {grants.length === 0 ? (
              <div className="iam-empty">
                {loading ? "Loading grants…" : "No temporary grants recorded."}
              </div>
            ) : (
              <div className="iam-table-wrap">
                <table className="iam-table">
                  <thead>
                    <tr>
                      <th>Permission</th>
                      <th>Membership</th>
                      <th>Expires</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grants.map((g) => (
                      <tr key={g.id}>
                        <td>
                          <div className="iam-mono">{g.permission}</div>
                          {g.reason ? <div className="iam-muted">{g.reason}</div> : null}
                        </td>
                        <td className="iam-mono">{g.membership_id.slice(0, 8)}…</td>
                        <td>{formatIamDateTime(g.expires_at)}</td>
                        <td>
                          {g.revoked_at ? (
                            <IamPill tone="neutral">Revoked</IamPill>
                          ) : (
                            <button
                              type="button"
                              className="iam-btn iam-btn-danger iam-btn-sm"
                              disabled={busy}
                              onClick={() => void onRevoke(g.id)}
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
