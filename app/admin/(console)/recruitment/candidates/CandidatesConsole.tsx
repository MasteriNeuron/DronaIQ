"use client";

import { useEffect, useMemo, useState } from "react";
import {
  generateRecIdempotencyKey,
  PIPELINE_STAGES,
  recApi,
  STAGE_LABELS,
  type ApplicationEventRecord,
  type ApplicationRecord,
  type ApplicationStage,
  type CandidateSource,
  type PostingRecord,
} from "../_lib/api";
import type { RecruitmentDirectory } from "../_lib/directory";
import { EmptyState, InlineBanner, ModalDialog, RecCard, SlideDrawer, StatusBadge } from "../_components/RecUI";

function unwrapList<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && typeof res === "object") {
    const obj = res as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as T[];
  }
  return [];
}

function stageTone(stage: string): "navy" | "gold" | "emerald" | "rose" | "amber" | "sky" | "slate" {
  if (stage === "hired") return "emerald";
  if (stage === "rejected" || stage === "withdrawn") return "rose";
  if (stage === "offer" || stage === "joining") return "gold";
  if (stage === "interview" || stage === "shortlisted") return "sky";
  if (stage === "assessment" || stage === "verification") return "amber";
  return "navy";
}

export function CandidatesConsole({ directory }: { directory: RecruitmentDirectory }) {
  const [viewMode, setViewMode] = useState<"kanban" | "list">("kanban");
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [postings, setPostings] = useState<PostingRecord[]>([]);
  const [postingFilter, setPostingFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Register Candidate Modal
  const [showRegister, setShowRegister] = useState(false);
  const [candName, setCandName] = useState("");
  const [candEmail, setCandEmail] = useState("");
  const [candPhone, setCandPhone] = useState("");
  const [candQual, setCandQual] = useState("");
  const [candExp, setCandExp] = useState("3");
  const [candSource, setCandSource] = useState<CandidateSource>("portal");
  const [candPoolConsent, setCandPoolConsent] = useState(true);
  const [lastRegisteredCandidateId, setLastRegisteredCandidateId] = useState<string>("");
  const [duplicateNotice, setDuplicateNotice] = useState<string | null>(null);

  // Submit Application Modal
  const [showApply, setShowApply] = useState(false);
  const [applyPostingId, setApplyPostingId] = useState("");
  const [applyCandidateId, setApplyCandidateId] = useState("");

  // Screening Modal
  const [showScreen, setShowScreen] = useState(false);
  const [screenPostingId, setScreenPostingId] = useState("");
  const [screenMinExp, setScreenMinExp] = useState("2");
  const [screenQualContains, setScreenQualContains] = useState("");
  const [screenResult, setScreenResult] = useState<Record<string, unknown> | null>(null);

  // Candidate Profile Slide-Over Drawer
  const [selectedApp, setSelectedApp] = useState<ApplicationRecord | null>(null);
  const [piiPurpose, setPiiPurpose] = useState("Candidate screening and interview coordination");
  const [piiData, setPiiData] = useState<Record<string, unknown> | null>(null);
  const [appEvents, setAppEvents] = useState<ApplicationEventRecord[]>([]);
  const [moveTarget, setMoveTarget] = useState<
    "screening" | "shortlisted" | "assessment" | "interview" | "rejected" | "withdrawn" | "talent_pool"
  >("shortlisted");
  const [moveReason, setMoveReason] = useState("");
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [poolTags, setPoolTags] = useState("physics,cbse");
  const [preparedUploadKey, setPreparedUploadKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      recApi.listApplications({ limit: 200 }).catch(() => []),
      recApi.list<PostingRecord>("postings").catch(() => ({ items: [] })),
    ])
      .then(([appRes, postRes]) => {
        if (!active) return;
        setApplications(unwrapList<ApplicationRecord>(appRes));
        setPostings(postRes.items ?? []);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load recruitment pipeline");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applications.filter((a) => {
      if (postingFilter !== "all" && a.posting_id !== postingFilter) return false;
      if (!q) return true;
      return (
        (a.candidate_code ?? "").toLowerCase().includes(q) ||
        (a.application_code ?? a.code ?? "").toLowerCase().includes(q) ||
        (a.qualification ?? "").toLowerCase().includes(q) ||
        a.stage.toLowerCase().includes(q)
      );
    });
  }, [applications, postingFilter, searchQuery]);

  // Detect duplicate candidates across multiple applications
  const candidateAppCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of applications) {
      map.set(a.candidate_id, (map.get(a.candidate_id) ?? 0) + 1);
    }
    return map;
  }, [applications]);

  function openDrawer(app: ApplicationRecord) {
    setSelectedApp(app);
    setPiiData(null);
    setIssuedToken(null);
    setPreparedUploadKey(null);
    setMoveReason("");
    const appId = app.application_id ?? app.id;
    recApi
      .list<ApplicationEventRecord>("application_events", { application_id: appId })
      .then((res) => setAppEvents(res.items ?? []))
      .catch(() => setAppEvents([]));
  }

  async function handleRegisterCandidate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setDuplicateNotice(null);
    try {
      const res = await recApi.registerCandidate({
        full_name: candName.trim(),
        email: candEmail.trim() || null,
        phone: candPhone.trim() || null,
        qualification: candQual.trim() || null,
        experience_years: candExp.trim() ? Number(candExp) : null,
        source: candSource,
        notice_version: "dpdp-rec-v1",
        consent_processing: true,
        consent_talent_pool: candPoolConsent,
        consent_evidence: "Recorded during staff-assisted intake",
      });
      const cid = String(res.candidate_id ?? res.id ?? "");
      if (cid) {
        setLastRegisteredCandidateId(cid);
        setApplyCandidateId(cid);
      }
      if (res.replayed || res.deduplicated || res.existing) {
        setDuplicateNotice(
          `Existing candidate matched by contact details (ID: ${cid.slice(0, 8)}). Duplicate profile prevented.`,
        );
      } else {
        setSuccess(`Candidate registered (ID: ${cid.slice(0, 8)}). You can now submit an application.`);
      }
      setShowRegister(false);
      setCandName("");
      setCandEmail("");
      setCandPhone("");
      setCandQual("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to register candidate");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitApplication(e: React.FormEvent) {
    e.preventDefault();
    if (!applyPostingId || !applyCandidateId.trim()) {
      setError("Select a posting and enter a candidate UUID.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await recApi.submitApplication({
        posting_id: applyPostingId,
        candidate_id: applyCandidateId.trim(),
        answers: {},
        idempotency_key: generateRecIdempotencyKey("rec-app"),
      });
      setShowApply(false);
      setSuccess("Application submitted to pipeline.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to submit application");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleScreen(apply: boolean) {
    if (!screenPostingId) {
      setError("Select a posting to run screening.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await recApi.screenApplications({
        posting_id: screenPostingId,
        min_experience: screenMinExp.trim() ? Number(screenMinExp) : null,
        qualification_contains: screenQualContains.trim() || null,
        apply,
      });
      setScreenResult(res);
      if (apply) {
        setSuccess("Automated screening applied to matching applications.");
        setRefreshTick((t) => t + 1);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to run screening");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevealPii() {
    if (!selectedApp || piiPurpose.trim().length < 5) {
      setError("Provide an audit purpose (at least 5 characters) to read candidate PII.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await recApi.readCandidate(selectedApp.candidate_id, {
        purpose: piiPurpose.trim(),
        include_documents: true,
      });
      setPiiData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to read candidate PII");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMoveStage(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedApp) return;
    const appId = selectedApp.application_id ?? selectedApp.id;
    setSubmitting(true);
    setError(null);
    try {
      await recApi.moveApplication(appId, {
        to_stage: moveTarget,
        reason: moveReason.trim() || undefined,
        expected_version: selectedApp.version,
      });
      setSuccess(`Application moved to ${STAGE_LABELS[moveTarget]}.`);
      setSelectedApp(null);
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to move application stage");
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePrepareUpload() {
    if (!selectedApp) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await recApi.prepareUpload(selectedApp.candidate_id);
      setPreparedUploadKey(res.storage_key);
      setSuccess("Private M25 storage key issued for this candidate.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to prepare upload key");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleIssueToken() {
    if (!selectedApp) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await recApi.issueCandidateToken(selectedApp.candidate_id, {
        purpose: "document_upload",
        application_id: selectedApp.application_id ?? selectedApp.id,
        ttl_hours: 72,
      });
      setIssuedToken(res.token);
      setSuccess("One-time candidate token issued (shown once below).");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to issue token");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEnqueueMessage(
    templateKey: "interview_invited" | "offer_released" | "application_rejected" | "joining_instructions",
  ) {
    if (!selectedApp) return;
    const appId = selectedApp.application_id ?? selectedApp.id;
    setSubmitting(true);
    setError(null);
    try {
      await recApi.enqueueMessage(appId, {
        template_key: templateKey,
        idempotency_key: generateRecIdempotencyKey(`msg-${templateKey}`),
      });
      setSuccess(`Queued "${templateKey}" notification in M18 outbox.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to enqueue notification");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddToTalentPool() {
    if (!selectedApp) return;
    const tags = poolTags
      .split(",")
      .map((t) => t.trim().toLowerCase().replace(/[^a-z0-9_]/g, ""))
      .filter(Boolean);
    setSubmitting(true);
    setError(null);
    try {
      await recApi.addToTalentPool(selectedApp.candidate_id, {
        application_id: selectedApp.application_id ?? selectedApp.id,
        tags,
        note: "Added from recruitment pipeline",
      });
      setSuccess("Candidate added to Talent Pool.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to add to talent pool");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {duplicateNotice ? (
        <InlineBanner tone="warning" message={duplicateNotice} onDismiss={() => setDuplicateNotice(null)} />
      ) : null}
      {success ? <InlineBanner tone="success" message={success} onDismiss={() => setSuccess(null)} /> : null}

      <RecCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              className="rec-input w-56"
              placeholder="Search code, qualification..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <select
              className="rec-select w-auto"
              value={postingFilter}
              onChange={(e) => setPostingFilter(e.target.value)}
            >
              <option value="all">All Postings</option>
              {postings.map((p) => (
                <option key={p.id} value={p.id}>
                  Posting {p.code ?? p.id.slice(0, 8)} ({p.status})
                </option>
              ))}
            </select>
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("kanban")}
                className={`rounded-md px-3 py-1 text-xs font-semibold ${
                  viewMode === "kanban" ? "bg-[#0f1e3c] text-white" : "text-slate-600"
                }`}
              >
                Kanban
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`rounded-md px-3 py-1 text-xs font-semibold ${
                  viewMode === "list" ? "bg-[#0f1e3c] text-white" : "text-slate-600"
                }`}
              >
                Table
              </button>
            </div>
          </div>

          {directory.canManage ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setShowScreen(true)} className="rec-btn-ghost">
                Auto-Screen
              </button>
              <button type="button" onClick={() => setShowApply(true)} className="rec-btn-primary">
                + Submit Application
              </button>
              <button type="button" onClick={() => setShowRegister(true)} className="rec-btn-gold">
                + Register Candidate
              </button>
            </div>
          ) : null}
        </div>
      </RecCard>

      {loading ? (
        <RecCard className="p-8 text-center text-sm text-slate-500">Loading candidate pipeline...</RecCard>
      ) : filteredApps.length === 0 ? (
        <RecCard className="p-8">
          <EmptyState
            title="No applications in pipeline"
            description="Register a candidate with DPDP consent and submit an application against a published posting."
          />
        </RecCard>
      ) : viewMode === "kanban" ? (
        <div className="rec-kanban-board">
          {PIPELINE_STAGES.map((stage) => {
            const stageApps = filteredApps.filter((a) => a.stage === stage);
            return (
              <div key={stage} className="rec-kanban-col">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#0f1e3c]">
                    {STAGE_LABELS[stage]}
                  </span>
                  <StatusBadge tone={stageTone(stage)}>{stageApps.length}</StatusBadge>
                </div>
                {stageApps.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">No candidates</p>
                ) : (
                  stageApps.map((app) => {
                    const appId = app.application_id ?? app.id;
                    const multiCount = candidateAppCount.get(app.candidate_id) ?? 1;
                    return (
                      <button
                        key={appId}
                        type="button"
                        onClick={() => openDrawer(app)}
                        className="rec-kanban-card text-left"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-[#0f1e3c]">
                            {app.candidate_code ?? app.candidate_id.slice(0, 8)}
                          </span>
                          {multiCount > 1 ? (
                            <StatusBadge tone="amber">{multiCount} apps</StatusBadge>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs font-medium text-slate-700">
                          {app.qualification ?? "Qualification not set"}
                        </p>
                        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                          <span>{app.experience_years != null ? `${app.experience_years} yrs exp` : "—"}</span>
                          <span className="capitalize">{app.source ?? "direct"}</span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <RecCard className="p-5">
          <div className="overflow-x-auto">
            <table className="rec-table">
              <thead>
                <tr>
                  <th>Candidate Code</th>
                  <th>Qualification &amp; Exp</th>
                  <th>Source</th>
                  <th>Stage</th>
                  <th>Duplicate Indicator</th>
                  <th className="text-right">Profile</th>
                </tr>
              </thead>
              <tbody>
                {filteredApps.map((app) => {
                  const appId = app.application_id ?? app.id;
                  const multiCount = candidateAppCount.get(app.candidate_id) ?? 1;
                  return (
                    <tr key={appId}>
                      <td className="font-mono text-xs font-bold text-[#0f1e3c]">
                        {app.candidate_code ?? app.candidate_id.slice(0, 8)}
                      </td>
                      <td>
                        <div className="font-medium text-slate-800">{app.qualification ?? "—"}</div>
                        <div className="text-xs text-slate-500">
                          {app.experience_years != null ? `${app.experience_years} years` : "—"}
                        </div>
                      </td>
                      <td className="capitalize text-xs">{app.source ?? "direct"}</td>
                      <td>
                        <StatusBadge tone={stageTone(app.stage)}>
                          {STAGE_LABELS[app.stage as ApplicationStage] ?? app.stage}
                        </StatusBadge>
                      </td>
                      <td>
                        {multiCount > 1 ? (
                          <StatusBadge tone="amber">{multiCount} active/prior apps</StatusBadge>
                        ) : (
                          <span className="text-xs text-slate-400">Unique</span>
                        )}
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          onClick={() => openDrawer(app)}
                          className="rec-btn-ghost px-2.5 py-1 text-xs"
                        >
                          Open Drawer
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </RecCard>
      )}

      {/* Slide-Over Candidate Profile Drawer */}
      <SlideDrawer
        open={Boolean(selectedApp)}
        title={
          selectedApp
            ? `Candidate ${selectedApp.candidate_code ?? selectedApp.candidate_id.slice(0, 8)}`
            : ""
        }
        subtitle="Privacy-audited profile, stage transitions, vault documents, M18 messaging, and activity log."
        onClose={() => setSelectedApp(null)}
      >
        {selectedApp ? (
          <div className="space-y-5">
            {/* Audited PII Reveal */}
            <div className="rounded-xl border border-[#c8a24a]/35 bg-amber-50/50 p-3.5">
              <p className="text-xs font-bold uppercase tracking-wider text-[#9c7216]">
                Audited PII Access (DPDP Logged)
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                Candidate name, email, phone, and document keys are protected behind{" "}
                <code className="font-mono">read_rec_candidate</code>.
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  className="rec-input text-xs"
                  value={piiPurpose}
                  onChange={(e) => setPiiPurpose(e.target.value)}
                  placeholder="Purpose (5-200 chars)"
                />
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleRevealPii}
                  className="rec-btn-primary shrink-0 text-xs"
                >
                  Reveal PII
                </button>
              </div>
              {piiData ? (
                <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-1">
                  <p>
                    <strong>Name:</strong> {String(piiData.full_name ?? "—")}
                  </p>
                  <p>
                    <strong>Email:</strong> {String(piiData.email ?? "—")}
                  </p>
                  <p>
                    <strong>Phone:</strong> {String(piiData.phone ?? "—")}
                  </p>
                  <p>
                    <strong>Documents:</strong>{" "}
                    {Array.isArray(piiData.documents) ? piiData.documents.length : 0} linked in M25 vault
                  </p>
                </div>
              ) : null}
            </div>

            {/* Stage Transition */}
            {directory.canManage ? (
              <form onSubmit={handleMoveStage} className="space-y-2.5 rounded-xl border border-slate-200 p-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0f1e3c]">
                    Move Pipeline Stage
                  </h3>
                  <StatusBadge tone={stageTone(selectedApp.stage)}>{selectedApp.stage}</StatusBadge>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <select
                    className="rec-select"
                    value={moveTarget}
                    onChange={(e) => setMoveTarget(e.target.value as typeof moveTarget)}
                  >
                    <option value="screening">Screening</option>
                    <option value="shortlisted">Shortlisted</option>
                    <option value="assessment">Assessment</option>
                    <option value="interview">Interview</option>
                    <option value="talent_pool">Talent Pool</option>
                    <option value="rejected">Rejected</option>
                    <option value="withdrawn">Withdrawn</option>
                  </select>
                  <input
                    className="rec-input"
                    placeholder="Reason / note"
                    value={moveReason}
                    onChange={(e) => setMoveReason(e.target.value)}
                  />
                </div>
                <button type="submit" disabled={submitting} className="rec-btn-primary w-full text-xs">
                  Apply Stage Transition
                </button>
              </form>
            ) : null}

            {/* Documents, Tokens, Talent Pool & M18 Notifications */}
            {directory.canManage ? (
              <div className="space-y-3 rounded-xl border border-slate-200 p-3.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0f1e3c]">
                  Vault Documents, Tokens &amp; Comms
                </h3>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={handlePrepareUpload} className="rec-btn-ghost text-xs">
                    Issue M25 Upload Key
                  </button>
                  <button type="button" onClick={handleIssueToken} className="rec-btn-ghost text-xs">
                    Issue Self-Service Token
                  </button>
                  <button
                    type="button"
                    onClick={() => handleEnqueueMessage("interview_invited")}
                    className="rec-btn-ghost text-xs"
                  >
                    Queue Interview Invite (M18)
                  </button>
                </div>
                {preparedUploadKey ? (
                  <p className="rounded-lg bg-slate-50 p-2 font-mono text-[11px] text-slate-700 break-all">
                    M25 Key: {preparedUploadKey}
                  </p>
                ) : null}
                {issuedToken ? (
                  <p className="rounded-lg bg-amber-50 p-2 font-mono text-[11px] text-amber-900 break-all">
                    One-time token (copy now): {issuedToken}
                  </p>
                ) : null}
                <div className="flex gap-2 pt-1">
                  <input
                    className="rec-input text-xs"
                    placeholder="Talent pool tags (comma-separated)"
                    value={poolTags}
                    onChange={(e) => setPoolTags(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={handleAddToTalentPool}
                    className="rec-btn-gold shrink-0 text-xs"
                  >
                    Save to Pool
                  </button>
                </div>
              </div>
            ) : null}

            {/* Activity Timeline */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0f1e3c]">
                Activity &amp; Transition History ({appEvents.length})
              </h3>
              {appEvents.length === 0 ? (
                <p className="text-xs text-slate-500">No events logged yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {appEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#0f1e3c]">
                          {ev.event_type.replace(/_/g, " ")}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {ev.created_at?.slice(0, 16) ?? ""}
                        </span>
                      </div>
                      {ev.from_stage || ev.to_stage ? (
                        <p className="text-slate-600">
                          {ev.from_stage ?? "start"} → <strong>{ev.to_stage ?? "—"}</strong>
                        </p>
                      ) : null}
                      {ev.reason ? <p className="text-slate-500">{ev.reason}</p> : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </SlideDrawer>

      {/* Register Candidate Modal */}
      <ModalDialog
        open={showRegister}
        title="Register Candidate (DPDP Consent Required)"
        subtitle="Matching email/phone automatically deduplicates against existing candidate profiles."
        onClose={() => setShowRegister(false)}
      >
        <form onSubmit={handleRegisterCandidate} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Full Name *</label>
              <input className="rec-input" value={candName} onChange={(e) => setCandName(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Email</label>
              <input type="email" className="rec-input" value={candEmail} onChange={(e) => setCandEmail(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Phone (E.164, e.g. +919876543210)</label>
              <input className="rec-input" placeholder="+919876543210" value={candPhone} onChange={(e) => setCandPhone(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Source</label>
              <select className="rec-select" value={candSource} onChange={(e) => setCandSource(e.target.value as CandidateSource)}>
                <option value="portal">Job Portal</option>
                <option value="direct">Direct</option>
                <option value="referral">Referral</option>
                <option value="agency">Agency</option>
                <option value="campus">Campus Drive</option>
                <option value="walk_in">Walk-in</option>
                <option value="talent_pool">Talent Pool</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Highest Qualification</label>
              <input className="rec-input" placeholder="M.Sc., B.Ed." value={candQual} onChange={(e) => setCandQual(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Experience (Years)</label>
              <input type="number" step="0.5" min={0} className="rec-input" value={candExp} onChange={(e) => setCandExp(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={candPoolConsent}
                  onChange={(e) => setCandPoolConsent(e.target.checked)}
                />
                Candidate granted Talent Pool retention consent (DPDP processing consent is mandatory)
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowRegister(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Register Candidate</button>
          </div>
        </form>
      </ModalDialog>

      {/* Submit Application Modal */}
      <ModalDialog open={showApply} title="Submit Application to Posting" onClose={() => setShowApply(false)}>
        <form onSubmit={handleSubmitApplication} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Published Posting *</label>
            <select className="rec-select" value={applyPostingId} onChange={(e) => setApplyPostingId(e.target.value)} required>
              <option value="">Select posting...</option>
              {postings.filter((p) => p.status === "published").map((p) => (
                <option key={p.id} value={p.id}>
                  Posting {p.code ?? p.id.slice(0, 8)} ({p.vacancies} vacancies)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Candidate UUID *</label>
            <input
              className="rec-input font-mono text-xs"
              placeholder={lastRegisteredCandidateId || "Paste candidate UUID"}
              value={applyCandidateId}
              onChange={(e) => setApplyCandidateId(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowApply(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Submit Application</button>
          </div>
        </form>
      </ModalDialog>

      {/* Auto-Screening Modal */}
      <ModalDialog open={showScreen} title="Automated Application Screening" onClose={() => setShowScreen(false)}>
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Posting *</label>
            <select className="rec-select" value={screenPostingId} onChange={(e) => setScreenPostingId(e.target.value)}>
              <option value="">Select posting...</option>
              {postings.map((p) => (
                <option key={p.id} value={p.id}>
                  Posting {p.code ?? p.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Min Experience (yrs)</label>
              <input type="number" className="rec-input" value={screenMinExp} onChange={(e) => setScreenMinExp(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Qualification Contains</label>
              <input className="rec-input" placeholder="B.Ed" value={screenQualContains} onChange={(e) => setScreenQualContains(e.target.value)} />
            </div>
          </div>
          {screenResult ? (
            <pre className="max-h-40 overflow-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
              {JSON.stringify(screenResult, null, 2)}
            </pre>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" disabled={submitting} onClick={() => handleScreen(false)} className="rec-btn-ghost">
              Dry-Run Preview
            </button>
            <button type="button" disabled={submitting} onClick={() => handleScreen(true)} className="rec-btn-primary">
              Apply Shortlist
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
