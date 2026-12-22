"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Card, Empty, Field, Notice, Stat, Table, Td, btnGhost, btnGold, btnPrimary, inputCls } from "@/components/admin/ui";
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

type TabId = "revisions" | "circulars" | "disclosures";

const REV_TONE: Record<RevisionState, "neutral" | "warn" | "ok" | "bad" | "gold" | "navy"> = {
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

  // Revision modal state (decision note / emergency / schedule)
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
    if (tab === "disclosures") void loadDisclosureStatus();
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
      if (q && !d.label.toLowerCase().includes(q) && !d.section.toLowerCase().includes(q) && !d.item_key.toLowerCase().includes(q)) return false;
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Publishing sections">
        {([
          ["revisions", `Pages & revisions (${revisions.length})`],
          ["circulars", `Public circulars (${circulars.length})`],
          ["disclosures", `CBSE disclosures (${disclosures.length})`],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => {
              setTab(id);
              setError(null);
              setFlash(null);
            }}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
              tab === id ? "bg-adm-navy text-white shadow-sm" : "border border-adm-line bg-white text-adm-ink hover:bg-adm-canvas"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {flash ? <Notice tone="info">{flash}</Notice> : null}
      {error ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {/* TAB 1: PAGES & REVISIONS */}
      {tab === "revisions" ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card><Stat label="Website pages" value={pages.length} hint={`${pages.filter((p) => p.status === "published").length} published`} /></Card>
            <Card><Stat label="Pending review" value={revisions.filter((r) => r.state === "submitted" || r.state === "in_review").length} tone="warn" /></Card>
            <Card><Stat label="Scheduled" value={revisions.filter((r) => r.state === "scheduled").length} /></Card>
            <Card>
              <Stat
                label="Approval workflow"
                value={<Badge tone={workflowEnforced ? "ok" : "neutral"}>{workflowEnforced ? "Enforced" : "Standard"}</Badge>}
                hint="Protected slugs require review"
              />
            </Card>
          </div>

          <Card title="Pages (live snapshot, rename & unpublish)">
            {pages.length === 0 ? (
              <Empty>No website pages found for this school.</Empty>
            ) : (
              <Table head={["Page", "Status", "Updated", "Page actions"]}>
                {pages.map((p) => (
                  <tr key={p.id}>
                    <Td>
                      <div className="font-medium text-adm-navy">{p.title}</div>
                      <code className="text-xs text-adm-mute">/{p.slug}</code>
                    </Td>
                    <Td><Badge tone={p.status === "published" ? "ok" : "neutral"}>{p.status}</Badge></Td>
                    <Td className="text-xs text-adm-mute">{formatDateTime(p.updated_at)}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => void callApi(`/api/v1/site/pages/${p.id}/from-live`, { locale: "en" }, `Created draft revision from live /${p.slug}.`, p.id)}
                          className={btnGhost}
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
                            className={btnGhost}
                          >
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
                            className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            Unpublish
                          </button>
                        ) : null}
                      </div>
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>

          <Card title="Page revisions">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <input
                type="search"
                value={revSearch}
                onChange={(e) => {
                  setRevSearch(e.target.value);
                  setRevPage(0);
                }}
                placeholder="Search by page title or slug…"
                className={`${inputCls} sm:max-w-xs`}
              />
              <select
                value={revStateFilter}
                onChange={(e) => {
                  setRevStateFilter(e.target.value);
                  setRevPage(0);
                }}
                className={`${inputCls} sm:w-52`}
              >
                <option value="all">All states</option>
                {(Object.keys(REV_TONE) as RevisionState[]).map((s) => (
                  <option key={s} value={s}>{s.replace(/_/g, " ")}</option>
                ))}
              </select>
            </div>

            {pagedRevisions.length === 0 ? (
              <Empty>No revisions match the current filter. Use &ldquo;Snapshot to draft&rdquo; on any page above to create a revision.</Empty>
            ) : (
              <>
                <Table head={["Revision", "State", "Timestamps", "Workflow actions"]}>
                  {pagedRevisions.map((r) => {
                    const pg = pageById.get(r.page_id);
                    const busy = busyId === r.id;
                    return (
                      <tr key={r.id}>
                        <Td>
                          <div className="font-medium text-adm-navy">
                            {r.title} <span className="text-xs text-adm-mute">v{r.revision_no} ({r.locale})</span>
                          </div>
                          <div className="text-xs text-adm-mute">/{pg?.slug ?? "…"}</div>
                          {r.review_note ? <div className="mt-1 text-xs text-amber-800">Note: {r.review_note}</div> : null}
                        </Td>
                        <Td>
                          <div className="flex flex-wrap gap-1">
                            <Badge tone={REV_TONE[r.state]}>{r.state.replace(/_/g, " ")}</Badge>
                            {r.emergency ? <Badge tone="bad">Emergency</Badge> : null}
                            {r.self_approved ? <Badge tone="warn">Self-approved</Badge> : null}
                          </div>
                        </Td>
                        <Td className="text-xs text-adm-mute">
                          <div>Created: {formatDateTime(r.created_at)}</div>
                          {r.scheduled_publish_at ? <div>Scheduled: {formatDateTime(r.scheduled_publish_at)}</div> : null}
                          {r.published_at ? <div>Published: {formatDateTime(r.published_at)}</div> : null}
                        </Td>
                        <Td>
                          <div className="flex flex-wrap gap-1.5">
                            {r.state === "draft" || r.state === "changes_requested" ? (
                              <button type="button" disabled={busy} onClick={() => void callApi(`/api/v1/site/revisions/${r.id}/submit`, {}, `Submitted v${r.revision_no} for review.`, r.id)} className={btnPrimary}>
                                Submit
                              </button>
                            ) : null}
                            {principal && r.state === "submitted" ? (
                              <button type="button" disabled={busy} onClick={() => void callApi(`/api/v1/site/revisions/${r.id}/claim`, {}, `Claimed v${r.revision_no} for review.`, r.id)} className={btnGhost}>
                                Claim
                              </button>
                            ) : null}
                            {principal && (r.state === "submitted" || r.state === "in_review") ? (
                              <>
                                <button type="button" disabled={busy} onClick={() => { setModalText(""); setModalAction({ kind: "decision", rev: r, action: "approve" }); }} className={btnGold}>Approve</button>
                                <button type="button" disabled={busy} onClick={() => { setModalText(""); setModalAction({ kind: "decision", rev: r, action: "changes" }); }} className={btnGhost}>Request changes</button>
                                <button type="button" disabled={busy} onClick={() => { setModalText(""); setModalAction({ kind: "decision", rev: r, action: "reject" }); }} className={btnGhost}>Reject</button>
                              </>
                            ) : null}
                            {r.state === "approved" || (!workflowEnforced && r.state === "draft") ? (
                              <>
                                <button type="button" disabled={busy} onClick={() => void callApi(`/api/v1/site/revisions/${r.id}/publish`, {}, `Published v${r.revision_no}.`, r.id)} className={btnGold}>
                                  Publish now
                                </button>
                                <button type="button" disabled={busy} onClick={() => { setModalPublishAt(""); setModalUnpublishAt(""); setModalAction({ kind: "schedule", rev: r }); }} className={btnGhost}>
                                  Schedule
                                </button>
                              </>
                            ) : null}
                            {principal && (r.state === "draft" || r.state === "submitted" || r.state === "in_review") ? (
                              <button type="button" disabled={busy} onClick={() => { setModalText(""); setModalAction({ kind: "emergency", rev: r }); }} className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50">
                                Emergency publish
                              </button>
                            ) : null}
                            {r.state === "scheduled" ? (
                              <button type="button" disabled={busy} onClick={() => void callApi(`/api/v1/site/revisions/${r.id}/cancel-schedule`, {}, `Cancelled schedule for v${r.revision_no}.`, r.id)} className={btnGhost}>
                                Cancel schedule
                              </button>
                            ) : null}
                            {r.state === "superseded" || r.state === "unpublished" ? (
                              <button type="button" disabled={busy} onClick={() => { setModalText(""); setModalAction({ kind: "rollback", rev: r }); }} className={btnGhost}>
                                Rollback to v{r.revision_no}
                              </button>
                            ) : null}
                          </div>
                        </Td>
                      </tr>
                    );
                  })}
                </Table>

                {filteredRevisions.length > PAGE_SIZE ? (
                  <div className="mt-4 flex items-center justify-between text-xs text-adm-mute">
                    <span>Page {revPage + 1} of {Math.ceil(filteredRevisions.length / PAGE_SIZE)}</span>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setRevPage((p) => Math.max(0, p - 1))} disabled={revPage === 0} className={btnGhost}>Previous</button>
                      <button type="button" onClick={() => setRevPage((p) => p + 1)} disabled={(revPage + 1) * PAGE_SIZE >= filteredRevisions.length} className={btnGhost}>Next</button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </Card>

          <Card title={`Active redirects (${redirects.length})`}>
            {redirects.length === 0 ? (
              <Empty>No URL redirects configured. Renaming a page slug automatically creates a 301 redirect.</Empty>
            ) : (
              <Table head={["From path", "To path", "Code", "Status", "Reason"]}>
                {redirects.map((rd) => (
                  <tr key={rd.id}>
                    <Td><code>{rd.from_path}</code></Td>
                    <Td><code>{rd.to_path}</code></Td>
                    <Td><Badge tone="neutral">{rd.status_code}</Badge></Td>
                    <Td><Badge tone={rd.active ? "ok" : "neutral"}>{rd.active ? "Active" : "Disabled"}</Badge></Td>
                    <Td className="text-xs text-adm-mute">{rd.reason ?? "—"}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      ) : null}

      {/* TAB 2: PUBLIC CIRCULARS */}
      {tab === "circulars" ? (
        <Card title="Public circulars authorisation">
          <p className="mb-4 text-xs text-adm-mute">
            Only published school announcements addressed to everyone (<code>all</code>) can be authorised for the public website. Authorising and withdrawing circulars is Principal-only.
          </p>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <input type="search" value={circSearch} onChange={(e) => setCircSearch(e.target.value)} placeholder="Search announcements…" className={`${inputCls} sm:max-w-xs`} />
            <select value={circFilter} onChange={(e) => setCircFilter(e.target.value as "all" | "public" | "internal")} className={`${inputCls} sm:w-48`}>
              <option value="all">All announcements</option>
              <option value="public">Authorised public</option>
              <option value="internal">Internal only</option>
            </select>
          </div>
          {filteredCirculars.length === 0 ? (
            <Empty>No school announcements match this filter.</Empty>
          ) : (
            <Table head={["Announcement", "Audience", "Public status", "Actions"]}>
              {filteredCirculars.map((c) => {
                const isPub = Boolean(c.public_slug && !c.withdrawn_at);
                const eligible = c.status === "published" && c.audience_roles.includes("all");
                return (
                  <tr key={c.id}>
                    <Td>
                      <div className="font-medium text-adm-navy">{c.title}</div>
                      <div className="text-xs text-adm-mute">{c.category ?? "General"} · Published {formatDateTime(c.publish_at)}</div>
                    </Td>
                    <Td className="text-xs">{c.audience_roles.join(", ") || "—"}</Td>
                    <Td>
                      {isPub ? (
                        <div>
                          <Badge tone="ok">Live on website</Badge>
                          <div className="mt-1 text-[11px] text-adm-mute">/{c.public_slug}</div>
                        </div>
                      ) : (
                        <Badge tone="neutral">Internal only</Badge>
                      )}
                    </Td>
                    <Td>
                      {principal ? (
                        isPub ? (
                          <button type="button" disabled={busyId === c.id} onClick={() => { setModalText(""); setModalAction({ kind: "withdraw_circular", item: c }); }} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50">
                            Withdraw
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === c.id || !eligible}
                            title={eligible ? "Publish to school website" : "Must be published and addressed to 'all'"}
                            onClick={() => void callApi(`/api/v1/site/circulars/${c.id}/authorise`, {}, `Authorised "${c.title}" for public website.`, c.id)}
                            className={btnGold}
                          >
                            Authorise public
                          </button>
                        )
                      ) : (
                        <span className="text-xs text-adm-mute">Principal only</span>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Card>
      ) : null}

      {/* TAB 3: CBSE MANDATORY DISCLOSURES */}
      {tab === "disclosures" ? (
        <div className="space-y-5">
          {discStatus ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Card><Stat label="Total items" value={discStatus.items} /></Card>
              <Card><Stat label="Live approved" value={discStatus.live} tone="ok" /></Card>
              <Card><Stat label="Awaiting approval" value={discStatus.awaiting_approval} tone={discStatus.awaiting_approval > 0 ? "warn" : undefined} /></Card>
              <Card><Stat label="Expired" value={discStatus.expired} tone={discStatus.expired > 0 ? "bad" : undefined} /></Card>
              <Card><Stat label="Withdrawn" value={discStatus.withdrawn} /></Card>
            </div>
          ) : null}

          <Card title="CBSE mandatory public disclosure approvals">
            <p className="mb-4 text-xs text-adm-mute">
              Approvals are bound to a content hash: any later edit to a disclosure automatically hides it until a Principal re-approves. Only <code>https://</code> document links can be marked public; private evidence files stay private.
            </p>
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <input type="search" value={discSearch} onChange={(e) => setDiscSearch(e.target.value)} placeholder="Search by section, label or key…" className={`${inputCls} sm:max-w-xs`} />
              <select value={discFilter} onChange={(e) => setDiscFilter(e.target.value as "all" | "approved" | "pending" | "withdrawn")} className={`${inputCls} sm:w-48`}>
                <option value="all">All statuses</option>
                <option value="approved">Approved</option>
                <option value="pending">Awaiting approval</option>
                <option value="withdrawn">Withdrawn</option>
              </select>
            </div>
            {filteredDisclosures.length === 0 ? (
              <Empty>No disclosure items found.</Empty>
            ) : (
              <Table head={["Section / Item", "Document", "Publication state", "Actions"]}>
                {filteredDisclosures.map((d) => {
                  const hasHttps = Boolean(d.document_url && d.document_url.startsWith("https://"));
                  const docPublic = discDocPublic[d.id] ?? d.document_public;
                  return (
                    <tr key={d.id}>
                      <Td>
                        <div className="font-medium text-adm-navy">{d.label}</div>
                        <div className="text-xs text-adm-mute">Section {d.section} · <code>{d.item_key}</code></div>
                      </Td>
                      <Td className="text-xs">
                        {hasHttps ? (
                          <label className="inline-flex items-center gap-1.5 text-adm-ink">
                            <input
                              type="checkbox"
                              checked={docPublic}
                              disabled={!principal}
                              onChange={(e) => setDiscDocPublic((prev) => ({ ...prev, [d.id]: e.target.checked }))}
                            />
                            Publish HTTPS link
                          </label>
                        ) : (
                          <span className="text-adm-mute">{d.document_url ? "Private evidence (not public)" : "No document"}</span>
                        )}
                      </Td>
                      <Td>
                        <Badge tone={d.pub_state === "approved" ? "ok" : d.pub_state === "withdrawn" ? "bad" : "warn"}>
                          {d.pub_state ?? "awaiting approval"}
                        </Badge>
                      </Td>
                      <Td>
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
                              className={btnGold}
                            >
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
                                className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                              >
                                Withdraw
                              </button>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-adm-mute">Principal only</span>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Card>
        </div>
      ) : null}

      {/* ACTION MODAL */}
      {modalAction ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-label="Publishing action">
          <form onSubmit={submitModal} className="w-full max-w-md rounded-2xl border border-adm-line bg-white p-5 shadow-xl space-y-4">
            <h3 className="text-lg font-semibold text-adm-navy">
              {modalAction.kind === "decision" ? `${modalAction.action.toUpperCase()} revision v${modalAction.rev.revision_no}` : null}
              {modalAction.kind === "emergency" ? `Emergency publish v${modalAction.rev.revision_no}` : null}
              {modalAction.kind === "schedule" ? `Schedule revision v${modalAction.rev.revision_no}` : null}
              {modalAction.kind === "rename" ? `Rename /${modalAction.page.slug}` : null}
              {modalAction.kind === "unpublish" ? `Unpublish /${modalAction.page.slug}` : null}
              {modalAction.kind === "rollback" ? `Rollback to v${modalAction.rev.revision_no}` : null}
              {modalAction.kind === "withdraw_circular" ? `Withdraw circular` : null}
              {modalAction.kind === "withdraw_disclosure" ? `Withdraw disclosure` : null}
            </h3>

            {modalAction.kind === "schedule" ? (
              <div className="space-y-3">
                <Field label="Publish at (local time)">
                  <input type="datetime-local" value={modalPublishAt} onChange={(e) => setModalPublishAt(e.target.value)} className={inputCls} required />
                </Field>
                <Field label="Optional unpublish / expiry time">
                  <input type="datetime-local" value={modalUnpublishAt} onChange={(e) => setModalUnpublishAt(e.target.value)} className={inputCls} />
                </Field>
              </div>
            ) : (
              <Field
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
                  className={inputCls}
                  required={modalAction.kind !== "decision" && modalAction.kind !== "unpublish"}
                />
              </Field>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalAction(null)} className={btnGhost}>Cancel</button>
              <button type="submit" disabled={busyId !== null} className={btnPrimary}>
                {busyId ? "Working…" : "Confirm"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
