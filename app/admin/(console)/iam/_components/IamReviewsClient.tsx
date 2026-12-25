"use client";

import { useCallback, useEffect, useState } from "react";
import { iamApi, IamApiError, type IamReviewSummary } from "../_lib/api";
import {
  formatIamDateTime,
  IamBanner,
  IamErrorNotice,
  IamPermissionDenied,
  IamPill,
  statusTone,
} from "./IamUI";

export function IamReviewsClient({ actorUserId }: { actorUserId: string }) {
  const [reviews, setReviews] = useState<IamReviewSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<IamReviewSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [newTitle, setNewTitle] = useState("");
  const [itemNotes, setItemNotes] = useState<Record<string, string>>({});

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDenied(false);
    try {
      const list = await iamApi.listReviews();
      const arr = Array.isArray(list) ? list : [];
      setReviews(arr);
      setSelectedId((prev) => prev ?? arr[0]?.id ?? null);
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

  const loadDetail = useCallback(async (id: string) => {
    try {
      const d = await iamApi.getReview(id);
      setDetail(d);
    } catch (err) {
      setError(err);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadList();
    });
    return () => {
      active = false;
    };
  }, [loadList]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (selectedId) {
        void loadDetail(selectedId);
      } else {
        setDetail(null);
      }
    });
    return () => {
      active = false;
    };
  }, [selectedId, loadDetail]);

  async function onStartReview(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await iamApi.startReview({ title: newTitle.trim() });
      setNewTitle("");
      setNotice(`Access review "${created.title}" started.`);
      await loadList();
      setSelectedId(created.id);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function onDecideItem(itemId: string, decision: "keep" | "suspend") {
    if (!detail) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await iamApi.decideReviewItem(detail.id, itemId, {
        decision,
        note: itemNotes[itemId]?.trim() || null,
      });
      setNotice(`Item marked "${decision}".`);
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function onCloseReview() {
    if (!detail) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await iamApi.closeReview(detail.id);
      setNotice("Access review campaign closed.");
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (denied) {
    return <IamPermissionDenied area="Periodic Access Reviews" />;
  }

  const items = detail?.items ?? [];
  const decidedCount = items.filter((i) => i.decision !== null).length;
  const totalCount = items.length;

  return (
    <div className="iam-stack">
      <IamBanner tone="info" title="Independent attestation guarantee">
        Review snapshots automatically exclude the reviewer&apos;s own account (User{" "}
        <span className="iam-mono">{actorUserId.slice(0, 8)}…</span>). Every member must be
        attested before the review can be closed.
      </IamBanner>

      <IamErrorNotice error={error} onRetry={() => void loadList()} />
      {notice ? <IamBanner tone="success">{notice}</IamBanner> : null}

      <section className="iam-card" aria-labelledby="iam-rev-new">
        <h2 id="iam-rev-new" className="iam-card-title">
          Start New Access Review Campaign
        </h2>
        <form className="iam-form-grid" onSubmit={onStartReview}>
          <div className="iam-field iam-field-full">
            <label className="iam-label" htmlFor="iam-rev-title">
              Campaign title
            </label>
            <input
              id="iam-rev-title"
              className="iam-input"
              required
              minLength={3}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Term 1 2026 Staff & Leadership Access Attestation"
            />
          </div>
          <div className="iam-field">
            <button type="submit" className="iam-btn iam-btn-primary" disabled={busy}>
              Start review snapshot
            </button>
          </div>
        </form>
      </section>

      <div className="iam-grid-2">
        <section className="iam-card" aria-labelledby="iam-rev-list">
          <h2 id="iam-rev-list" className="iam-card-title">
            Review Campaigns ({reviews.length})
          </h2>
          {reviews.length === 0 ? (
            <div className="iam-empty">
              {loading ? "Loading review campaigns…" : "No access review campaigns yet."}
            </div>
          ) : (
            <div className="iam-stack">
              {reviews.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="iam-link-card"
                  onClick={() => setSelectedId(r.id)}
                >
                  <div className="iam-between">
                    <span className="iam-link-card-title">{r.title}</span>
                    <IamPill tone={statusTone(r.status)}>{r.status}</IamPill>
                  </div>
                  <span className="iam-link-card-desc">
                    Created {formatIamDateTime(r.created_at)}
                    {r.total_items != null ? ` · ${r.decided_items ?? 0}/${r.total_items} decided` : ""}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="iam-card" aria-labelledby="iam-rev-detail">
          <div className="iam-card-head">
            <div>
              <h2 id="iam-rev-detail" className="iam-card-title">
                {detail ? detail.title : "Select a Review Campaign"}
              </h2>
              {detail ? (
                <p className="iam-card-sub">
                  Progress: {decidedCount} of {totalCount} accounts attested
                </p>
              ) : null}
            </div>
            {detail && detail.status === "open" ? (
              <button
                type="button"
                className="iam-btn iam-btn-gold iam-btn-sm"
                disabled={busy || (totalCount > 0 && decidedCount < totalCount)}
                onClick={() => void onCloseReview()}
              >
                Close review
              </button>
            ) : detail ? (
              <IamPill tone={statusTone(detail.status)}>{detail.status}</IamPill>
            ) : null}
          </div>

          {detail && totalCount > 0 ? (
            <progress
              className="iam-progress"
              value={decidedCount}
              max={totalCount}
              aria-label={`Attestation progress: ${decidedCount} of ${totalCount}`}
            />
          ) : null}

          {!detail ? (
            <div className="iam-empty">Choose a campaign on the left to inspect snapshot items.</div>
          ) : items.length === 0 ? (
            <div className="iam-empty">No review items in this campaign snapshot.</div>
          ) : (
            <div className="iam-table-wrap">
              <table className="iam-table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Role</th>
                    <th>Decision</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div>
                          <strong>{item.person_name ?? item.membership_id.slice(0, 8)}</strong>
                        </div>
                        <div className="iam-muted iam-mono">{item.membership_id.slice(0, 8)}…</div>
                      </td>
                      <td>
                        <IamPill tone="navy">{item.role ?? "member"}</IamPill>
                      </td>
                      <td>
                        {item.decision ? (
                          <IamPill tone={statusTone(item.decision)}>{item.decision}</IamPill>
                        ) : (
                          <IamPill tone="amber">Pending</IamPill>
                        )}
                      </td>
                      <td>
                        {detail.status === "open" ? (
                          <div className="iam-stack">
                            <input
                              aria-label={`Attestation note for ${item.membership_id}`}
                              className="iam-input"
                              value={itemNotes[item.id] ?? item.note ?? ""}
                              onChange={(e) =>
                                setItemNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                              }
                              placeholder="Optional note"
                            />
                            <div className="iam-row">
                              <button
                                type="button"
                                className="iam-btn iam-btn-secondary iam-btn-sm"
                                disabled={busy}
                                onClick={() => void onDecideItem(item.id, "keep")}
                              >
                                Keep
                              </button>
                              <button
                                type="button"
                                className="iam-btn iam-btn-danger iam-btn-sm"
                                disabled={busy}
                                onClick={() => void onDecideItem(item.id, "suspend")}
                              >
                                Suspend
                              </button>
                            </div>
                          </div>
                        ) : (
                          <span className="iam-muted">{item.note ?? "Closed"}</span>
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
    </div>
  );
}
