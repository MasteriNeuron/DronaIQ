"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  ACCOMMODATION_KINDS,
  CONSENT_PURPOSES,
  deriveM34Capabilities,
  formatDateTime,
  formatLabel,
  isTeacherSummaryProfile,
  m34SupportApi,
  M34ApiError,
  PARTICIPANT_ROLES,
  PLAN_ITEM_KINDS,
  PROFILE_STATUSES,
  PROGRESS_RATINGS,
  shortId,
  SUPPORT_DOC_KINDS,
  type AccommodationKind,
  type AccommodationRecord,
  type ConsentPurpose,
  type ConsentsPayload,
  type LinkedDocument,
  type MyDuty,
  type ParticipantRole,
  type PlanItemKind,
  type ProfileStatus,
  type ProgressRating,
  type SpOption,
  type SupportMeeting,
  type SupportPlanDetail,
  type SupportPlanSummary,
  type SupportProfileView,
} from "../../_lib/api";
import {
  ConfirmDialog,
  ConflictBanner,
  DutyChipBar,
  EmptyState,
  ErrorBanner,
  GlassCard,
  JourneyStepper,
  NoticeBanner,
  RestrictedAccessNotice,
  StatusBadge,
  SupportBoundaryBanner,
  SupportHero,
  type JourneyStep,
} from "../../_components/SupportUI";

type TabKey = "overview" | "plans" | "accommodations" | "meetings" | "consents" | "documents";

export default function SupportProfileWorkspacePage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const profileId = String(params?.id || "");
  const initialTab = (searchParams?.get("tab") as TabKey) || "overview";
  const initialPlanId = searchParams?.get("planId") || "";

  const [tab, setTab] = useState<TabKey>(initialTab);
  const [duties, setDuties] = useState<MyDuty[]>([]);
  const [profile, setProfile] = useState<SupportProfileView | null>(null);
  const [needOptions, setNeedOptions] = useState<SpOption[]>([]);
  const [accOptions, setAccOptions] = useState<SpOption[]>([]);
  const [plans, setPlans] = useState<SupportPlanSummary[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState(initialPlanId);
  const [planDetail, setPlanDetail] = useState<SupportPlanDetail | null>(null);
  const [accommodations, setAccommodations] = useState<AccommodationRecord[]>([]);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [confirmApprovePlanOpen, setConfirmApprovePlanOpen] = useState(false);
  const [meetings, setMeetings] = useState<SupportMeeting[]>([]);
  const [consents, setConsents] = useState<ConsentsPayload | null>(null);
  const [docs, setDocs] = useState<LinkedDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Overview edit state
  const [editSummary, setEditSummary] = useState("");
  const [editComm, setEditComm] = useState("");
  const [editLearn, setEditLearn] = useState("");
  const [editStrategies, setEditStrategies] = useState("");
  const [editReviewDue, setEditReviewDue] = useState("");
  const [editCategories, setEditCategories] = useState<string[]>([]);
  const [nextStatus, setNextStatus] = useState<ProfileStatus>("active");
  const [statusReason, setStatusReason] = useState("");
  const [partUserId, setPartUserId] = useState("");
  const [partRole, setPartRole] = useState<ParticipantRole>("teacher");

  // Plan creation & draft item state
  const [newPlanSummary, setNewPlanSummary] = useState("");
  const [newPlanReview, setNewPlanReview] = useState("");
  const [copyCurrent, setCopyCurrent] = useState(true);
  const [itemKind, setItemKind] = useState<PlanItemKind>("goal");
  const [itemBody, setItemBody] = useState("");
  const [itemMeasure, setItemMeasure] = useState("");
  const [itemTargetDate, setItemTargetDate] = useState("");
  const [itemGuardianVisible, setItemGuardianVisible] = useState(true);
  const [planDecisionNote, setPlanDecisionNote] = useState("");
  const [archiveReason, setArchiveReason] = useState("");
  const [progNote, setProgNote] = useState("");
  const [progRating, setProgRating] = useState<ProgressRating>("progressing");
  const [progItemId, setProgItemId] = useState("");
  const [progGuardianVisible, setProgGuardianVisible] = useState(true);

  // Accommodation request state
  const [accKind, setAccKind] = useState<AccommodationKind>("classroom");
  const [accCatId, setAccCatId] = useState("");
  const [accInstruction, setAccInstruction] = useState("");
  const [accFrom, setAccFrom] = useState("");
  const [accTo, setAccTo] = useState("");
  const [accActionNote, setAccActionNote] = useState<Record<string, string>>({});

  // Meeting state
  const [meetAt, setMeetAt] = useState("");
  const [meetGuardians, setMeetGuardians] = useState(true);
  const [meetCalRef, setMeetCalRef] = useState("");
  const [meetOutcomeMap, setMeetOutcomeMap] = useState<Record<string, string>>({});

  // Consent on-behalf state
  const [consGuardianId, setConsGuardianId] = useState("");
  const [consPurpose, setConsPurpose] = useState<ConsentPurpose>("progress_updates");
  const [consGranted, setConsGranted] = useState(true);
  const [consNote, setConsNote] = useState("");

  // M25 Document link state
  const [docId, setDocId] = useState("");
  const [docKind, setDocKind] = useState<(typeof SUPPORT_DOC_KINDS)[number]>("plan_document");

  const loadPlanDetail = useCallback(async (pid: string) => {
    if (!pid) {
      setPlanDetail(null);
      return;
    }
    try {
      const detail = await m34SupportApi.getPlan(pid);
      setPlanDetail(detail);
    } catch {
      setPlanDetail(null);
    }
  }, []);

  const loadAll = useCallback(async () => {
    if (!profileId) return;
    setLoading(true);
    setError(null);
    try {
      const [myDuties, prof] = await Promise.all([
        m34SupportApi.myDuties(),
        m34SupportApi.getProfile(profileId),
      ]);
      setDuties(myDuties);
      setProfile(prof);

      if (!isTeacherSummaryProfile(prof)) {
        setEditSummary(prof.support_summary || "");
        setEditComm(prof.communication_preferences || "");
        setEditLearn(prof.learning_preferences || "");
        setEditStrategies(prof.teaching_strategies || "");
        setEditReviewDue(prof.review_due || "");
        setEditCategories(prof.need_category_ids || []);
        setNextStatus(prof.status);

        const [nOpts, aOpts, plRes, accRes, mRes, cRes, dRes] = await Promise.allSettled([
          m34SupportApi.listOptions("need_category"),
          m34SupportApi.listOptions("accommodation_category"),
          m34SupportApi.listPlans(profileId),
          m34SupportApi.listAccommodations(profileId),
          m34SupportApi.listMeetings(profileId),
          m34SupportApi.listConsents(profileId),
          m34SupportApi.listDocuments("profile", profileId),
        ]);

        if (nOpts.status === "fulfilled") setNeedOptions(nOpts.value);
        if (aOpts.status === "fulfilled") setAccOptions(aOpts.value);
        const planList = plRes.status === "fulfilled" ? plRes.value : [];
        setPlans(planList);
        if (accRes.status === "fulfilled") setAccommodations(accRes.value);
        if (mRes.status === "fulfilled") setMeetings(mRes.value);
        if (cRes.status === "fulfilled") setConsents(cRes.value);
        if (dRes.status === "fulfilled") setDocs(dRes.value);

        const targetPlan = selectedPlanId || planList[0]?.id || "";
        if (targetPlan) {
          setSelectedPlanId(targetPlan);
          await loadPlanDetail(targetPlan);
        } else {
          setPlanDetail(null);
        }
      }
    } catch (e) {
      setError(
        e instanceof M34ApiError && e.status === 404
          ? "Support profile not found or you are not on this student's authorised support team."
          : e instanceof M34ApiError
            ? e.message
            : "Unable to load support profile.",
      );
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [profileId, selectedPlanId, loadPlanDetail]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAll]);

  const caps = deriveM34Capabilities(duties);

  async function runAction(fn: () => Promise<void>, successMessage: string) {
    setBusy(true);
    setError(null);
    setConflictMsg(null);
    setNotice(null);
    try {
      await fn();
      setNotice(successMessage);
      await loadAll();
    } catch (e) {
      if (e instanceof M34ApiError && e.status === 409) {
        setConflictMsg(e.message || "This record changed concurrently. Reload the latest version before retrying.");
      } else {
        setError(e instanceof M34ApiError ? e.message : "Action failed.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="sup-stack">
        <SupportHero title="Student Support Workspace" subtitle="Loading authorised profile…" />
        <EmptyState message="Loading profile details…" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="sup-stack">
        <SupportHero
          title="Student Support Workspace"
          subtitle="Server-enforced authorization boundary."
        />
        <RestrictedAccessNotice
          backHref="/admin/student-support/profiles"
          backLabel="Return to Support Profiles"
          onRetry={() => void loadAll()}
        />
      </div>
    );
  }

  // Reduced Teacher Classroom View (strictly enforced by backend sup_pj(..., 'summary'))
  if (isTeacherSummaryProfile(profile)) {
    return (
      <div className="sup-stack">
        <SupportHero
          eyebrow="Module 34 · Participating Teacher View"
          title={profile.student_name || `Student ${shortId(profile.student_id)}`}
          subtitle="Classroom-focused support instructions for a student on your teaching team. Needs, goals, referrals, consent records, and other team members are withheld by design."
          actions={
            <Link href="/admin/student-support/profiles" className="sup-btn sup-btn-outline">
              Back to Profiles
            </Link>
          }
        />
        <SupportBoundaryBanner showExamNotice />
        <div className="sup-grid-3">
          <GlassCard title="Teaching Strategies">
            <p style={{ margin: 0, fontSize: "0.86rem" }}>
              {profile.teaching_strategies || "No specific teaching strategies recorded."}
            </p>
          </GlassCard>
          <GlassCard title="Learning Preferences">
            <p style={{ margin: 0, fontSize: "0.86rem" }}>
              {profile.learning_preferences || "No specific learning preferences recorded."}
            </p>
          </GlassCard>
          <GlassCard title="Communication Preferences">
            <p style={{ margin: 0, fontSize: "0.86rem" }}>
              {profile.communication_preferences || "No specific communication preferences recorded."}
            </p>
          </GlassCard>
        </div>

        <GlassCard title="Approved In-Effect Accommodations">
          {profile.accommodations.length === 0 ? (
            <EmptyState message="No active approved accommodations." />
          ) : (
            <div className="sup-table-wrap">
              <table className="sup-table">
                <thead>
                  <tr>
                    <th>Kind</th>
                    <th>Classroom Instruction</th>
                    <th>Effective Window</th>
                  </tr>
                </thead>
                <tbody>
                  {profile.accommodations.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <span className="sup-badge sup-badge-navy">{formatLabel(a.kind)}</span>
                      </td>
                      <td>{a.instruction}</td>
                      <td className="sup-tabular">
                        {a.effective_from} → {a.effective_to || "Ongoing"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>

        <GlassCard title="Approved Plan Classroom Instructions">
          {profile.instructions.length === 0 ? (
            <EmptyState message="No classroom instructions published on the current approved plan." />
          ) : (
            <ul style={{ margin: 0, paddingLeft: "1.2rem", display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              {profile.instructions.map((ins) => (
                <li key={ins.id} style={{ fontSize: "0.88rem" }}>
                  {ins.body}
                </li>
              ))}
            </ul>
          )}
        </GlassCard>
      </div>
    );
  }

  // Full Authorised Support Team View
  const activePlan = planDetail;
  const isDraft = activePlan?.status === "draft";
  const hasApprovedPlan = plans.some((p) => p.status === "approved");
  const hasTeam = (profile.participants ?? []).length > 0;
  const hasAccommodations = accommodations.length > 0;
  const hasProgressOrMeetings = meetings.length > 0 || (activePlan?.progress ?? []).length > 0;

  const supportSteps: JourneyStep[] = [
    {
      id: "profile",
      label: "Profile",
      description: `v${profile.version} · ${formatLabel(profile.status)}`,
      state: "done",
    },
    {
      id: "team",
      label: "Support Team",
      description: hasTeam ? `${(profile.participants ?? []).length} team member(s)` : "Assign educators / specialists",
      state: hasTeam ? "done" : "current",
    },
    {
      id: "plan",
      label: "Plan & Goals",
      description: hasApprovedPlan ? "Approved plan active" : plans.length > 0 ? `${plans.length} draft/pending` : "Create draft plan",
      state: hasApprovedPlan ? "done" : hasTeam ? "current" : "upcoming",
    },
    {
      id: "accommodations",
      label: "Accommodations",
      description: hasAccommodations ? `${accommodations.length} recorded` : "Record adjustments",
      state: hasAccommodations ? "done" : hasApprovedPlan ? "current" : "upcoming",
    },
    {
      id: "progress",
      label: "Progress & Meetings",
      description: hasProgressOrMeetings ? `${meetings.length} meeting(s)` : "Log progress & reviews",
      state: hasProgressOrMeetings ? "done" : hasApprovedPlan ? "current" : "upcoming",
    },
    {
      id: "review",
      label: "Review & Next Version",
      description: profile.review_due ? `Due ${profile.review_due}` : "Set review date",
      state: profile.review_due ? "current" : "upcoming",
    },
  ];

  return (
    <div className="sup-stack">
      <SupportHero
        title={profile.student_name || `Student ${shortId(profile.student_id)}`}
        subtitle={`${profile.class_label || "Class unassigned"} · Profile v${profile.version} · Status: ${formatLabel(profile.status)} · Next Review: ${profile.review_due || "Not set"}`}
        actions={
          <Link href="/admin/student-support/profiles" className="sup-btn sup-btn-outline">
            All Profiles
          </Link>
        }
      />

      <DutyChipBar duties={duties} />
      <JourneyStepper label="Student support planning journey" steps={supportSteps} />
      <ConflictBanner message={conflictMsg} onReload={() => void loadAll()} />
      <ErrorBanner message={error} />
      <NoticeBanner message={notice} />

      <div className="sup-tabs" role="tablist" aria-label="Profile Sections">
        {(
          [
            ["overview", "Overview & Team"],
            ["plans", `Support Plans (${plans.length})`],
            ["accommodations", `Accommodations (${accommodations.length})`],
            ["meetings", `Meetings (${meetings.length})`],
            ["consents", "Guardian Consents"],
            ["documents", `M25 Documents (${docs.length})`],
          ] as Array<[TabKey, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`sup-tab ${tab === key ? "sup-tab-active" : ""}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "overview" ? (
        <div className="sup-stack">
          <GlassCard
            title="Profile Details (Optimistic Concurrency)"
            subtitle={`Version v${profile.version} — concurrent stale edits return 409 and prompt reload.`}
          >
            <div className="sup-stack">
              <div className="sup-field">
                <span className="sup-label">School-Configured Support Categories</span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                  {needOptions
                    .filter((o) => o.active)
                    .map((opt) => {
                      const on = editCategories.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setEditCategories((prev) =>
                              prev.includes(opt.id) ? prev.filter((x) => x !== opt.id) : [...prev, opt.id],
                            )
                          }
                          className={`sup-btn sup-btn-sm ${on ? "sup-btn-primary" : "sup-btn-outline"}`}
                        >
                          {opt.name}
                        </button>
                      );
                    })}
                </div>
              </div>
              <div className="sup-grid-2">
                <div className="sup-field">
                  <label className="sup-label">Support Summary</label>
                  <textarea className="sup-textarea" value={editSummary} onChange={(e) => setEditSummary(e.target.value)} />
                </div>
                <div className="sup-field">
                  <label className="sup-label">Teaching Strategies (visible to team teachers)</label>
                  <textarea className="sup-textarea" value={editStrategies} onChange={(e) => setEditStrategies(e.target.value)} />
                </div>
                <div className="sup-field">
                  <label className="sup-label">Learning Preferences</label>
                  <textarea className="sup-textarea" value={editLearn} onChange={(e) => setEditLearn(e.target.value)} />
                </div>
                <div className="sup-field">
                  <label className="sup-label">Communication Preferences</label>
                  <textarea className="sup-textarea" value={editComm} onChange={(e) => setEditComm(e.target.value)} />
                </div>
              </div>
              <div className="sup-form-grid">
                <div className="sup-field">
                  <label className="sup-label">Review Due Date</label>
                  <input type="date" className="sup-input" value={editReviewDue} onChange={(e) => setEditReviewDue(e.target.value)} />
                </div>
              </div>
              <div className="sup-row-actions">
                <button
                  type="button"
                  className="sup-btn sup-btn-primary"
                  disabled={busy || profile.status === "closed"}
                  onClick={() =>
                    void runAction(
                      async () => {
                        await m34SupportApi.updateProfile(profile.id, {
                          need_category_ids: editCategories,
                          support_summary: editSummary.trim() || null,
                          communication_preferences: editComm.trim() || null,
                          learning_preferences: editLearn.trim() || null,
                          teaching_strategies: editStrategies.trim() || null,
                          review_due: editReviewDue || null,
                          expected_version: profile.version,
                        });
                      },
                      "Support profile updated.",
                    )
                  }
                >
                  Save Profile Changes
                </button>
              </div>
            </div>
          </GlassCard>

          <div className="sup-grid-2">
            <GlassCard title="Assigned Support Team" subtitle="Teachers added here see only reduced classroom strategies & approved instructions.">
              <div className="sup-stack">
                {(profile.participants ?? []).length === 0 ? (
                  <EmptyState message="No additional team participants recorded." />
                ) : (
                  <div className="sup-table-wrap">
                    <table className="sup-table">
                      <thead>
                        <tr>
                          <th>Staff User</th>
                          <th>Role</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(profile.participants ?? []).map((pt) => (
                          <tr key={pt.id}>
                            <td className="sup-mono">{pt.user_id}</td>
                            <td>
                              <span className="sup-badge sup-badge-navy">{formatLabel(pt.role)}</span>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="sup-btn sup-btn-outline sup-btn-sm"
                                disabled={busy}
                                onClick={() =>
                                  void runAction(
                                    async () => {
                                      await m34SupportApi.setParticipant(profile.id, {
                                        user_id: pt.user_id,
                                        role: pt.role,
                                        remove: true,
                                      });
                                    },
                                    "Participant removed from support team.",
                                  )
                                }
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="sup-form-grid">
                  <div className="sup-field">
                    <label className="sup-label">Staff User UUID</label>
                    <input className="sup-input" value={partUserId} onChange={(e) => setPartUserId(e.target.value)} placeholder="Staff UUID" />
                  </div>
                  <div className="sup-field">
                    <label className="sup-label">Team Role</label>
                    <select className="sup-select" value={partRole} onChange={(e) => setPartRole(e.target.value as ParticipantRole)}>
                      {PARTICIPANT_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {formatLabel(r)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <button
                  type="button"
                  className="sup-btn sup-btn-primary sup-btn-sm"
                  disabled={busy || !partUserId.trim()}
                  onClick={() =>
                    void runAction(
                      async () => {
                        await m34SupportApi.setParticipant(profile.id, {
                          user_id: partUserId.trim(),
                          role: partRole,
                        });
                        setPartUserId("");
                      },
                      "Staff member added to support team.",
                    )
                  }
                >
                  Add Team Member
                </button>
              </div>
            </GlassCard>

            <GlassCard title="Profile Lifecycle Status" subtitle="Coordinator-only status transition; closing requires a reason (min 3 characters).">
              <div className="sup-stack">
                <div className="sup-field">
                  <label className="sup-label">Target Status</label>
                  <select className="sup-select" value={nextStatus} onChange={(e) => setNextStatus(e.target.value as ProfileStatus)}>
                    {PROFILE_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {formatLabel(s)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sup-field">
                  <label className="sup-label">Reason (required when closing)</label>
                  <input className="sup-input" value={statusReason} onChange={(e) => setStatusReason(e.target.value)} placeholder="Reason for status change…" />
                </div>
                <button
                  type="button"
                  className="sup-btn sup-btn-gold sup-btn-sm"
                  disabled={busy || !caps.isSupportCoordinator}
                  onClick={() =>
                    void runAction(
                      async () => {
                        await m34SupportApi.setProfileStatus(profile.id, {
                          status: nextStatus,
                          reason: statusReason.trim() || undefined,
                        });
                        setStatusReason("");
                      },
                      `Profile status updated to ${nextStatus}.`,
                    )
                  }
                >
                  Update Profile Status
                </button>
              </div>
            </GlassCard>
          </div>
        </div>
      ) : null}

      {tab === "plans" ? (
        <div className="sup-stack">
          <GlassCard
            title="Versioned Support Plans"
            subtitle="Draft -> Pending Approval -> Approved -> Superseded/Archived. Approved plans are immutable; start a new version to revise."
          >
            <div className="sup-stack">
              <div className="sup-form-grid">
                <div className="sup-field">
                  <label className="sup-label">New Version Summary</label>
                  <input className="sup-input" value={newPlanSummary} onChange={(e) => setNewPlanSummary(e.target.value)} placeholder="Term support plan summary" />
                </div>
                <div className="sup-field">
                  <label className="sup-label">Review Date</label>
                  <input type="date" className="sup-input" value={newPlanReview} onChange={(e) => setNewPlanReview(e.target.value)} />
                </div>
                <div className="sup-field" style={{ justifyContent: "flex-end" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.82rem" }}>
                    <input type="checkbox" checked={copyCurrent} onChange={(e) => setCopyCurrent(e.target.checked)} />
                    Copy items from current approved version
                  </label>
                </div>
              </div>
              <div className="sup-row-actions">
                <button
                  type="button"
                  className="sup-btn sup-btn-gold sup-btn-sm"
                  disabled={busy || profile.status === "closed"}
                  onClick={() =>
                    void runAction(
                      async () => {
                        const created = await m34SupportApi.createPlan(profile.id, {
                          summary: newPlanSummary.trim() || undefined,
                          review_date: newPlanReview || undefined,
                          copy_current: copyCurrent,
                        });
                        setSelectedPlanId(created.id);
                        setNewPlanSummary("");
                      },
                      "New draft support plan version created.",
                    )
                  }
                >
                  Create New Plan Version
                </button>
              </div>

              {plans.length === 0 ? (
                <EmptyState message="No support plan versions created yet." />
              ) : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                  {plans.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => {
                        setSelectedPlanId(pl.id);
                        void loadPlanDetail(pl.id);
                      }}
                      className={`sup-btn sup-btn-sm ${selectedPlanId === pl.id ? "sup-btn-primary" : "sup-btn-outline"}`}
                    >
                      v{pl.version_no} · {formatLabel(pl.status)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </GlassCard>

          {activePlan ? (
            <GlassCard
              title={`Plan Version v${activePlan.version_no}`}
              subtitle={`Status: ${formatLabel(activePlan.status)} · Effective ${activePlan.effective_from} → ${activePlan.effective_to || "Ongoing"} · Review ${activePlan.review_date || "—"}`}
              actions={<StatusBadge status={activePlan.status} />}
            >
              <div className="sup-stack">
                {activePlan.summary ? <p style={{ margin: 0, fontSize: "0.88rem" }}>{activePlan.summary}</p> : null}
                {activePlan.decision_note ? (
                  <div className="sup-banner sup-banner-info">
                    <strong>Decision / Archive Note:</strong> {activePlan.decision_note}
                  </div>
                ) : null}

                {activePlan.items.length === 0 ? (
                  <EmptyState message="No goals, objectives, interventions, or instructions yet. At least one goal is required before submission." />
                ) : (
                  <div className="sup-table-wrap">
                    <table className="sup-table">
                      <thead>
                        <tr>
                          <th>Kind</th>
                          <th>Statement &amp; Measure</th>
                          <th>Target Date</th>
                          <th>Guardian Visible</th>
                          {isDraft ? <th>Action</th> : null}
                        </tr>
                      </thead>
                      <tbody>
                        {activePlan.items.map((it) => (
                          <tr key={it.id}>
                            <td>
                              <span className="sup-badge sup-badge-navy">{formatLabel(it.kind)}</span>
                            </td>
                            <td>
                              <div>{it.body}</div>
                              {it.measure ? (
                                <div style={{ fontSize: "0.76rem", color: "#52627a" }}>Measure: {it.measure}</div>
                              ) : null}
                            </td>
                            <td className="sup-tabular">{it.target_date || "—"}</td>
                            <td>{it.guardian_visible ? "Yes" : "Staff only"}</td>
                            {isDraft ? (
                              <td>
                                <button
                                  type="button"
                                  className="sup-btn sup-btn-outline sup-btn-sm"
                                  disabled={busy}
                                  onClick={() =>
                                    void runAction(
                                      async () => {
                                        await m34SupportApi.savePlanItem(activePlan.id, { remove_id: it.id });
                                      },
                                      "Plan item removed from draft.",
                                    )
                                  }
                                >
                                  Remove
                                </button>
                              </td>
                            ) : null}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {isDraft ? (
                  <div className="sup-card" style={{ background: "#faf9f5" }}>
                    <h3 style={{ margin: "0 0 0.7rem", fontSize: "0.92rem" }}>Add Item to Draft v{activePlan.version_no}</h3>
                    <div className="sup-form-grid">
                      <div className="sup-field">
                        <label className="sup-label">Item Kind</label>
                        <select className="sup-select" value={itemKind} onChange={(e) => setItemKind(e.target.value as PlanItemKind)}>
                          {PLAN_ITEM_KINDS.map((k) => (
                            <option key={k} value={k}>
                              {formatLabel(k)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sup-field">
                        <label className="sup-label">Target Date</label>
                        <input type="date" className="sup-input" value={itemTargetDate} onChange={(e) => setItemTargetDate(e.target.value)} />
                      </div>
                      <div className="sup-field">
                        <label className="sup-label">Measurable Indicator</label>
                        <input className="sup-input" value={itemMeasure} onChange={(e) => setItemMeasure(e.target.value)} placeholder="Observable measure" />
                      </div>
                    </div>
                    <div className="sup-field" style={{ marginTop: "0.65rem" }}>
                      <label className="sup-label">Description (min 3 characters)</label>
                      <textarea className="sup-textarea" value={itemBody} onChange={(e) => setItemBody(e.target.value)} />
                    </div>
                    <div className="sup-row-actions" style={{ marginTop: "0.65rem" }}>
                      <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.82rem" }}>
                        <input type="checkbox" checked={itemGuardianVisible} onChange={(e) => setItemGuardianVisible(e.target.checked)} />
                        Guardian visible (when progress_updates consent is active)
                      </label>
                      <button
                        type="button"
                        className="sup-btn sup-btn-primary sup-btn-sm"
                        disabled={busy || itemBody.trim().length < 3}
                        onClick={() =>
                          void runAction(
                            async () => {
                              await m34SupportApi.savePlanItem(activePlan.id, {
                                kind: itemKind,
                                body: itemBody.trim(),
                                measure: itemMeasure.trim() || undefined,
                                target_date: itemTargetDate || undefined,
                                guardian_visible: itemGuardianVisible,
                              });
                              setItemBody("");
                              setItemMeasure("");
                            },
                            "Item added to draft plan.",
                          )
                        }
                      >
                        Add Item
                      </button>
                      <button
                        type="button"
                        className="sup-btn sup-btn-gold sup-btn-sm"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            async () => {
                              await m34SupportApi.submitPlan(activePlan.id);
                            },
                            "Draft submitted for coordinator approval.",
                          )
                        }
                      >
                        Submit Plan for Approval
                      </button>
                    </div>
                  </div>
                ) : null}

                {activePlan.status === "pending_approval" && caps.canApprovePlansAndAccommodations ? (
                  <div className="sup-row-actions">
                    <input
                      className="sup-input"
                      style={{ maxWidth: "300px" }}
                      placeholder="Approval / return note"
                      value={planDecisionNote}
                      onChange={(e) => setPlanDecisionNote(e.target.value)}
                    />
                    <button
                      type="button"
                      className="sup-btn sup-btn-primary sup-btn-sm"
                      disabled={busy}
                      onClick={() => setConfirmApprovePlanOpen(true)}
                    >
                      Review & Approve Plan
                    </button>
                    <ConfirmDialog
                      open={confirmApprovePlanOpen}
                      title={`Confirm Approval of Support Plan v${activePlan.version_no}`}
                      body="Approving this support plan enforces maker-checker authorization, locks the version as immutable, and automatically supersedes any previously approved plan version."
                      confirmLabel="Confirm & Approve Plan"
                      busy={busy}
                      onCancel={() => setConfirmApprovePlanOpen(false)}
                      onConfirm={() => {
                        setConfirmApprovePlanOpen(false);
                        void runAction(
                          async () => {
                            await m34SupportApi.decidePlan(activePlan.id, {
                              approve: true,
                              note: planDecisionNote.trim() || undefined,
                            });
                            setPlanDecisionNote("");
                          },
                          "Plan approved (maker-checker enforced; prior approved version superseded).",
                        );
                      }}
                    />
                    <button
                      type="button"
                      className="sup-btn sup-btn-danger sup-btn-sm"
                      disabled={busy || planDecisionNote.trim().length < 3}
                      onClick={() =>
                        void runAction(
                          async () => {
                            await m34SupportApi.decidePlan(activePlan.id, {
                              approve: false,
                              note: planDecisionNote.trim(),
                            });
                            setPlanDecisionNote("");
                          },
                          "Plan returned to draft.",
                        )
                      }
                    >
                      Return to Draft
                    </button>
                  </div>
                ) : null}

                {activePlan.status === "approved" ? (
                  <div className="sup-stack">
                    <h3 style={{ margin: 0, fontSize: "0.94rem" }}>Append-Only Progress Log</h3>
                    {(activePlan.progress ?? []).length === 0 ? (
                      <EmptyState message="No progress entries recorded on this approved plan yet." />
                    ) : (
                      <div className="sup-table-wrap">
                        <table className="sup-table">
                          <thead>
                            <tr>
                              <th>Date</th>
                              <th>Rating</th>
                              <th>Progress Note</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(activePlan.progress ?? []).map((g) => (
                              <tr key={g.id}>
                                <td className="sup-tabular">{g.recorded_on}</td>
                                <td>{g.rating ? <StatusBadge status={g.rating} /> : "—"}</td>
                                <td>{g.note}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <div className="sup-form-grid">
                      <div className="sup-field">
                        <label className="sup-label">Linked Plan Item (optional)</label>
                        <select className="sup-select" value={progItemId} onChange={(e) => setProgItemId(e.target.value)}>
                          <option value="">General Plan Progress</option>
                          {activePlan.items.map((it) => (
                            <option key={it.id} value={it.id}>
                              {formatLabel(it.kind)}: {it.body.slice(0, 50)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sup-field">
                        <label className="sup-label">Rating</label>
                        <select className="sup-select" value={progRating} onChange={(e) => setProgRating(e.target.value as ProgressRating)}>
                          {PROGRESS_RATINGS.map((r) => (
                            <option key={r} value={r}>
                              {formatLabel(r)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="sup-field">
                      <label className="sup-label">Progress Note (append-only)</label>
                      <textarea className="sup-textarea" value={progNote} onChange={(e) => setProgNote(e.target.value)} />
                    </div>
                    <div className="sup-row-actions">
                      <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.82rem" }}>
                        <input type="checkbox" checked={progGuardianVisible} onChange={(e) => setProgGuardianVisible(e.target.checked)} />
                        Guardian visible
                      </label>
                      <button
                        type="button"
                        className="sup-btn sup-btn-primary sup-btn-sm"
                        disabled={busy || progNote.trim().length < 3}
                        onClick={() =>
                          void runAction(
                            async () => {
                              await m34SupportApi.addProgress(activePlan.id, {
                                item_id: progItemId || undefined,
                                note: progNote.trim(),
                                rating: progRating,
                                guardian_visible: progGuardianVisible,
                              });
                              setProgNote("");
                            },
                            "Progress entry recorded.",
                          )
                        }
                      >
                        Record Progress
                      </button>
                    </div>
                  </div>
                ) : null}

                {activePlan.status !== "archived" ? (
                  <div className="sup-row-actions" style={{ borderTop: "1px solid rgba(16,36,61,0.08)", paddingTop: "0.75rem" }}>
                    <input
                      className="sup-input"
                      style={{ maxWidth: "280px" }}
                      placeholder="Archive reason (min 3 chars)"
                      value={archiveReason}
                      onChange={(e) => setArchiveReason(e.target.value)}
                    />
                    <button
                      type="button"
                      className="sup-btn sup-btn-outline sup-btn-sm"
                      disabled={busy || archiveReason.trim().length < 3}
                      onClick={() =>
                        void runAction(
                          async () => {
                            await m34SupportApi.archivePlan(activePlan.id, { reason: archiveReason.trim() });
                            setArchiveReason("");
                          },
                          "Plan version archived.",
                        )
                      }
                    >
                      Archive Version
                    </button>
                  </div>
                ) : null}
              </div>
            </GlassCard>
          ) : null}
        </div>
      ) : null}

      {tab === "accommodations" ? (
        <div className="sup-stack">
          <SupportBoundaryBanner showExamNotice />
          <GlassCard title="Request Educational Accommodation">
            <div className="sup-form-grid">
              <div className="sup-field">
                <label className="sup-label">Kind</label>
                <select className="sup-select" value={accKind} onChange={(e) => setAccKind(e.target.value as AccommodationKind)}>
                  {ACCOMMODATION_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {formatLabel(k)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sup-field">
                <label className="sup-label">School Category (optional)</label>
                <select className="sup-select" value={accCatId} onChange={(e) => setAccCatId(e.target.value)}>
                  <option value="">None</option>
                  {accOptions
                    .filter((o) => o.active)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                </select>
              </div>
              <div className="sup-field">
                <label className="sup-label">Effective From</label>
                <input type="date" className="sup-input" value={accFrom} onChange={(e) => setAccFrom(e.target.value)} />
              </div>
              <div className="sup-field">
                <label className="sup-label">Effective To</label>
                <input type="date" className="sup-input" value={accTo} onChange={(e) => setAccTo(e.target.value)} />
              </div>
            </div>
            <div className="sup-field" style={{ marginTop: "0.7rem" }}>
              <label className="sup-label">Instruction</label>
              <textarea className="sup-textarea" value={accInstruction} onChange={(e) => setAccInstruction(e.target.value)} />
            </div>
            <div className="sup-row-actions" style={{ marginTop: "0.7rem" }}>
              <button
                type="button"
                className="sup-btn sup-btn-primary sup-btn-sm"
                disabled={busy || accInstruction.trim().length < 3}
                onClick={() =>
                  void runAction(
                    async () => {
                      await m34SupportApi.requestAccommodation(profile.id, {
                        kind: accKind,
                        category_id: accCatId || undefined,
                        instruction: accInstruction.trim(),
                        effective_from: accFrom || undefined,
                        effective_to: accTo || null,
                      });
                      setAccInstruction("");
                    },
                    "Accommodation requested (requires coordinator approval by another person).",
                  )
                }
              >
                Request Accommodation
              </button>
            </div>
          </GlassCard>

          <GlassCard title="Profile Accommodations">
            {accommodations.length === 0 ? (
              <EmptyState message="No accommodations recorded on this profile." />
            ) : (
              <div className="sup-table-wrap">
                <table className="sup-table">
                  <thead>
                    <tr>
                      <th>Kind</th>
                      <th>Instruction</th>
                      <th>Window</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accommodations.map((a) => (
                      <tr key={a.id}>
                        <td>{formatLabel(a.kind)}</td>
                        <td>{a.instruction}</td>
                        <td className="sup-tabular">
                          {a.effective_from} → {a.effective_to || "Open"}
                        </td>
                        <td>
                          <StatusBadge status={a.status} />
                        </td>
                        <td>
                          <div className="sup-row-actions">
                            {(a.status === "requested" || a.status === "approved") ? (
                              <input
                                className="sup-input"
                                style={{ width: "150px" }}
                                placeholder="Note / reason"
                                value={accActionNote[a.id] || ""}
                                onChange={(e) => setAccActionNote((prev) => ({ ...prev, [a.id]: e.target.value }))}
                              />
                            ) : null}
                            {a.status === "requested" && caps.canApprovePlansAndAccommodations ? (
                              <>
                                <button
                                  type="button"
                                  className="sup-btn sup-btn-primary sup-btn-sm"
                                  disabled={busy}
                                  onClick={() =>
                                    void runAction(
                                      async () => {
                                        await m34SupportApi.decideAccommodation(a.id, {
                                          approve: true,
                                          note: (accActionNote[a.id] || "").trim() || undefined,
                                        });
                                      },
                                      "Accommodation approved.",
                                    )
                                  }
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  className="sup-btn sup-btn-danger sup-btn-sm"
                                  disabled={busy}
                                  onClick={() =>
                                    void runAction(
                                      async () => {
                                        await m34SupportApi.decideAccommodation(a.id, {
                                          approve: false,
                                          note: (accActionNote[a.id] || "").trim(),
                                        });
                                      },
                                      "Accommodation rejected.",
                                    )
                                  }
                                >
                                  Reject
                                </button>
                              </>
                            ) : null}
                            {a.status === "requested" || a.status === "approved" ? (
                              <button
                                type="button"
                                className="sup-btn sup-btn-outline sup-btn-sm"
                                disabled={busy}
                                onClick={() =>
                                  void runAction(
                                    async () => {
                                      await m34SupportApi.withdrawAccommodation(a.id, {
                                        reason: (accActionNote[a.id] || "").trim(),
                                      });
                                    },
                                    "Accommodation withdrawn.",
                                  )
                                }
                              >
                                Withdraw
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </div>
      ) : null}

      {tab === "meetings" ? (
        <div className="sup-stack">
          <GlassCard title="Schedule Support Meeting">
            <div className="sup-form-grid">
              <div className="sup-field">
                <label className="sup-label">Date &amp; Time *</label>
                <input type="datetime-local" className="sup-input" value={meetAt} onChange={(e) => setMeetAt(e.target.value)} />
              </div>
              <div className="sup-field">
                <label className="sup-label">Calendar Reference (optional)</label>
                <input className="sup-input" value={meetCalRef} onChange={(e) => setMeetCalRef(e.target.value)} placeholder="Room / external ref" />
              </div>
              <div className="sup-field" style={{ justifyContent: "flex-end" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.82rem" }}>
                  <input type="checkbox" checked={meetGuardians} onChange={(e) => setMeetGuardians(e.target.checked)} />
                  Invite linked guardians (visible in Guardian Portal)
                </label>
              </div>
            </div>
            <div className="sup-row-actions" style={{ marginTop: "0.7rem" }}>
              <button
                type="button"
                className="sup-btn sup-btn-primary sup-btn-sm"
                disabled={busy || !meetAt}
                onClick={() =>
                  void runAction(
                    async () => {
                      await m34SupportApi.saveMeeting(profile.id, {
                        plan_id: selectedPlanId || undefined,
                        scheduled_at: new Date(meetAt).toISOString(),
                        guardians_invited: meetGuardians,
                        calendar_ref: meetCalRef.trim() || undefined,
                      });
                      setMeetAt("");
                      setMeetCalRef("");
                    },
                    "Support meeting scheduled.",
                  )
                }
              >
                Schedule Meeting
              </button>
            </div>
          </GlassCard>

          <GlassCard title="Support Meetings History">
            {meetings.length === 0 ? (
              <EmptyState message="No support meetings recorded for this profile." />
            ) : (
              <div className="sup-table-wrap">
                <table className="sup-table">
                  <thead>
                    <tr>
                      <th>Scheduled</th>
                      <th>Guardians Invited</th>
                      <th>Status</th>
                      <th>Outcome / Update</th>
                    </tr>
                  </thead>
                  <tbody>
                    {meetings.map((m) => (
                      <tr key={m.id}>
                        <td className="sup-tabular">{formatDateTime(m.scheduled_at)}</td>
                        <td>{m.guardians_invited ? "Yes" : "Staff only"}</td>
                        <td>
                          <StatusBadge status={m.status} />
                        </td>
                        <td>
                          {m.status === "scheduled" ? (
                            <div className="sup-row-actions">
                              <input
                                className="sup-input"
                                style={{ width: "200px" }}
                                placeholder="Meeting outcome"
                                value={meetOutcomeMap[m.id] || ""}
                                onChange={(e) => setMeetOutcomeMap((prev) => ({ ...prev, [m.id]: e.target.value }))}
                              />
                              <button
                                type="button"
                                className="sup-btn sup-btn-primary sup-btn-sm"
                                disabled={busy}
                                onClick={() =>
                                  void runAction(
                                    async () => {
                                      await m34SupportApi.saveMeeting(profile.id, {
                                        id: m.id,
                                        status: "held",
                                        outcome: (meetOutcomeMap[m.id] || "").trim() || undefined,
                                      });
                                    },
                                    "Meeting marked as held.",
                                  )
                                }
                              >
                                Mark Held
                              </button>
                              <button
                                type="button"
                                className="sup-btn sup-btn-outline sup-btn-sm"
                                disabled={busy}
                                onClick={() =>
                                  void runAction(
                                    async () => {
                                      await m34SupportApi.saveMeeting(profile.id, {
                                        id: m.id,
                                        status: "cancelled",
                                      });
                                    },
                                    "Meeting cancelled.",
                                  )
                                }
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <span>{m.outcome || "—"}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </div>
      ) : null}

      {tab === "consents" ? (
        <div className="sup-stack">
          <GlassCard
            title="Append-Only Guardian Consent Ledger"
            subtitle={`A guardian relationship is never treated as consent. Total immutable consent events recorded: ${consents?.history_count ?? 0}.`}
          >
            {!consents || consents.current.length === 0 ? (
              <EmptyState message="No guardian consents recorded yet." />
            ) : (
              <div className="sup-table-wrap">
                <table className="sup-table">
                  <thead>
                    <tr>
                      <th>Guardian ID</th>
                      <th>Purpose</th>
                      <th>Current State</th>
                      <th>Source</th>
                      <th>Recorded At</th>
                    </tr>
                  </thead>
                  <tbody>
                    {consents.current.map((c, idx) => (
                      <tr key={`${c.guardian_id}-${c.purpose}-${idx}`}>
                        <td className="sup-mono">{shortId(c.guardian_id)}</td>
                        <td>{formatLabel(c.purpose)}</td>
                        <td>
                          <StatusBadge status={c.granted ? "approved" : "withdrawn"} />
                        </td>
                        <td>{formatLabel(c.source)}</td>
                        <td className="sup-tabular">{formatDateTime(c.occurred_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>

          {caps.canRecordConsentOnBehalf ? (
            <GlassCard title="Record Guardian Consent on Behalf (Coordinator Only)" subtitle="Requires a written note explaining how consent was captured (e.g. signed form).">
              <div className="sup-form-grid">
                <div className="sup-field">
                  <label className="sup-label">Guardian UUID (M4) *</label>
                  <input className="sup-input" value={consGuardianId} onChange={(e) => setConsGuardianId(e.target.value)} placeholder="Guardian UUID" />
                </div>
                <div className="sup-field">
                  <label className="sup-label">Purpose</label>
                  <select className="sup-select" value={consPurpose} onChange={(e) => setConsPurpose(e.target.value as ConsentPurpose)}>
                    {CONSENT_PURPOSES.map((p) => (
                      <option key={p} value={p}>
                        {formatLabel(p)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sup-field">
                  <label className="sup-label">Action</label>
                  <select className="sup-select" value={consGranted ? "grant" : "withdraw"} onChange={(e) => setConsGranted(e.target.value === "grant")}>
                    <option value="grant">Grant Consent</option>
                    <option value="withdraw">Withdraw Consent</option>
                  </select>
                </div>
              </div>
              <div className="sup-field" style={{ marginTop: "0.65rem" }}>
                <label className="sup-label">Written Basis Note (min 3 characters) *</label>
                <input className="sup-input" value={consNote} onChange={(e) => setConsNote(e.target.value)} placeholder="Signed paper consent form received on…" />
              </div>
              <div className="sup-row-actions" style={{ marginTop: "0.7rem" }}>
                <button
                  type="button"
                  className="sup-btn sup-btn-primary sup-btn-sm"
                  disabled={busy || !consGuardianId.trim() || consNote.trim().length < 3}
                  onClick={() =>
                    void runAction(
                      async () => {
                        await m34SupportApi.recordConsentOnBehalf(profile.id, {
                          guardian_id: consGuardianId.trim(),
                          purpose: consPurpose,
                          granted: consGranted,
                          note: consNote.trim(),
                        });
                        setConsNote("");
                      },
                      "Guardian consent event recorded.",
                    )
                  }
                >
                  Record Consent Event
                </button>
              </div>
            </GlassCard>
          ) : null}
        </div>
      ) : null}

      {tab === "documents" ? (
        <div className="sup-stack">
          <div className="sup-banner sup-banner-gold">
            <strong>M25 Document Storage Boundary:</strong> M25 owns file storage. M34 authorises link listing against this parent support profile; M25 download endpoints must honour M34 parent-record permissions. Never cache document IDs or construct unprotected download URLs.
          </div>
          <GlassCard title="Link M25 Document to Profile">
            <div className="sup-form-grid">
              <div className="sup-field">
                <label className="sup-label">M25 Document UUID *</label>
                <input className="sup-input" value={docId} onChange={(e) => setDocId(e.target.value)} placeholder="M25 Document UUID" />
              </div>
              <div className="sup-field">
                <label className="sup-label">Document Kind</label>
                <select className="sup-select" value={docKind} onChange={(e) => setDocKind(e.target.value as (typeof SUPPORT_DOC_KINDS)[number])}>
                  {SUPPORT_DOC_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {formatLabel(k)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="sup-row-actions" style={{ marginTop: "0.7rem" }}>
              <button
                type="button"
                className="sup-btn sup-btn-primary sup-btn-sm"
                disabled={busy || !docId.trim()}
                onClick={() =>
                  void runAction(
                    async () => {
                      await m34SupportApi.linkDocument({
                        ref_type: "profile",
                        ref_id: profile.id,
                        document_id: docId.trim(),
                        kind: docKind,
                      });
                      setDocId("");
                    },
                    "M25 document linked to support profile.",
                  )
                }
              >
                Link Document
              </button>
            </div>
          </GlassCard>

          <GlassCard title="Authorised Linked Documents (Fresh Fetch)">
            {docs.length === 0 ? (
              <EmptyState message="No M25 documents linked to this profile." />
            ) : (
              <div className="sup-table-wrap">
                <table className="sup-table">
                  <thead>
                    <tr>
                      <th>Document UUID</th>
                      <th>Kind</th>
                      <th>Linked At</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {docs.map((d) => (
                      <tr key={d.id}>
                        <td className="sup-mono">{d.document_id}</td>
                        <td>{formatLabel(d.kind)}</td>
                        <td className="sup-tabular">{formatDateTime(d.linked_at)}</td>
                        <td>
                          <button
                            type="button"
                            className="sup-btn sup-btn-outline sup-btn-sm"
                            disabled={busy}
                            onClick={() =>
                              void runAction(
                                async () => {
                                  await m34SupportApi.unlinkDocument(d.id);
                                },
                                "Document link removed.",
                              )
                            }
                          >
                            Unlink
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </div>
      ) : null}
    </div>
  );
}
