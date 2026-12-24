"use client";

import { useCallback, useEffect, useState } from "react";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/HelpdeskUI";
import {
  HdkApiError,
  deriveHdkCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  hdkApi,
  type HdkArticle,
  type HdkCategory,
  type HdkMyDuties,
} from "../_lib/api";

export default function KnowledgeBasePage() {
  const [me, setMe] = useState<HdkMyDuties | null>(null);
  const [categories, setCategories] = useState<HdkCategory[]>([]);
  const [articles, setArticles] = useState<HdkArticle[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedArticle, setSelectedArticle] = useState<HdkArticle | null>(null);
  const [stats, setStats] = useState<{ useful: number; not_useful: number; total: number } | null>(null);

  // Filters
  const [searchQ, setSearchQ] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // Create article form
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [kind, setKind] = useState<"faq" | "guide" | "troubleshooting">("troubleshooting");
  const [audience, setAudience] = useState<"requester" | "staff">("requester");
  const [categoryId, setCategoryId] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");

  // Review / archive / doc / feedback inputs
  const [reviewNote, setReviewNote] = useState("");
  const [archiveReason, setArchiveReason] = useState("");
  const [docId, setDocId] = useState("");
  const [fbComment, setFbComment] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myRes, cRes, aRes] = await Promise.all([
        hdkApi.myDuties(),
        hdkApi.categories().catch(() => []),
        hdkApi.articles({
          q: searchQ.trim() || undefined,
          kind: (kindFilter || undefined) as HdkArticle["kind"] | undefined,
          status: (statusFilter || undefined) as HdkArticle["status"] | undefined,
        }),
      ]);
      setMe(myRes);
      setCategories(cRes);
      setArticles(aRes);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Failed to load knowledge base.");
    } finally {
      setLoading(false);
    }
  }, [searchQ, kindFilter, statusFilter]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const [art, st] = await Promise.all([
        hdkApi.article(id),
        hdkApi.articleStats(id).catch(() => null),
      ]);
      setSelectedArticle(art);
      setStats(st);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Unable to load article.");
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadList();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadList]);

  useEffect(() => {
    if (!selectedId) return;
    const t = window.setTimeout(() => {
      void loadDetail(selectedId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, loadDetail]);

  const caps = deriveHdkCapabilities(me);

  async function runOp(msg: string, fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(msg);
      await loadList();
      if (selectedId) await loadDetail(selectedId);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hdk-stack">
      <PageHero
        title="Knowledge Base & Two-Person Publication"
        subtitle="Author FAQs, guides, and troubleshooting articles. Requester-visible articles are strictly separated from confidential Staff-only operational guides. Publication enforces two-person maker-checker review: the author cannot publish their own article."
        actions={
          caps.canWriteArticles ? (
            <button type="button" className="hdk-btn hdk-btn-primary" onClick={() => setShowCreate((v) => !v)}>
              {showCreate ? "Close Editor" : "+ New Article"}
            </button>
          ) : null
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      {showCreate && caps.canWriteArticles ? (
        <GlassCard title="Create Draft Article">
          <form
            className="hdk-form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              const tags = tagsRaw
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
              void runOp("Draft article created.", async () => {
                const created = await hdkApi.createArticle({
                  title: title.trim(),
                  body: body.trim(),
                  kind,
                  audience,
                  category_id: categoryId || undefined,
                  tags: tags.length > 0 ? tags : undefined,
                });
                setTitle("");
                setBody("");
                setTagsRaw("");
                setShowCreate(false);
                setSelectedId(created.id);
              });
            }}
          >
            <label className="hdk-field hdk-field-full">
              Title *
              <input className="hdk-input" required minLength={3} value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="hdk-field">
              Kind
              <select className="hdk-select" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                <option value="troubleshooting">Troubleshooting</option>
                <option value="guide">Guide</option>
                <option value="faq">FAQ</option>
              </select>
            </label>
            <label className="hdk-field">
              Audience Separation *
              <select className="hdk-select" value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}>
                <option value="requester">Requester-Visible (Portal)</option>
                <option value="staff">Staff Only (Internal Operational)</option>
              </select>
            </label>
            <label className="hdk-field">
              Category
              <select className="hdk-select" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">General</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="hdk-field">
              Tags (comma-separated, max 8)
              <input className="hdk-input" value={tagsRaw} onChange={(e) => setTagsRaw(e.target.value)} placeholder="wifi, projector, login" />
            </label>
            <label className="hdk-field hdk-field-full">
              Article Body *
              <textarea className="hdk-textarea" rows={5} required value={body} onChange={(e) => setBody(e.target.value)} />
            </label>
            <div className="hdk-field-full">
              <button type="submit" className="hdk-btn hdk-btn-primary" disabled={busy}>
                Save Draft
              </button>
            </div>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard title="Filter Knowledge Base">
        <div className="hdk-form-grid">
          <input className="hdk-input" placeholder="Keyword search…" value={searchQ} onChange={(e) => setSearchQ(e.target.value)} />
          <select className="hdk-select" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
            <option value="">All Kinds</option>
            <option value="faq">FAQ</option>
            <option value="guide">Guide</option>
            <option value="troubleshooting">Troubleshooting</option>
          </select>
          <select className="hdk-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="published">Published</option>
            <option value="in_review">In Review</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </select>
        </div>
      </GlassCard>

      <div className="hdk-split-wide">
        <GlassCard title={`Articles (${articles.length})`}>
          {articles.length > 0 ? (
            <div className="hdk-table-wrap">
              <table className="hdk-table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Kind</th>
                    <th>Audience</th>
                    <th>Status</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {articles.map((a) => (
                    <tr
                      key={a.id}
                      style={{ cursor: "pointer", background: selectedId === a.id ? "rgba(210, 166, 74, 0.1)" : undefined }}
                      onClick={() => setSelectedId(a.id)}
                    >
                      <td>
                        <strong>{a.title}</strong>
                      </td>
                      <td>{formatLabel(a.kind)}</td>
                      <td>
                        <StatusPill status={a.audience} />
                      </td>
                      <td>
                        <StatusPill status={a.status} />
                      </td>
                      <td className="hdk-tabular">{formatDateTime(a.updated_at ?? a.published_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message={loading ? "Loading articles…" : "No knowledge articles match these filters."} />
          )}
        </GlassCard>

        <GlassCard title={selectedArticle ? selectedArticle.title : "Article Reader & Governance"}>
          {selectedArticle ? (
            <div className="hdk-stack">
              <div className="hdk-actions">
                <StatusPill status={selectedArticle.status} />
                <StatusPill status={selectedArticle.audience} />
                <span className="hdk-muted">v{selectedArticle.version ?? 1} · Author {formatShortId(selectedArticle.author_user_id)}</span>
              </div>
              <p className="hdk-msg-body">{selectedArticle.body ?? "—"}</p>

              {stats ? (
                <div className="hdk-muted hdk-tabular">
                  Feedback: {stats.useful} useful · {stats.not_useful} not useful ({stats.total} total)
                </div>
              ) : null}

              {selectedArticle.status === "draft" && caps.canWriteArticles ? (
                <button
                  type="button"
                  className="hdk-btn hdk-btn-primary hdk-btn-sm"
                  disabled={busy}
                  onClick={() =>
                    void runOp("Article submitted for two-person review.", () =>
                      hdkApi.submitArticle(selectedArticle.id, selectedArticle.version ?? 1),
                    )
                  }
                >
                  Submit for Review
                </button>
              ) : null}

              {selectedArticle.status === "in_review" && caps.canPublishArticles ? (
                <div className="hdk-subpanel">
                  <h4 className="hdk-subtitle">Two-Person Review (Reviewer ≠ Author)</h4>
                  <input className="hdk-input" placeholder="Review note (optional)" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
                  <div className="hdk-actions">
                    <button
                      type="button"
                      className="hdk-btn hdk-btn-primary hdk-btn-sm"
                      disabled={busy}
                      onClick={() =>
                        void runOp("Article published.", () =>
                          hdkApi.reviewArticle(selectedArticle.id, { decision: "publish", note: reviewNote.trim() || undefined }),
                        )
                      }
                    >
                      Approve & Publish
                    </button>
                    <button
                      type="button"
                      className="hdk-btn hdk-btn-danger hdk-btn-sm"
                      disabled={busy}
                      onClick={() =>
                        void runOp("Article returned to draft.", () =>
                          hdkApi.reviewArticle(selectedArticle.id, { decision: "return", note: reviewNote.trim() || undefined }),
                        )
                      }
                    >
                      Return to Author
                    </button>
                  </div>
                </div>
              ) : null}

              {selectedArticle.status === "published" ? (
                <div className="hdk-subpanel">
                  <h4 className="hdk-subtitle">Usefulness Feedback (One per Person)</h4>
                  <input className="hdk-input" placeholder="Optional feedback comment" value={fbComment} onChange={(e) => setFbComment(e.target.value)} />
                  <div className="hdk-actions">
                    <button
                      type="button"
                      className="hdk-btn hdk-btn-secondary hdk-btn-sm"
                      disabled={busy}
                      onClick={() =>
                        void runOp("Recorded useful feedback.", () =>
                          hdkApi.articleFeedback(selectedArticle.id, { useful: true, comment: fbComment.trim() || undefined }),
                        )
                      }
                    >
                      Useful
                    </button>
                    <button
                      type="button"
                      className="hdk-btn hdk-btn-secondary hdk-btn-sm"
                      disabled={busy}
                      onClick={() =>
                        void runOp("Recorded feedback.", () =>
                          hdkApi.articleFeedback(selectedArticle.id, { useful: false, comment: fbComment.trim() || undefined }),
                        )
                      }
                    >
                      Not Useful
                    </button>
                  </div>
                </div>
              ) : null}

              {caps.canWriteArticles ? (
                <div className="hdk-subpanel">
                  <h4 className="hdk-subtitle">Attach General School M25 Document</h4>
                  <div className="hdk-actions">
                    <input className="hdk-input hdk-mono" placeholder="M25 Document UUID" value={docId} onChange={(e) => setDocId(e.target.value)} />
                    <button
                      type="button"
                      className="hdk-btn hdk-btn-secondary hdk-btn-sm"
                      disabled={busy || !docId.trim()}
                      onClick={() =>
                        void runOp("Attached M25 document to article.", async () => {
                          await hdkApi.addArticleDoc(selectedArticle.id, docId.trim());
                          setDocId("");
                        })
                      }
                    >
                      Attach
                    </button>
                  </div>
                </div>
              ) : null}

              {caps.canPublishArticles && selectedArticle.status !== "archived" ? (
                <div className="hdk-subpanel">
                  <h4 className="hdk-subtitle">Archive Article</h4>
                  <div className="hdk-actions">
                    <input className="hdk-input" placeholder="Archive reason (min 3 chars)" value={archiveReason} onChange={(e) => setArchiveReason(e.target.value)} />
                    <button
                      type="button"
                      className="hdk-btn hdk-btn-danger hdk-btn-sm"
                      disabled={busy || archiveReason.trim().length < 3}
                      onClick={() =>
                        void runOp("Article archived.", async () => {
                          await hdkApi.archiveArticle(selectedArticle.id, archiveReason.trim());
                          setArchiveReason("");
                        })
                      }
                    >
                      Archive
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <EmptyState message="Select an article to read its published snapshot, review history, or submit feedback." />
          )}
        </GlassCard>
      </div>
    </div>
  );
}
