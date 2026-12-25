"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  FileCheck2,
  FileStack,
  Layers,
  Megaphone,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Zap,
} from "lucide-react";
import {
  formatDateTime,
  isPrincipal,
  siteFetch,
  type CircularPublishRow,
  type DisclosurePublishRow,
  type DisclosureStatusSummary,
  type RevisionState,
  type SitePageRow,
  type SiteRedirectRow,
  type SiteRevisionRow,
} from "../_lib/api";
import {
  SegmentedTabs,
  StatusPill,
  StudioAlert,
  StudioCard,
  StudioEmpty,
  StudioField,
  StudioModal,
  StudioStat,
  StudioTable,
  StudioTd,
  m1BtnDanger,
  m1BtnGhost,
  m1BtnGold,
  m1BtnPrimary,
  m1Input,
  type PillTone,
} from "./StudioUI";

type TabId = "revisions" | "circulars" | "disclosures";

const REV_TONE: Record<RevisionState, PillTone> = {
  draft: "neutral",
  submitted: "warn",
  in_review: "warn",
  changes_requested: "warn",
  rejected: "bad",
  approved: "gold",
  scheduled: "navy",
  published: "ok",
  superseded: "neutral",
  unpublished: "neutral",
  archived: "neutral",
};

const PAGE_SIZE = 15;

export function PublishingConsole({
  role,
  workflowEnforced,
  pages,
  revisions,
  redirects,
  circulars,
  disclosures,
}: {
  role: string;
  workflowEnforced: boolean;
  pages: SitePageRow[];
  revisions: SiteRevisionRow[];
  redirects: SiteRedirectRow[];
  circulars: CircularPublishRow[];
  disclosures: DisclosurePublishRow[];
}) {
  const router = useRouter();
  const principal = isPrincipal(role);
  const [tab, setTab] = useState<TabId>("revisions");
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Revisions filters
  const [revSearch, setRevSearch] = useState("");
  const [revStateFilter, setRevStateFilter] = useState<string>("all");
  const [revPage, setRevPage] = useState(0);

  // Revision modal state
  const [modalAction, setModalAction] = useState<
    | null
    | { kind: "decision"; rev: SiteRevisionRow; action: "approve" | "reject" | "changes" }
    | { kind: "emergency"; rev: SiteRevisionRow }
    | { kind: "schedule"; rev: SiteRevisionRow }
    | { kind: "rename"; page: SitePageRow }
    | { kind: "unpublish"; page: SitePageRow }
    | { kind: "rollback"; rev: SiteRevisionRow }
    | { kind: "withdraw_circular"; item: CircularPublishRow }
    | { kind: "withdraw_disclosure"; item: DisclosurePublishRow }
  >(null);
  const [modalText, setModalText] = useState("");
  const [modalPublishAt, setModalPublishAt] = useState("");
  const [modalUnpublishAt, setModalUnpublishAt] = useState("");

  // Circulars & Disclosures filters
  const [circSearch, setCircSearch] = useState("");
  const [circFilter, setCircFilter] = useState<"all" | "public" | "internal">("all");
  const [discSearch, setDiscSearch] = useState("");
  const [discFilter, setDiscFilter] = useState<"all" | "approved" | "pending" | "withdrawn">("all");
  const [discDocPublic, setDiscDocPublic] = useState<Record<string, boolean>>({});
  const [discStatus, setDiscStatus] = useState<DisclosureStatusSummary | null>(null);

  const loadDisclosureStatus = useCallback(async () => {
    try {
      const res = await siteFetch<DisclosureStatusSummary>("/api/v1/site/disclosures/status");
      setDiscStatus(res);
    } catch {
      // Non-fatal: table still renders from server props
    }
  }, []);

  useEffect(() => {
    if (tab !== "disclosures") return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadDisclosureStatus();
    });
    return () => {
      active = false;
    };
  }, [tab, loadDisclosureStatus]);

  const pageById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);

  const filteredRevisions = useMemo(() => {
    const q = revSearch.trim().toLowerCase();
    return revisions.filter((r) => {
      if (revStateFilter !== "all" && r.state !== revStateFilter) return false;
      const pg = pageById.get(r.page_id);
      if (q && !r.title.toLowerCase().includes(q) && !(pg?.slug ?? "").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [revisions, revSearch, revStateFilter, pageById]);

  const pagedRevisions = useMemo(
    () => filteredRevisions.slice(revPage * PAGE_SIZE, (revPage + 1) * PAGE_SIZE),
    [filteredRevisions, revPage],
  );

  const filteredCirculars = useMemo(() => {
    const q = circSearch.trim().toLowerCase();
    return circulars.filter((c) => {
      const isPub = Boolean(c.public_slug && !c.withdrawn_at);
      if (circFilter === "public" && !isPub) return false;
      if (circFilter === "internal" && isPub) return false;
      if (q && !c.title.toLowerCase().includes(q) && !(c.category ?? "").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [circulars, circSearch, circFilter]);

  const filteredDisclosures = useMemo(() => {
    const q = discSearch.trim().toLowerCase();
    return disclosures.filter((d) => {
      if (discFilter === "approved" && d.pub_state !== "approved") return false;
      if (discFilter === "pending" && d.pub_state !== null) return false;
      if (discFilter === "withdrawn" && d.pub_state !== "withdrawn") return false;
      if (
        q &&
        !d.label.toLowerCase().includes(q) &&
        !d.section.toLowerCase().includes(q) &&
        !d.item_key.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [disclosures, discSearch, discFilter]);

  async function callApi(url: string, body: Record<string, unknown>, okMessage: string, key: string) {
    setBusyId(key);
    setError(null);
    setFlash(null);
    try {
      await siteFetch(url, { method: "POST", body: JSON.stringify(body) });
      setFlash(okMessage);
      setModalAction(null);
      setModalText("");
      setModalPublishAt("");
      setModalUnpublishAt("");
      router.refresh();
      if (tab === "disclosures") void loadDisclosureStatus();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function submitModal(e: React.FormEvent) {
    e.preventDefault();
    if (!modalAction) return;
    if (modalAction.kind === "decision") {
      await callApi(
        `/api/v1/site/revisions/${modalAction.rev.id}/${modalAction.action}`,
        { note: modalText.trim() || undefined },
        `Revision #${modalAction.rev.revision_no} updated (${modalAction.action}).`,
        modalAction.rev.id,
      );
    } else if (modalAction.kind === "emergency") {
      if (modalText.trim().length < 10) {
        setError("Emergency publish requires a reason of at least 10 characters.");
        return;
      }
      await callApi(
        `/api/v1/site/revisions/${modalAction.rev.id}/emergency-publish`,
        { reason: modalText.trim() },
        `Emergency published revision #${modalAction.rev.revision_no}.`,
        modalAction.rev.id,
      );
    } else if (modalAction.kind === "schedule") {
      if (!modalPublishAt) {
        setError("Select a publish date and time.");
        return;
      }
      await callApi(
        `/api/v1/site/revisions/${modalAction.rev.id}/schedule`,
        {
          publish_at: new Date(modalPublishAt).toISOString(),
          unpublish_at: modalUnpublishAt ? new Date(modalUnpublishAt).toISOString() : null,
        },
        `Scheduled revision #${modalAction.rev.revision_no}.`,
        modalAction.rev.id,
      );
    } else if (modalAction.kind === "rename") {
      await callApi(
        `/api/v1/site/pages/${modalAction.page.id}/rename-slug`,
        { slug: modalText.trim().toLowerCase() },
        `Renamed slug to /${modalText.trim().toLowerCase()} (301 redirect created automatically).`,
        modalAction.page.id,
      );
    } else if (modalAction.kind === "unpublish") {
      await callApi(
        `/api/v1/site/pages/${modalAction.page.id}/unpublish`,
        { locale: "en", reason: modalText.trim() || undefined },
        `Unpublished page /${modalAction.page.slug}.`,
        modalAction.page.id,
      );
    } else if (modalAction.kind === "rollback") {
      if (modalText.trim().length < 5) {
        setError("Rollback requires a reason of at least 5 characters.");
        return;
      }
      await callApi(
        `/api/v1/site/pages/${modalAction.rev.page_id}/rollback`,
        { locale: modalAction.rev.locale, to_revision_id: modalAction.rev.id, reason: modalText.trim() },
        `Created rollback draft targeting revision #${modalAction.rev.revision_no}.`,
        modalAction.rev.id,
      );
    } else if (modalAction.kind === "withdraw_circular") {
      if (modalText.trim().length < 3) {
        setError("Withdrawal reason must be at least 3 characters.");
        return;
      }
      await callApi(
        `/api/v1/site/circulars/${modalAction.item.id}/withdraw`,
        { reason: modalText.trim() },
        `Withdrew circular "${modalAction.item.title}" from the public site.`,
        modalAction.item.id,
      );
    } else if (modalAction.kind === "withdraw_disclosure") {
      if (modalText.trim().length < 3) {
        setError("Withdrawal reason must be at least 3 characters.");
        return;
      }
      await callApi(
        `/api/v1/site/disclosures/${modalAction.item.id}/withdraw`,
        { reason: modalText.trim() },
        `Withdrew disclosure "${modalAction.item.label}" from the public site.`,
        modalAction.item.id,
      );
    }
  }

  const pendingReviewCount = revisions.filter((r) => r.state === "submitted" || r.state === "in_review").length;
  const scheduledCount = revisions.filter((r) => r.state === "scheduled").length;

  function modalTitle() {
    if (!modalAction) return "";
    if (modalAction.kind === "decision") return `${modalAction.action.toUpperCase()} revision v${modalAction.rev.revision_no}`;
    if (modalAction.kind === "emergency") return `Emergency publish v${modalAction.rev.revision_no}`;
    if (modalAction.kind === "schedule") return `Schedule revision v${modalAction.rev.revision_no}`;
    if (modalAction.kind === "rename") return `Rename /${modalAction.page.slug}`;
    if (modalAction.kind === "unpublish") return `Unpublish /${modalAction.page.slug}`;
    if (modalAction.kind === "rollback") return `Rollback to v${modalAction.rev.revision_no}`;
    if (modalAction.kind === "withdraw_circular") return "Withdraw public circular";
    return "Withdraw CBSE disclosure";
  }

  return (
    <div className="space-y-6">
      <SegmentedTabs<TabId>
        ariaLabel="Publishing sections"
        value={tab}
        onChange={(next) => {
          setTab(next);
          setError(null);
          setFlash(null);
        }}
        items={[
          { id: "revisions", label: "Pages & revisions", icon: <FileStack className="h-4 w-4" />, count: revisions.length },
          { id: "circulars", label: "Public circulars", icon: <Megaphone className="h-4 w-4" />, count: circulars.length },
          { id: "disclosures", label: "CBSE disclosures", icon: <FileCheck2 className="h-4 w-4" />, count: disclosures.length },
        ]}
      />

      {flash ? (
        <StudioAlert tone="success" onDismiss={() => setFlash(null)}>
          {flash}
        </StudioAlert>
      ) : null}
      {error ? (
        <StudioAlert tone="error" onDismiss={() => setError(null)}>
          {error}
        </StudioAlert>
      ) : null}

      {/* TAB 1: PAGES & REVISIONS */}
      {tab === "revisions" ? (
        <div className="space-y-6">
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <StudioStat
              label="Website pages"
              value={pages.length}
              hint={`${pages.filter((p) => p.status === "published").length} published`}
              icon={<Layers className="h-4 w-4" />}
            />
            <StudioStat
              label="Pending review"
              value={pendingReviewCount}
              tone={pendingReviewCount > 0 ? "warn" : "default"}
              hint={pendingReviewCount > 0 ? "Awaiting Principal decision" : "Queue clear"}
              icon={<Clock className="h-4 w-4" />}
            />
            <StudioStat
              label="Scheduled releases"
              value={scheduledCount}
              icon={<Calendar className="h-4 w-4" />}
              hint={scheduledCount > 0 ? "Auto-publishes on schedule" : "None queued"}
            />
            <StudioStat
              label="Approval workflow"
              value={
                <div className="mt-0.5">
                  <StatusPill tone={workflowEnforced ? "ok" : "neutral"}>
                    {workflowEnforced ? "Enforced" : "Standard"}
                  </StatusPill>
                </div>
              }
              hint="Protected slugs require review"
              icon={<ShieldCheck className="h-4 w-4" />}
              tone={workflowEnforced ? "ok" : "default"}
            />
          </div>

          <StudioCard
            title="Website pages"
            subtitle="Snapshot a live page into a draft revision, rename its URL slug (auto-301), or unpublish."
            icon={<Layers className="h-4 w-4" />}
          >
            {pages.length === 0 ? (
              <StudioEmpty icon={<Layers className="h-5 w-5" />} title="No website pages found for this school" />
            ) : (
              <StudioTable head={["Page", "Status", "Updated", "Page actions"]}>
                {pages.map((p) => (
                  <tr key={p.id} className="transition-colors hover:bg-slate-50/75">
                    <StudioTd>
                      <div className="font-semibold text-adm-navy">{p.title}</div>
                      <code className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                        /{p.slug}
                      </code>
                    </StudioTd>
                    <StudioTd>
                      <StatusPill tone={p.status === "published" ? "ok" : "neutral"}>{p.status}</StatusPill>
                    </StudioTd>
                    <StudioTd className="text-xs text-slate-500">{formatDateTime(p.updated_at)}</StudioTd>
                    <StudioTd>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() =>
                            void callApi(
                              `/api/v1/site/pages/${p.id}/from-live`,
                              { locale: "en" },
                              `Created draft revision from live /${p.slug}.`,
                              p.id,
                            )
                          }
                          className={m1BtnGhost}
                        >
                          Snapshot to draft
                        </button>
                        {principal && p.slug !== "" ? (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => {
                              setModalText(p.slug);
                              setModalAction({ kind: "rename", page: p });
                            }}
                            className={m1BtnGhost}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Rename slug
                          </button>
                        ) : null}
                        {principal && p.status === "published" ? (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => {
                              setModalText("");
                              setModalAction({ kind: "unpublish", page: p });
                            }}
                            className={m1BtnDanger}
                          >
                            Unpublish
                          </button>
                        ) : null}
                      </div>
                    </StudioTd>
                  </tr>
                ))}
              </StudioTable>
            )}
          </StudioCard>

          <StudioCard
            title="Page revisions"
            subtitle="Submit drafts for Principal approval, schedule future releases, or roll back superseded revisions."
            icon={<FileStack className="h-4 w-4" />}
          >
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative sm:max-w-xs sm:flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={revSearch}
                  onChange={(e) => {
                    setRevSearch(e.target.value);
                    setRevPage(0);
                  }}
                  placeholder="Search by page title or slug…"
                  className={`${m1Input} pl-10`}
                />
              </div>
              <select
                value={revStateFilter}
                onChange={(e) => {
                  setRevStateFilter(e.target.value);
                  setRevPage(0);
                }}
                className={`${m1Input} sm:w-52`}
              >
                <option value="all">All states</option>
                {(Object.keys(REV_TONE) as RevisionState[]).map((s) => (
                  <option key={s} value={s}>
                    {s.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </div>

            {pagedRevisions.length === 0 ? (
              <StudioEmpty
                icon={<FileStack className="h-5 w-5" />}
                title="No revisions match the current filter"
                description='Use "Snapshot to draft" on any page above to create a revision.'
              />
            ) : (
              <>
                <StudioTable head={["Revision", "State", "Timestamps", "Workflow actions"]}>
                  {pagedRevisions.map((r) => {
                    const pg = pageById.get(r.page_id);
                    const busy = busyId === r.id;
                    return (
                      <tr key={r.id} className="transition-colors hover:bg-slate-50/75">
                        <StudioTd>
                          <div className="font-semibold text-adm-navy">
                            {r.title}{" "}
                            <span className="font-mono text-xs font-normal text-slate-500">
                              v{r.revision_no} ({r.locale})
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500">/{pg?.slug ?? "…"}</div>
                          {r.review_note ? (
                            <div className="mt-1.5 rounded-lg bg-amber-50/90 px-2.5 py-1 text-xs text-amber-900">
                              Note: {r.review_note}
                            </div>
                          ) : null}
                        </StudioTd>
                        <StudioTd>
                          <div className="flex flex-wrap gap-1.5">
                            <StatusPill tone={REV_TONE[r.state]}>{r.state.replace(/_/g, " ")}</StatusPill>
                            {r.emergency ? <StatusPill tone="bad">Emergency</StatusPill> : null}
                            {r.self_approved ? <StatusPill tone="warn">Self-approved</StatusPill> : null}
                          </div>
                        </StudioTd>
                        <StudioTd className="space-y-0.5 text-xs text-slate-500">
                          <div>Created: {formatDateTime(r.created_at)}</div>
                          {r.scheduled_publish_at ? (
                            <div className="font-medium text-adm-navy">
                              Scheduled: {formatDateTime(r.scheduled_publish_at)}
                            </div>
                          ) : null}
                          {r.published_at ? (
                            <div className="text-emerald-700">Published: {formatDateTime(r.published_at)}</div>
                          ) : null}
                        </StudioTd>
                        <StudioTd>
                          <div className="flex flex-wrap gap-1.5">
                            {r.state === "draft" || r.state === "changes_requested" ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void callApi(
                                    `/api/v1/site/revisions/${r.id}/submit`,
                                    {},
                                    `Submitted v${r.revision_no} for review.`,
                                    r.id,
                                  )
                                }
                                className={m1BtnPrimary}
                              >
                                <Send className="h-3.5 w-3.5" />
                                Submit
                              </button>
                            ) : null}
                            {principal && r.state === "submitted" ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void callApi(
                                    `/api/v1/site/revisions/${r.id}/claim`,
                                    {},
                                    `Claimed v${r.revision_no} for review.`,
                                    r.id,
                                  )
                                }
                                className={m1BtnGhost}
                              >
                                Claim
                              </button>
                            ) : null}
                            {principal && (r.state === "submitted" || r.state === "in_review") ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setModalText("");
                                    setModalAction({ kind: "decision", rev: r, action: "approve" });
                                  }}
                                  className={m1BtnGold}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setModalText("");
                                    setModalAction({ kind: "decision", rev: r, action: "changes" });
                                  }}
                                  className={m1BtnGhost}
                                >
                                  Request changes
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setModalText("");
                                    setModalAction({ kind: "decision", rev: r, action: "reject" });
                                  }}
                                  className={m1BtnDanger}
                                >
                                  Reject
                                </button>
                              </>
                            ) : null}
                            {r.state === "approved" || (!workflowEnforced && r.state === "draft") ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void callApi(
                                      `/api/v1/site/revisions/${r.id}/publish`,
                                      {},
                                      `Published v${r.revision_no}.`,
                                      r.id,
                                    )
                                  }
                                  className={m1BtnGold}
                                >
                                  Publish now
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setModalPublishAt("");
                                    setModalUnpublishAt("");
                                    setModalAction({ kind: "schedule", rev: r });
                                  }}
                                  className={m1BtnGhost}
                                >
                                  <Calendar className="h-3.5 w-3.5" />
                                  Schedule
                                </button>
                              </>
                            ) : null}
                            {principal && (r.state === "draft" || r.state === "submitted" || r.state === "in_review") ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setModalText("");
                                  setModalAction({ kind: "emergency", rev: r });
                                }}
                                className={m1BtnDanger}
                              >
                                <Zap className="h-3.5 w-3.5" />
                                Emergency publish
                              </button>
                            ) : null}
                            {r.state === "scheduled" ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void callApi(
                                    `/api/v1/site/revisions/${r.id}/cancel-schedule`,
                                    {},
                                    `Cancelled schedule for v${r.revision_no}.`,
                                    r.id,
                                  )
                                }
                                className={m1BtnGhost}
                              >
                                Cancel schedule
                              </button>
                            ) : null}
                            {r.state === "superseded" || r.state === "unpublished" ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setModalText("");
                                  setModalAction({ kind: "rollback", rev: r });
                                }}
                                className={m1BtnGhost}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Rollback to v{r.revision_no}
                              </button>
                            ) : null}
                          </div>
                        </StudioTd>
                      </tr>
                    );
                  })}
                </StudioTable>

                {filteredRevisions.length > PAGE_SIZE ? (
                  <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                    <span className="tabular-nums">
                      Page {revPage + 1} of {Math.ceil(filteredRevisions.length / PAGE_SIZE)}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setRevPage((p) => Math.max(0, p - 1))}
                        disabled={revPage === 0}
                        className={m1BtnGhost}
                      >
                        <ChevronLeft className="h-4 w-4" />
                        Previous
                      </button>
                      <button
                        type="button"
                        onClick={() => setRevPage((p) => p + 1)}
                        disabled={(revPage + 1) * PAGE_SIZE >= filteredRevisions.length}
                        className={m1BtnGhost}
                      >
                        Next
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </StudioCard>

          <StudioCard
            title={`Active redirects (${redirects.length})`}
            subtitle="Permanent 301 redirects are created automatically whenever a page slug is renamed."
            icon={<ArrowRight className="h-4 w-4" />}
          >
            {redirects.length === 0 ? (
              <StudioEmpty
                icon={<ArrowRight className="h-5 w-5" />}
                title="No URL redirects configured"
                description="Renaming a page slug automatically creates a 301 redirect to preserve search rankings and bookmarks."
              />
            ) : (
              <StudioTable head={["From path", "To path", "Code", "Status", "Reason"]}>
                {redirects.map((rd) => (
                  <tr key={rd.id} className="transition-colors hover:bg-slate-50/75">
                    <StudioTd>
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
                        {rd.from_path}
                      </code>
                    </StudioTd>
                    <StudioTd>
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-adm-navy">
                        {rd.to_path}
                      </code>
                    </StudioTd>
                    <StudioTd>
                      <StatusPill tone="neutral" dot={false}>
                        {rd.status_code}
                      </StatusPill>
                    </StudioTd>
                    <StudioTd>
                      <StatusPill tone={rd.active ? "ok" : "neutral"}>{rd.active ? "Active" : "Disabled"}</StatusPill>
                    </StudioTd>
                    <StudioTd className="text-xs text-slate-500">{rd.reason ?? "—"}</StudioTd>
                  </tr>
                ))}
              </StudioTable>
            )}
          </StudioCard>
        </div>
      ) : null}

      {/* TAB 2: PUBLIC CIRCULARS */}
      {tab === "circulars" ? (
        <StudioCard
          title="Public circulars authorisation"
          subtitle="Only published school announcements addressed to everyone (all) can be authorised for the public website. Principal-only."
          icon={<Megaphone className="h-4 w-4" />}
        >
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative sm:max-w-xs sm:flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={circSearch}
                onChange={(e) => setCircSearch(e.target.value)}
                placeholder="Search announcements…"
                className={`${m1Input} pl-10`}
              />
            </div>
            <select
              value={circFilter}
              onChange={(e) => setCircFilter(e.target.value as "all" | "public" | "internal")}
              className={`${m1Input} sm:w-48`}
            >
              <option value="all">All announcements</option>
              <option value="public">Authorised public</option>
              <option value="internal">Internal only</option>
            </select>
          </div>
          {filteredCirculars.length === 0 ? (
            <StudioEmpty icon={<Megaphone className="h-5 w-5" />} title="No school announcements match this filter" />
          ) : (
            <StudioTable head={["Announcement", "Audience", "Public status", "Actions"]}>
              {filteredCirculars.map((c) => {
                const isPub = Boolean(c.public_slug && !c.withdrawn_at);
                const eligible = c.status === "published" && c.audience_roles.includes("all");
                return (
                  <tr key={c.id} className="transition-colors hover:bg-slate-50/75">
                    <StudioTd>
                      <div className="font-semibold text-adm-navy">{c.title}</div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {c.category ?? "General"} · Published {formatDateTime(c.publish_at)}
                      </div>
                    </StudioTd>
                    <StudioTd className="text-xs text-slate-600">{c.audience_roles.join(", ") || "—"}</StudioTd>
                    <StudioTd>
                      {isPub ? (
                        <div>
                          <StatusPill tone="ok">Live on website</StatusPill>
                          <div className="mt-1 font-mono text-[11px] text-slate-500">/{c.public_slug}</div>
                        </div>
                      ) : (
                        <StatusPill tone="neutral" dot={false}>
                          Internal only
                        </StatusPill>
                      )}
                    </StudioTd>
                    <StudioTd>
                      {principal ? (
                        isPub ? (
                          <button
                            type="button"
                            disabled={busyId === c.id}
                            onClick={() => {
                              setModalText("");
                              setModalAction({ kind: "withdraw_circular", item: c });
                            }}
                            className={m1BtnDanger}
                          >
                            Withdraw
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === c.id || !eligible}
                            title={eligible ? "Publish to school website" : "Must be published and addressed to 'all'"}
                            onClick={() =>
                              void callApi(
                                `/api/v1/site/circulars/${c.id}/authorise`,
                                {},
                                `Authorised "${c.title}" for public website.`,
                                c.id,
                              )
                            }
                            className={m1BtnGold}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Authorise public
                          </button>
                        )
                      ) : (
                        <span className="text-xs text-slate-400">Principal only</span>
                      )}
                    </StudioTd>
                  </tr>
                );
              })}
            </StudioTable>
          )}
        </StudioCard>
      ) : null}

      {/* TAB 3: CBSE MANDATORY DISCLOSURES */}
      {tab === "disclosures" ? (
        <div className="space-y-6">
          {discStatus ? (
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
              <StudioStat label="Total items" value={discStatus.items} icon={<FileCheck2 className="h-4 w-4" />} />
              <StudioStat label="Live approved" value={discStatus.live} tone="ok" icon={<CheckCircle2 className="h-4 w-4" />} />
              <StudioStat
                label="Awaiting approval"
                value={discStatus.awaiting_approval}
                tone={discStatus.awaiting_approval > 0 ? "warn" : "default"}
                icon={<Clock className="h-4 w-4" />}
              />
              <StudioStat
                label="Expired"
                value={discStatus.expired}
                tone={discStatus.expired > 0 ? "bad" : "default"}
                icon={<AlertTriangle className="h-4 w-4" />}
              />
              <StudioStat label="Withdrawn" value={discStatus.withdrawn} />
            </div>
          ) : null}

          <StudioCard
            title="CBSE mandatory public disclosure approvals"
            subtitle="Approvals are bound to a content hash: any later edit automatically hides the item until a Principal re-approves. Only https:// links can be marked public."
            icon={<FileCheck2 className="h-4 w-4" />}
          >
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative sm:max-w-xs sm:flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={discSearch}
                  onChange={(e) => setDiscSearch(e.target.value)}
                  placeholder="Search by section, label or key…"
                  className={`${m1Input} pl-10`}
                />
              </div>
              <select
                value={discFilter}
                onChange={(e) => setDiscFilter(e.target.value as "all" | "approved" | "pending" | "withdrawn")}
                className={`${m1Input} sm:w-48`}
              >
                <option value="all">All statuses</option>
                <option value="approved">Approved</option>
                <option value="pending">Awaiting approval</option>
                <option value="withdrawn">Withdrawn</option>
              </select>
            </div>
            {filteredDisclosures.length === 0 ? (
              <StudioEmpty icon={<FileCheck2 className="h-5 w-5" />} title="No disclosure items found" />
            ) : (
              <StudioTable head={["Section / Item", "Document", "Publication state", "Actions"]}>
                {filteredDisclosures.map((d) => {
                  const hasHttps = Boolean(d.document_url && d.document_url.startsWith("https://"));
                  const docPublic = discDocPublic[d.id] ?? d.document_public;
                  return (
                    <tr key={d.id} className="transition-colors hover:bg-slate-50/75">
                      <StudioTd>
                        <div className="font-semibold text-adm-navy">{d.label}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          Section {d.section} ·{" "}
                          <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">{d.item_key}</code>
                        </div>
                      </StudioTd>
                      <StudioTd className="text-xs">
                        {hasHttps ? (
                          <label className="inline-flex items-center gap-2 text-slate-700">
                            <input
                              type="checkbox"
                              checked={docPublic}
                              disabled={!principal}
                              onChange={(e) => setDiscDocPublic((prev) => ({ ...prev, [d.id]: e.target.checked }))}
                              className="h-4 w-4 rounded border-slate-300 accent-adm-navy"
                            />
                            Publish HTTPS link
                          </label>
                        ) : (
                          <span className="text-slate-400">
                            {d.document_url ? "Private evidence (not public)" : "No document"}
                          </span>
                        )}
                      </StudioTd>
                      <StudioTd>
                        <StatusPill tone={d.pub_state === "approved" ? "ok" : d.pub_state === "withdrawn" ? "bad" : "warn"}>
                          {d.pub_state ?? "awaiting approval"}
                        </StatusPill>
                      </StudioTd>
                      <StudioTd>
                        {principal ? (
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() =>
                                void callApi(
                                  `/api/v1/site/disclosures/${d.id}/approve`,
                                  { document_public: hasHttps && docPublic },
                                  `Approved disclosure "${d.label}".`,
                                  d.id,
                                )
                              }
                              className={m1BtnGold}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {d.pub_state === "approved" ? "Re-approve" : "Approve"}
                            </button>
                            {d.pub_state === "approved" ? (
                              <button
                                type="button"
                                disabled={busyId === d.id}
                                onClick={() => {
                                  setModalText("");
                                  setModalAction({ kind: "withdraw_disclosure", item: d });
                                }}
                                className={m1BtnDanger}
                              >
                                Withdraw
                              </button>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Principal only</span>
                        )}
                      </StudioTd>
                    </tr>
                  );
                })}
              </StudioTable>
            )}
          </StudioCard>
        </div>
      ) : null}

      {/* ACTION MODAL */}
      {modalAction ? (
        <StudioModal title={modalTitle()} onClose={() => setModalAction(null)}>
          <form onSubmit={submitModal} className="space-y-4">
            {modalAction.kind === "schedule" ? (
              <div className="space-y-3.5">
                <StudioField label="Publish at (local time)">
                  <input
                    type="datetime-local"
                    value={modalPublishAt}
                    onChange={(e) => setModalPublishAt(e.target.value)}
                    className={m1Input}
                    required
                  />
                </StudioField>
                <StudioField label="Optional unpublish / expiry time">
                  <input
                    type="datetime-local"
                    value={modalUnpublishAt}
                    onChange={(e) => setModalUnpublishAt(e.target.value)}
                    className={m1Input}
                  />
                </StudioField>
              </div>
            ) : (
              <StudioField
                label={
                  modalAction.kind === "rename"
                    ? "New slug (lowercase letters, digits, hyphens, slashes)"
                    : modalAction.kind === "emergency"
                      ? "Emergency reason (min 10 characters)"
                      : modalAction.kind === "rollback"
                        ? "Rollback reason (min 5 characters)"
                        : "Note / reason"
                }
              >
                <input
                  type="text"
                  value={modalText}
                  onChange={(e) => setModalText(e.target.value)}
                  className={m1Input}
                  required={modalAction.kind !== "decision" && modalAction.kind !== "unpublish"}
                />
              </StudioField>
            )}

            <div className="flex justify-end gap-2.5 pt-1">
              <button type="button" onClick={() => setModalAction(null)} className={m1BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={busyId !== null} className={m1BtnPrimary}>
                {busyId ? "Working…" : "Confirm"}
              </button>
            </div>
          </form>
        </StudioModal>
      ) : null}
    </div>
  );
}
