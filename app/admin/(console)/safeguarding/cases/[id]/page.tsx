"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ASSIGN_REASONS,
  CASE_DOC_KINDS,
  CLOSE_REASONS,
  ENTRY_KINDS,
  ENTRY_SOURCES,
  ESCALATE_REASONS,
  formatDateTime,
  formatLabel,
  isHighPriorityCase,
  m34SafeguardingApi,
  m34SupportApi,
  M34ApiError,
  REOPEN_REASONS,
  shortId,
  TRIAGE_REASONS,
  URGENCY_LEVELS,
  type AssignReason,
  type CaseDocKind,
  type CloseReason,
  type EntryKind,
  type EntrySource,
  type EscalateReason,
  type LinkedDocument,
  type ReopenReason,
  type SafeguardingCaseDetail,
  type SpOption,
  type TriageReason,
  type UrgencyLevel,
} from "../../../student-support/_lib/api";
import {
  AccessLevelBadge,
  BreakGlassReadOnlyBanner,
  CaseStatusBadge,
  SgConfirmDialog,
  SgConflictBanner,
  SgEmptyState,
  SgErrorBanner,
  SgJourneyStepper,
  SgNoticeBanner,
  SgPanel,
  SgRestrictedAccessNotice,
  UrgencyBadge,
  type SgJourneyStep,
} from "../../_components/SafeguardingUI";

export default function RestrictedSafeguardingCaseDetailPage() {
  const params = useParams();
  const caseId = String(params?.id || "");

  const [detail, setDetail] = useState<SafeguardingCaseDetail | null>(null);
  const [docs, setDocs] = useState<LinkedDocument[]>([]);
  const [categories, setCategories] = useState<SpOption[]>([]);
  const [riskLevels, setRiskLevels] = useState<SpOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [entryFilter, setEntryFilter] = useState<"all" | EntryKind>("all");
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);

  // Triage state
  const [triCat, setTriCat] = useState("");
  const [triRisk, setTriRisk] = useState("");
  const [triUrgency, setTriUrgency] = useState<UrgencyLevel>("routine");
  const [triReview, setTriReview] = useState("");
  const [triReason, setTriReason] = useState<TriageReason>("initial_triage");
  const [triNote, setTriNote] = useState("");

  // Assign state
  const [assignLead, setAssignLead] = useState("");
  const [assignReason, setAssignReason] = useState<AssignReason>("lead_assigned");
  const [assignNote, setAssignNote] = useState("");

  // Escalate state
  const [escReason, setEscReason] = useState<EscalateReason>("threshold_met");
  const [escExternal, setEscExternal] = useState(false);
  const [escUrgency, setEscUrgency] = useState<"urgent" | "immediate">("urgent");
  const [escM22Ref, setEscM22Ref] = useState("");
  const [escNote, setEscNote] = useState("");

  // Close / Reopen state
  const [closeReason, setCloseReason] = useState<CloseReason>("actions_complete");
  const [closeNote, setCloseNote] = useState("");
  const [reopenReason, setReopenReason] = useState<ReopenReason>("new_information");
  const [reopenNote, setReopenNote] = useState("");

  // Append-only Entry & Correction state
  const [entryKind, setEntryKind] = useState<EntryKind>("follow_up");
  const [entrySource, setEntrySource] = useState<EntrySource>("staff");
  const [entryBody, setEntryBody] = useState("");
  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [correctionBody, setCorrectionBody] = useState("");

  // Follow-up Action state
  const [actionBody, setActionBody] = useState("");
  const [actionOwner, setActionOwner] = useState("");
  const [actionDue, setActionDue] = useState("");

  // Lead-only Access Grant state
  const [grantUser, setGrantUser] = useState("");
  const [grantRole, setGrantRole] = useState<"investigator" | "reviewer">("reviewer");
  const [grantExpiry, setGrantExpiry] = useState("");
  const [grantNote, setGrantNote] = useState("");

  // M25 Document Link state
  const [docId, setDocId] = useState("");
  const [docKind, setDocKind] = useState<CaseDocKind>("evidence");

  const load = useCallback(async () => {
    if (!caseId) return;
    setLoading(true);
    setError(null);
    try {
      const c = await m34SafeguardingApi.getCase(caseId);
      setDetail(c);
      setTriCat(c.category_id || "");
      setTriRisk(c.risk_level_id || "");
      setTriUrgency(c.urgency);
      setTriReview(c.review_date || "");

      const [dRes, catRes, riskRes] = await Promise.allSettled([
        m34SafeguardingApi.listCaseDocuments(caseId),
        m34SupportApi.listOptions("concern_category"),
        m34SupportApi.listOptions("risk_level"),
      ]);
      setDocs(dRes.status === "fulfilled" ? dRes.value : []);
      setCategories(catRes.status === "fulfilled" ? catRes.value : []);
      setRiskLevels(riskRes.status === "fulfilled" ? riskRes.value : []);
    } catch (e) {
      setDetail(null);
      setError(
        e instanceof M34ApiError && e.status === 403
          ? "Not permitted."
          : e instanceof M34ApiError
            ? e.message
            : "Not permitted.",
      );
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function run(fn: () => Promise<void>, success: string) {
    setBusy(true);
    setError(null);
    setConflictMsg(null);
    setNotice(null);
    try {
      await fn();
      setNotice(success);
      await load();
    } catch (e) {
      if (e instanceof M34ApiError && e.status === 409) {
        setConflictMsg(e.message || "This case was updated concurrently. Reload the latest version before retrying.");
      } else {
        setError(e instanceof M34ApiError ? e.message : "Action could not be completed.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="sg-stack">
        <SgEmptyState message="Loading restricted case record…" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="sg-stack">
        <SgRestrictedAccessNotice />
      </div>
    );
  }

  const access = detail.your_access;
  const isGlass = access === "glass";
  const isReadOnly = access === "read" || isGlass;
  const canWrite = (access === "lead" || access === "work") && detail.status !== "closed";
  const isLead = access === "lead";
  const highPriority = isHighPriorityCase(detail, riskLevels);
  const openActionsCount = detail.actions.filter((a) => a.status === "open").length;
  const canCloseThisCase = canWrite && detail.status !== "new" && (!highPriority || isLead);

  const journeySteps: SgJourneyStep[] = [
    {
      id: "intake",
      label: "Intake Receipt",
      description: `Case ${detail.case_no} recorded`,
      state: "done",
    },
    {
      id: "triage",
      label: "Triage & Risk",
      description: detail.status === "new" ? "Awaiting classification" : `${formatLabel(detail.urgency)} urgency`,
      state: detail.status === "new" ? "current" : "done",
    },
    {
      id: "lead",
      label: "Lead & Team",
      description: detail.lead_user_id ? `Lead ${shortId(detail.lead_user_id)}` : "Unassigned",
      state: detail.lead_user_id ? "done" : detail.status === "new" ? "upcoming" : "current",
    },
    {
      id: "chronology",
      label: "Chronology",
      description: `${detail.entries.length} immutable entr${detail.entries.length === 1 ? "y" : "ies"}`,
      state: detail.status === "closed" ? "done" : detail.entries.length > 0 ? "current" : "upcoming",
    },
    {
      id: "actions",
      label: "Actions / Escalation",
      description: openActionsCount > 0 ? `${openActionsCount} open action(s)` : detail.status === "escalated" ? "Escalated" : "Clear",
      state: detail.status === "closed" ? "done" : openActionsCount > 0 || detail.status === "escalated" ? "current" : "upcoming",
    },
    {
      id: "closure",
      label: "Review & Closure",
      description: detail.status === "closed" ? "Closed with authority" : highPriority ? "Lead-only closure" : "Pending review",
      state: detail.status === "closed" ? "done" : "upcoming",
    },
  ];

  const filteredEntries =
    entryFilter === "all" ? detail.entries : detail.entries.filter((e) => e.kind === entryFilter);

  return (
    <div className="sg-stack">
      {isGlass ? <BreakGlassReadOnlyBanner /> : null}
      <SgConflictBanner message={conflictMsg} onReload={() => void load()} />
      <SgErrorBanner message={error} />
      <SgNoticeBanner message={notice} />

      <SgJourneyStepper label="Safeguarding case management lifecycle" steps={journeySteps} />

      <div className="sg-banner sg-banner-neutral" role="note">
        <strong>Privacy & Authorization Boundary:</strong> Backend RLS and RPC rules enforce every read and write. Named subjects are excluded from all views. Notification previews never include case narratives or student identities.
      </div>

      <SgPanel
        title={`Case ${detail.case_no}`}
        subtitle={`Version v${detail.version} · Reporter Kind: ${formatLabel(detail.reporter_kind)}${isLead && detail.reporter_user_id ? ` · Reporter User: ${shortId(detail.reporter_user_id)}` : ""} · Reopened: ${detail.reopened_count}`}
        actions={
          <>
            <UrgencyBadge urgency={detail.urgency} />
            <CaseStatusBadge status={detail.status} />
            <AccessLevelBadge level={access} />
            {!detail.acknowledged ? (
              <button
                type="button"
                className="sg-btn sg-btn-gold sg-btn-sm"
                disabled={busy}
                onClick={() =>
                  void run(
                    async () => {
                      await m34SafeguardingApi.acknowledgeCase(detail.id);
                    },
                    "Case acknowledgement recorded in sg_acks and sg_audit.",
                  )
                }
              >
                Acknowledge Receipt
              </button>
            ) : (
              <span className="sg-badge sg-badge-green">Acknowledged</span>
            )}
            <Link href="/admin/safeguarding" className="sg-btn sg-btn-outline sg-btn-sm">
              Queue
            </Link>
          </>
        }
      >
        <div className="sg-kpi-grid">
          <div className="sg-kpi">
            <div className="sg-kpi-label">Assigned Lead</div>
            <div className="sg-mono" style={{ marginTop: "0.3rem" }}>{shortId(detail.lead_user_id)}</div>
          </div>
          <div className="sg-kpi">
            <div className="sg-kpi-label">Student UUID</div>
            <div className="sg-mono" style={{ marginTop: "0.3rem" }}>{shortId(detail.student_id)}</div>
          </div>
          <div className="sg-kpi">
            <div className="sg-kpi-label">Review Date</div>
            <div className="sg-tabular" style={{ marginTop: "0.3rem", fontWeight: 600 }}>{detail.review_date || "Not set"}</div>
          </div>
          <div className="sg-kpi">
            <div className="sg-kpi-label">High-Priority Gate</div>
            <div style={{ marginTop: "0.3rem", fontSize: "0.82rem", fontWeight: 600 }}>
              {highPriority ? "Lead-Only Closure Required" : "Standard"}
            </div>
          </div>
          <div className="sg-kpi">
            <div className="sg-kpi-label">Opaque M22 Pointer</div>
            <div className="sg-mono" style={{ marginTop: "0.3rem" }}>
              {detail.m22_referral_id ? shortId(detail.m22_referral_id) : "None"}
            </div>
          </div>
        </div>
        {detail.closure_reason ? (
          <div className="sg-banner sg-banner-neutral" style={{ marginTop: "0.8rem" }}>
            <strong>Closure Record ({formatDateTime(detail.closed_at)}):</strong> {detail.closure_reason}
          </div>
        ) : null}
      </SgPanel>

      {/* Append-Only Case Entries Timeline */}
      <SgPanel
        title={`Investigation Chronology (${detail.entries.length} immutable entries)`}
        subtitle="Time-stamped, attributed chronology distinguishing reported facts, observations, external agency contacts, and appended corrections. Historical entries are never silently edited."
      >
        <div className="sg-stack">
          <div className="sg-filter-pills" role="group" aria-label="Filter chronology by entry kind">
            <button
              type="button"
              className={`sg-pill ${entryFilter === "all" ? "sg-pill-active" : ""}`}
              aria-pressed={entryFilter === "all"}
              onClick={() => setEntryFilter("all")}
            >
              All ({detail.entries.length})
            </button>
            {ENTRY_KINDS.map((k) => {
              const count = detail.entries.filter((e) => e.kind === k).length;
              return (
                <button
                  key={k}
                  type="button"
                  className={`sg-pill ${entryFilter === k ? "sg-pill-active" : ""}`}
                  aria-pressed={entryFilter === k}
                  onClick={() => setEntryFilter(k)}
                >
                  {formatLabel(k)} ({count})
                </button>
              );
            })}
          </div>

          {filteredEntries.length === 0 ? (
            <SgEmptyState message="No chronology entries match the selected filter." />
          ) : (
            <div className="sg-timeline" role="list" aria-label="Case investigation chronology">
              {filteredEntries.map((e) => {
                const kindClass =
                  e.kind === "correction"
                    ? "sg-entry-correction"
                    : e.kind === "disclosure" || e.kind === "concern_statement"
                      ? "sg-entry-disclosure"
                      : e.kind === "observation"
                        ? "sg-entry-observation"
                        : e.kind === "referral"
                          ? "sg-entry-agency"
                          : e.kind === "review_outcome" || e.kind === "action_taken"
                            ? "sg-entry-decision"
                            : "";
                const kindLabel =
                  e.kind === "disclosure" ? "Reported Fact · Disclosure" : formatLabel(e.kind);
                return (
              <article
                key={e.id}
                role="listitem"
                className={`sg-timeline-item sg-entry ${kindClass}`}
              >
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0.5rem", marginBottom: "0.45rem" }}>
                  <div className="sg-row-actions">
                    <span className="sg-badge sg-badge-deep">{kindLabel}</span>
                    <span className="sg-badge sg-badge-closed">Provenance: {formatLabel(e.source)}</span>
                    <span className="sg-badge sg-badge-closed" title="Append-only record">
                      <span aria-hidden="true">■</span> Immutable
                    </span>
                    {e.corrects_entry_id ? (
                      <span className="sg-badge sg-badge-glass">
                        Appended correction for {shortId(e.corrects_entry_id)}
                      </span>
                    ) : null}
                  </div>
                  <div style={{ fontSize: "0.75rem", color: "#475569" }}>
                    Author <span className="sg-mono">{shortId(e.author_user_id)}</span> · <time dateTime={e.created_at}>{formatDateTime(e.created_at)}</time>
                  </div>
                </div>
                <p style={{ margin: 0, fontSize: "0.86rem", whiteSpace: "pre-wrap", lineHeight: 1.55 }}>{e.body}</p>
                {canWrite && e.kind !== "correction" ? (
                  <div style={{ marginTop: "0.55rem" }}>
                    {correctingId === e.id ? (
                      <div className="sg-stack" style={{ gap: "0.45rem" }}>
                        <textarea
                          className="sg-textarea"
                          placeholder="Attributed factual correction (original entry remains intact)…"
                          value={correctionBody}
                          onChange={(ev) => setCorrectionBody(ev.target.value)}
                        />
                        <div className="sg-row-actions">
                          <button
                            type="button"
                            className="sg-btn sg-btn-primary sg-btn-sm"
                            disabled={busy || correctionBody.trim().length < 3}
                            onClick={() =>
                              void run(
                                async () => {
                                  await m34SafeguardingApi.correctEntry(detail.id, {
                                    entry_id: e.id,
                                    body: correctionBody.trim(),
                                  });
                                  setCorrectingId(null);
                                  setCorrectionBody("");
                                },
                                "Attributed correction entry appended.",
                              )
                            }
                          >
                            Append Correction
                          </button>
                          <button
                            type="button"
                            className="sg-btn sg-btn-outline sg-btn-sm"
                            onClick={() => {
                              setCorrectingId(null);
                              setCorrectionBody("");
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="sg-btn sg-btn-outline sg-btn-sm"
                        onClick={() => setCorrectingId(e.id)}
                      >
                        Append Correction
                      </button>
                    )}
                  </div>
                ) : null}
              </article>
                );
              })}
            </div>
          )}

          {canWrite ? (
            <div className="sg-panel" style={{ background: "#f8fafc" }}>
              <h3 style={{ margin: "0 0 0.65rem", fontSize: "0.9rem" }}>Append New Entry</h3>
              <div className="sg-form-grid">
                <div className="sg-field">
                  <label className="sg-label">Entry Kind</label>
                  <select className="sg-select" value={entryKind} onChange={(e) => setEntryKind(e.target.value as EntryKind)}>
                    {ENTRY_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {formatLabel(k)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sg-field">
                  <label className="sg-label">Provenance Source</label>
                  <select className="sg-select" value={entrySource} onChange={(e) => setEntrySource(e.target.value as EntrySource)}>
                    {ENTRY_SOURCES.map((s) => (
                      <option key={s} value={s}>
                        {formatLabel(s)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="sg-field" style={{ marginTop: "0.6rem" }}>
                <label className="sg-label">Factual Entry Text (min 3 chars)</label>
                <textarea className="sg-textarea" value={entryBody} onChange={(e) => setEntryBody(e.target.value)} maxLength={4000} />
              </div>
              <div className="sg-row-actions" style={{ marginTop: "0.6rem" }}>
                <button
                  type="button"
                  className="sg-btn sg-btn-primary sg-btn-sm"
                  disabled={busy || entryBody.trim().length < 3}
                  onClick={() =>
                    void run(
                      async () => {
                        await m34SafeguardingApi.addEntry(detail.id, {
                          kind: entryKind,
                          source: entrySource,
                          body: entryBody.trim(),
                        });
                        setEntryBody("");
                      },
                      "Attributed entry appended to case record.",
                    )
                  }
                >
                  Append Entry
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </SgPanel>

      {/* Workflow Operations — Strictly Hidden in Read-Only / Break-Glass Mode */}
      {!isReadOnly ? (
        <div className="sg-grid-2">
          {canWrite ? (
            <SgPanel title="Triage & Risk Classification" subtitle="Uses school-configured concern categories and risk levels (rank >= 70 enforces lead-only closure).">
              <div className="sg-stack">
                <div className="sg-form-grid">
                  <div className="sg-field">
                    <label className="sg-label">Concern Category</label>
                    <select className="sg-select" value={triCat} onChange={(e) => setTriCat(e.target.value)}>
                      <option value="">Unclassified</option>
                      {categories.filter((o) => o.active).map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sg-field">
                    <label className="sg-label">Risk Level</label>
                    <select className="sg-select" value={triRisk} onChange={(e) => setTriRisk(e.target.value)}>
                      <option value="">Unclassified</option>
                      {riskLevels.filter((o) => o.active).map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} (rank {o.rank}{o.rank >= 70 ? " · High Priority" : ""})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sg-field">
                    <label className="sg-label">Urgency</label>
                    <select className="sg-select" value={triUrgency} onChange={(e) => setTriUrgency(e.target.value as UrgencyLevel)}>
                      {URGENCY_LEVELS.map((u) => (
                        <option key={u} value={u}>
                          {formatLabel(u)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sg-field">
                    <label className="sg-label">Review Date</label>
                    <input type="date" className="sg-input" value={triReview} onChange={(e) => setTriReview(e.target.value)} />
                  </div>
                  <div className="sg-field">
                    <label className="sg-label">Reason Code</label>
                    <select className="sg-select" value={triReason} onChange={(e) => setTriReason(e.target.value as TriageReason)}>
                      {TRIAGE_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {formatLabel(r)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="sg-field">
                  <label className="sg-label">Decision Note</label>
                  <input className="sg-input" value={triNote} onChange={(e) => setTriNote(e.target.value)} maxLength={500} />
                </div>
                <button
                  type="button"
                  className="sg-btn sg-btn-primary sg-btn-sm"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      async () => {
                        await m34SafeguardingApi.triageCase(detail.id, {
                          category_id: triCat || undefined,
                          risk_level_id: triRisk || undefined,
                          urgency: triUrgency,
                          review_date: triReview || undefined,
                          reason_code: triReason,
                          note: triNote.trim() || undefined,
                          expected_version: detail.version,
                        });
                        setTriNote("");
                      },
                      "Case triage and risk classification saved.",
                    )
                  }
                >
                  Save Triage Decision
                </button>
              </div>
            </SgPanel>
          ) : null}

          {canWrite ? (
            <SgPanel title="Escalation & External / M22 Opaque Pointer" subtitle="M34 stores only an opaque m22_referral_id pointer — no health content crosses modules.">
              <div className="sg-stack">
                <div className="sg-form-grid">
                  <div className="sg-field">
                    <label className="sg-label">Reason Code</label>
                    <select className="sg-select" value={escReason} onChange={(e) => setEscReason(e.target.value as EscalateReason)}>
                      {ESCALATE_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {formatLabel(r)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sg-field">
                    <label className="sg-label">Escalated Urgency</label>
                    <select className="sg-select" value={escUrgency} onChange={(e) => setEscUrgency(e.target.value as "urgent" | "immediate")}>
                      <option value="urgent">Urgent</option>
                      <option value="immediate">Immediate</option>
                    </select>
                  </div>
                </div>
                <div className="sg-field">
                  <label className="sg-label">Opaque M22 Referral UUID (optional)</label>
                  <input className="sg-input" value={escM22Ref} onChange={(e) => setEscM22Ref(e.target.value)} placeholder="Optional opaque M22 reference UUID" />
                </div>
                <div className="sg-field">
                  <label className="sg-label">Escalation Note</label>
                  <input className="sg-input" value={escNote} onChange={(e) => setEscNote(e.target.value)} maxLength={500} />
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.8rem" }}>
                  <input type="checkbox" checked={escExternal} onChange={(e) => setEscExternal(e.target.checked)} />
                  Record as external agency referral
                </label>
                <button
                  type="button"
                  className="sg-btn sg-btn-danger sg-btn-sm"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      async () => {
                        await m34SafeguardingApi.escalateCase(detail.id, {
                          reason_code: escReason,
                          external: escExternal,
                          urgency: escUrgency,
                          m22_referral_id: escM22Ref.trim() || undefined,
                          note: escNote.trim() || undefined,
                        });
                        setEscNote("");
                      },
                      "Case escalated and generic alert issued to campus safeguarding leads.",
                    )
                  }
                >
                  Escalate Case
                </button>
              </div>
            </SgPanel>
          ) : null}

          {isLead && detail.status !== "closed" ? (
            <SgPanel title="Assign Case Lead / Officer (Lead Only)" subtitle="Refuses the named subject and the reporter automatically (conflict of interest).">
              <div className="sg-stack">
                <div className="sg-form-grid">
                  <div className="sg-field">
                    <label className="sg-label">Assignee User UUID *</label>
                    <input className="sg-input" value={assignLead} onChange={(e) => setAssignLead(e.target.value)} placeholder="Safeguarding duty holder UUID" />
                  </div>
                  <div className="sg-field">
                    <label className="sg-label">Reason Code</label>
                    <select className="sg-select" value={assignReason} onChange={(e) => setAssignReason(e.target.value as AssignReason)}>
                      {ASSIGN_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {formatLabel(r)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="sg-field">
                  <label className="sg-label">Assignment Note</label>
                  <input className="sg-input" value={assignNote} onChange={(e) => setAssignNote(e.target.value)} />
                </div>
                <button
                  type="button"
                  className="sg-btn sg-btn-primary sg-btn-sm"
                  disabled={busy || !assignLead.trim()}
                  onClick={() =>
                    void run(
                      async () => {
                        await m34SafeguardingApi.assignCase(detail.id, {
                          lead_user_id: assignLead.trim(),
                          reason_code: assignReason,
                          note: assignNote.trim() || undefined,
                        });
                        setAssignLead("");
                        setAssignNote("");
                      },
                      "Case lead assignment updated.",
                    )
                  }
                >
                  Assign Case
                </button>
              </div>
            </SgPanel>
          ) : null}

          <SgPanel
            title={detail.status === "closed" ? "Reopen Closed Case (Lead Only)" : "Close Case"}
            subtitle={
              detail.status === "closed"
                ? "Reopening requires a Safeguarding Lead, a reason code, and a note of at least 10 characters."
                : highPriority
                  ? "High-priority case (urgent/immediate or risk rank >= 70): ONLY a Safeguarding Lead may close with a reason code and a note of at least 10 characters. All open actions must be closed first."
                  : "Closing requires triage first, zero open actions, a reason code, and a note of at least 10 characters."
            }
          >
            {detail.status === "closed" ? (
              isLead ? (
                <div className="sg-stack">
                  <div className="sg-field">
                    <label className="sg-label">Reopen Reason Code</label>
                    <select className="sg-select" value={reopenReason} onChange={(e) => setReopenReason(e.target.value as ReopenReason)}>
                      {REOPEN_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {formatLabel(r)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sg-field">
                    <label className="sg-label">Reopen Note (min 10 characters) *</label>
                    <textarea className="sg-textarea" value={reopenNote} onChange={(e) => setReopenNote(e.target.value)} />
                  </div>
                  <button
                    type="button"
                    className="sg-btn sg-btn-gold sg-btn-sm"
                    disabled={busy || reopenNote.trim().length < 10}
                    onClick={() =>
                      void run(
                        async () => {
                          await m34SafeguardingApi.reopenCase(detail.id, {
                            reason_code: reopenReason,
                            note: reopenNote.trim(),
                          });
                          setReopenNote("");
                        },
                        "Case reopened and leads alerted generically.",
                      )
                    }
                  >
                    Reopen Case
                  </button>
                </div>
              ) : (
                <SgEmptyState message="Only a Safeguarding Lead can reopen a closed case." />
              )
            ) : !canCloseThisCase ? (
              <SgEmptyState
                message={
                  detail.status === "new"
                    ? "Triage the case before closing it."
                    : "High-priority cases can only be closed by an authorised Safeguarding Lead."
                }
              />
            ) : (
              <div className="sg-stack">
                {openActionsCount > 0 ? (
                  <div className="sg-banner sg-banner-error">
                    {openActionsCount} open action(s) remain. Complete or cancel all open actions before closing (the database refuses closure with HTTP 409 otherwise).
                  </div>
                ) : null}
                <div className="sg-field">
                  <label className="sg-label">Closure Reason Code</label>
                  <select className="sg-select" value={closeReason} onChange={(e) => setCloseReason(e.target.value as CloseReason)}>
                    {CLOSE_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {formatLabel(r)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sg-field">
                  <label className="sg-label">Closing Note (minimum 10 characters) *</label>
                  <textarea className="sg-textarea" value={closeNote} onChange={(e) => setCloseNote(e.target.value)} />
                </div>
                <button
                  type="button"
                  className="sg-btn sg-btn-primary sg-btn-sm"
                  disabled={busy || openActionsCount > 0 || closeNote.trim().length < 10}
                  onClick={() => setConfirmCloseOpen(true)}
                >
                  Review & Close Case
                </button>
                <SgConfirmDialog
                  open={confirmCloseOpen}
                  title={highPriority ? "Confirm High-Priority Safeguarding Closure (Lead Only)" : "Confirm Safeguarding Case Closure"}
                  body={`You are closing Case ${detail.case_no} with reason "${formatLabel(closeReason)}". All active investigator grants will end immediately and this decision will be permanently recorded in sg_decisions and sg_audit.`}
                  confirmLabel="Confirm & Close Case"
                  busy={busy}
                  danger={highPriority}
                  onCancel={() => setConfirmCloseOpen(false)}
                  onConfirm={() => {
                    setConfirmCloseOpen(false);
                    void run(
                      async () => {
                        await m34SafeguardingApi.closeCase(detail.id, {
                          reason_code: closeReason,
                          note: closeNote.trim(),
                        });
                        setCloseNote("");
                      },
                      "Case closed and active investigator grants ended.",
                    );
                  }}
                />
              </div>
            )}
          </SgPanel>
        </div>
      ) : null}

      {/* Follow-Up Actions & Decisions Timeline */}
      <div className="sg-grid-2">
        <SgPanel title={`Follow-Up Actions (${detail.actions.length})`} subtitle="All open actions must be completed or cancelled before closure.">
          <div className="sg-stack">
            {detail.actions.length === 0 ? (
              <SgEmptyState message="No follow-up actions recorded." />
            ) : (
              <table className="sg-table">
                <thead>
                  <tr>
                    <th>Action</th>
                    <th>Due</th>
                    <th>Status</th>
                    {canWrite ? <th>Update</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {detail.actions.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <div>{a.body}</div>
                        <div style={{ fontSize: "0.72rem", color: "#64748b" }}>
                          Owner: <span className="sg-mono">{shortId(a.owner_user_id)}</span>
                        </div>
                      </td>
                      <td className="sg-tabular">{a.due_on}</td>
                      <td>
                        <CaseStatusBadge status={a.status} />
                      </td>
                      {canWrite ? (
                        <td>
                          {a.status === "open" ? (
                            <div className="sg-row-actions">
                              <button
                                type="button"
                                className="sg-btn sg-btn-primary sg-btn-sm"
                                disabled={busy}
                                onClick={() =>
                                  void run(
                                    async () => {
                                      await m34SafeguardingApi.saveAction(detail.id, { id: a.id, status: "done" });
                                    },
                                    "Action marked done.",
                                  )
                                }
                              >
                                Done
                              </button>
                              <button
                                type="button"
                                className="sg-btn sg-btn-outline sg-btn-sm"
                                disabled={busy}
                                onClick={() =>
                                  void run(
                                    async () => {
                                      await m34SafeguardingApi.saveAction(detail.id, { id: a.id, status: "cancelled" });
                                    },
                                    "Action cancelled.",
                                  )
                                }
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {canWrite ? (
              <div className="sg-form-grid">
                <input className="sg-input" placeholder="Action description *" value={actionBody} onChange={(e) => setActionBody(e.target.value)} />
                <input className="sg-input" placeholder="Owner UUID (safeguarding duty) *" value={actionOwner} onChange={(e) => setActionOwner(e.target.value)} />
                <input type="date" className="sg-input" value={actionDue} onChange={(e) => setActionDue(e.target.value)} />
                <button
                  type="button"
                  className="sg-btn sg-btn-primary sg-btn-sm"
                  disabled={busy || actionBody.trim().length < 3 || !actionOwner.trim() || !actionDue}
                  onClick={() =>
                    void run(
                      async () => {
                        await m34SafeguardingApi.saveAction(detail.id, {
                          body: actionBody.trim(),
                          owner_user_id: actionOwner.trim(),
                          due_on: actionDue,
                        });
                        setActionBody("");
                        setActionOwner("");
                        setActionDue("");
                      },
                      "Follow-up action added.",
                    )
                  }
                >
                  Add Action
                </button>
              </div>
            ) : null}
          </div>
        </SgPanel>

        <SgPanel title={`Immutable Decisions Trail (${detail.decisions.length})`} subtitle="M34 owns safeguarding decisions directly (M29 has no safeguarding adapter).">
          {detail.decisions.length === 0 ? (
            <SgEmptyState message="No decisions recorded." />
          ) : (
            <table className="sg-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Decision</th>
                  <th>Reason Code</th>
                  <th>Transition</th>
                </tr>
              </thead>
              <tbody>
                {detail.decisions.map((d) => (
                  <tr key={d.id}>
                    <td className="sg-tabular">{formatDateTime(d.created_at)}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{formatLabel(d.kind)}</div>
                      {d.note ? <div style={{ fontSize: "0.75rem", color: "#475569" }}>{d.note}</div> : null}
                    </td>
                    <td className="sg-mono">{d.reason_code}</td>
                    <td style={{ fontSize: "0.78rem" }}>
                      {d.from_status || "—"} → {d.to_status || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SgPanel>
      </div>

      {/* Lead-Only Case Access Grants & M25 Case Documents */}
      <div className="sg-grid-2">
        {isLead ? (
          <SgPanel title="Explicit Per-Case Access Grants (Lead Only)" subtitle="Investigator writes; Reviewer reads. Subject and reporter are always refused.">
            <div className="sg-stack">
              {(detail.access ?? []).length === 0 ? (
                <SgEmptyState message="No explicit investigator or reviewer grants active." />
              ) : (
                <table className="sg-table">
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Role</th>
                      <th>Expires</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail.access ?? []).map((x) => (
                      <tr key={x.id}>
                        <td className="sg-mono">{shortId(x.user_id)}</td>
                        <td>{formatLabel(x.role)}</td>
                        <td className="sg-tabular">{x.expires_at ? formatDateTime(x.expires_at) : "Until closed"}</td>
                        <td>
                          <button
                            type="button"
                            className="sg-btn sg-btn-outline sg-btn-sm"
                            disabled={busy}
                            onClick={() =>
                              void run(
                                async () => {
                                  await m34SafeguardingApi.endAccess(detail.id, x.id);
                                },
                                "Case access grant ended.",
                              )
                            }
                          >
                            Revoke
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {detail.status !== "closed" ? (
                <div className="sg-form-grid">
                  <input className="sg-input" placeholder="Staff User UUID *" value={grantUser} onChange={(e) => setGrantUser(e.target.value)} />
                  <select className="sg-select" value={grantRole} onChange={(e) => setGrantRole(e.target.value as "investigator" | "reviewer")}>
                    <option value="reviewer">Reviewer (read-only)</option>
                    <option value="investigator">Investigator (write)</option>
                  </select>
                  <input type="datetime-local" className="sg-input" value={grantExpiry} onChange={(e) => setGrantExpiry(e.target.value)} />
                  <input className="sg-input" placeholder="Justification note" value={grantNote} onChange={(e) => setGrantNote(e.target.value)} />
                  <button
                    type="button"
                    className="sg-btn sg-btn-primary sg-btn-sm"
                    disabled={busy || !grantUser.trim()}
                    onClick={() =>
                      void run(
                        async () => {
                          await m34SafeguardingApi.grantAccess(detail.id, {
                            user_id: grantUser.trim(),
                            role: grantRole,
                            expires_at: grantExpiry ? new Date(grantExpiry).toISOString() : undefined,
                            note: grantNote.trim() || undefined,
                          });
                          setGrantUser("");
                          setGrantNote("");
                        },
                        "Explicit case access granted.",
                      )
                    }
                  >
                    Grant Access
                  </button>
                </div>
              ) : null}
            </div>
          </SgPanel>
        ) : null}

        <SgPanel title={`M25 Case Documents (${docs.length})`} subtitle="Always re-fetched fresh from M34; M25 download must honour M34 parent-case authorisation. Never use unprotected download URLs.">
          <div className="sg-stack">
            {docs.length === 0 ? (
              <SgEmptyState message="No M25 documents linked to this case." />
            ) : (
              <table className="sg-table">
                <thead>
                  <tr>
                    <th>Document UUID</th>
                    <th>Kind</th>
                    <th>Linked</th>
                    {isLead ? <th>Unlink</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {docs.map((d) => (
                    <tr key={d.id}>
                      <td className="sg-mono">{d.document_id}</td>
                      <td>{formatLabel(d.kind)}</td>
                      <td className="sg-tabular">{formatDateTime(d.linked_at)}</td>
                      {isLead ? (
                        <td>
                          <button
                            type="button"
                            className="sg-btn sg-btn-outline sg-btn-sm"
                            disabled={busy}
                            onClick={() =>
                              void run(
                                async () => {
                                  await m34SafeguardingApi.unlinkCaseDocument(detail.id, d.id);
                                },
                                "Case document link removed.",
                              )
                            }
                          >
                            Unlink
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {canWrite ? (
              <div className="sg-form-grid">
                <input className="sg-input" placeholder="M25 Document UUID *" value={docId} onChange={(e) => setDocId(e.target.value)} />
                <select className="sg-select" value={docKind} onChange={(e) => setDocKind(e.target.value as CaseDocKind)}>
                  {CASE_DOC_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {formatLabel(k)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="sg-btn sg-btn-primary sg-btn-sm"
                  disabled={busy || !docId.trim()}
                  onClick={() =>
                    void run(
                      async () => {
                        await m34SafeguardingApi.linkCaseDocument(detail.id, {
                          document_id: docId.trim(),
                          kind: docKind,
                        });
                        setDocId("");
                      },
                      "M25 document linked to case.",
                    )
                  }
                >
                  Link Document
                </button>
              </div>
            ) : null}
          </div>
        </SgPanel>
      </div>
    </div>
  );
}
