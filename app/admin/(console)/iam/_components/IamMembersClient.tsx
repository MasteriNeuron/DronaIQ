"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import {
  iamApi,
  IamApiError,
  MANAGED_ROLES,
  MEMBER_STATUSES,
  type IamMemberSummary,
} from "../_lib/api";
import {
  formatIamDate,
  IamErrorNotice,
  IamPermissionDenied,
  IamPill,
  statusTone,
} from "./IamUI";

const PAGE_SIZE = 25;

export function IamMembersClient({ actorUserId }: { actorUserId: string }) {
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [campusId, setCampusId] = useState("");
  const [inactiveDays, setInactiveDays] = useState("");
  const [offset, setOffset] = useState(0);

  const [items, setItems] = useState<IamMemberSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDenied(false);
    try {
      const parsedDays = inactiveDays.trim() ? Number(inactiveDays) : undefined;
      const res = await iamApi.listMembers({
        q: q.trim() || undefined,
        role: role || undefined,
        status: status || undefined,
        campus_id: campusId.trim() || undefined,
        inactive_days: parsedDays && Number.isFinite(parsedDays) ? parsedDays : undefined,
        limit: PAGE_SIZE,
        offset,
      });
      setItems(res.items ?? []);
      setTotal(res.total ?? 0);
    } catch (err) {
      if (err instanceof IamApiError && err.status === 403) {
        setDenied(true);
      } else {
        setError(err);
      }
    } finally {
      setLoading(false);
    }
  }, [q, role, status, campusId, inactiveDays, offset]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  function onFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setOffset(0);
    void load();
  }

  return (
    <div className="iam-stack">
      <section className="iam-card" aria-labelledby="iam-dir-heading">
        <div className="iam-card-head">
          <div>
            <h2 id="iam-dir-heading" className="iam-card-title">
              School Identity Directory
            </h2>
            <p className="iam-card-sub">
              Search and inspect memberships scoped by your backend authorization. Passwords,
              tokens, and OTP secrets are never exposed.
            </p>
          </div>
          <IamPill tone="navy">{total} total</IamPill>
        </div>

        <form className="iam-form-grid" onSubmit={onFilterSubmit}>
          <div className="iam-field">
            <label className="iam-label" htmlFor="iam-q">
              Name or code
            </label>
            <input
              id="iam-q"
              className="iam-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search person or staff code"
            />
          </div>
          <div className="iam-field">
            <label className="iam-label" htmlFor="iam-role">
              Base role
            </label>
            <select
              id="iam-role"
              className="iam-select"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">All roles</option>
              {MANAGED_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              <option value="trustee">trustee</option>
              <option value="super_admin">super_admin</option>
            </select>
          </div>
          <div className="iam-field">
            <label className="iam-label" htmlFor="iam-status">
              Status
            </label>
            <select
              id="iam-status"
              className="iam-select"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">All statuses</option>
              {MEMBER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="iam-field">
            <label className="iam-label" htmlFor="iam-campus">
              Campus UUID (optional)
            </label>
            <input
              id="iam-campus"
              className="iam-input iam-mono"
              value={campusId}
              onChange={(e) => setCampusId(e.target.value)}
              placeholder="Filter by campus ID"
            />
          </div>
          <div className="iam-field">
            <label className="iam-label" htmlFor="iam-inactive">
              Inactive &ge; days
            </label>
            <input
              id="iam-inactive"
              type="number"
              min={1}
              max={730}
              className="iam-input"
              value={inactiveDays}
              onChange={(e) => setInactiveDays(e.target.value)}
              placeholder="e.g. 90"
            />
          </div>
          <div className="iam-field">
            <button type="submit" className="iam-btn iam-btn-primary" disabled={loading}>
              <Search size={14} aria-hidden />
              <span>Apply filters</span>
            </button>
          </div>
        </form>
      </section>

      <IamErrorNotice error={error} onRetry={() => void load()} />

      {denied ? (
        <IamPermissionDenied area="Identity Directory" />
      ) : (
        <section className="iam-card" aria-label="Identity directory results">
          {items.length === 0 ? (
            <div className="iam-empty">
              {loading
                ? "Loading school identities…"
                : "No memberships matched the current filters in your authorized scope."}
            </div>
          ) : (
            <div className="iam-table-wrap">
              <table className="iam-table">
                <thead>
                  <tr>
                    <th>Identity</th>
                    <th>Base Role &amp; Designation</th>
                    <th>Extra Roles</th>
                    <th>Campus Scope</th>
                    <th>Status</th>
                    <th>Grants</th>
                    <th>Last Active</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((m) => {
                    const isSelf = m.user_id === actorUserId;
                    return (
                      <tr key={m.membership_id}>
                        <td>
                          <div>
                            <strong>{m.person?.name ?? `User ${m.user_id.slice(0, 8)}`}</strong>{" "}
                            {isSelf ? <IamPill tone="gold">You</IamPill> : null}
                          </div>
                          <div className="iam-muted iam-mono">
                            {m.person?.code ? `${m.person.code} · ` : ""}
                            {m.membership_id.slice(0, 8)}…
                          </div>
                        </td>
                        <td>
                          <div className="iam-row">
                            <IamPill tone="navy">{m.role}</IamPill>
                            {m.designation ? <IamPill tone="neutral">{m.designation}</IamPill> : null}
                          </div>
                        </td>
                        <td>
                          {m.extra_roles?.length ? (
                            <div className="iam-row">
                              {m.extra_roles.map((er) => (
                                <IamPill key={er.role} tone="blue">
                                  {er.role}
                                </IamPill>
                              ))}
                            </div>
                          ) : (
                            <span className="iam-muted">—</span>
                          )}
                        </td>
                        <td>
                          {m.campuses?.length ? (
                            <div className="iam-row">
                              {m.campuses.map((c) => (
                                <IamPill key={c.campus_id} tone="neutral">
                                  {c.campus_name ?? c.campus_id.slice(0, 8)}
                                </IamPill>
                              ))}
                            </div>
                          ) : (
                            <span className="iam-muted">School-wide / unset</span>
                          )}
                        </td>
                        <td>
                          <IamPill tone={statusTone(m.status)}>{m.status}</IamPill>
                        </td>
                        <td>{m.active_grants ?? 0}</td>
                        <td>{formatIamDate(m.last_active_at)}</td>
                        <td>
                          <Link
                            href={`/admin/iam/members/${encodeURIComponent(m.membership_id)}`}
                            className="iam-btn iam-btn-secondary iam-btn-sm"
                          >
                            Manage
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="iam-between">
            <span className="iam-muted">
              Showing {items.length === 0 ? 0 : offset + 1}–{offset + items.length} of {total}
            </span>
            <div className="iam-row">
              <button
                type="button"
                className="iam-btn iam-btn-secondary iam-btn-sm"
                disabled={offset === 0 || loading}
                onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
              >
                Previous
              </button>
              <button
                type="button"
                className="iam-btn iam-btn-secondary iam-btn-sm"
                disabled={offset + PAGE_SIZE >= total || loading}
                onClick={() => setOffset((o) => o + PAGE_SIZE)}
              >
                Next
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
