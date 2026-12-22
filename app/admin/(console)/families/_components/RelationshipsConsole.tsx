"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  FileCheck2,
  History,
  Link2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  XCircle,
} from "lucide-react";
import type { FamilyDirectory } from "../_lib/directory";
import {
  FAM_CATEGORIES,
  FAM_EVIDENCE_KINDS,
  FAM_RELATIONSHIPS,
  FamilyApiError,
  famFetch,
  formatDateTime,
  humanize,
  isPrincipalRole,
  labelOf,
  validatePrivateStorageKey,
  validateSha256,
  type AccessGrantRow,
  type AccessLogRow,
  type EvidenceRow,
  type FamCategory,
  type GuardianLinkRow,
  type LinkEventRow,
} from "../_lib/api";
import {
  FamilyAlert,
  FamilyCard,
  FamilyDrawer,
  FamilyEmpty,
  FamilyField,
  FamilyModal,
  FamilySkeleton,
  FamilyTable,
  FamilyTd,
  SegmentedTabs,
  StatusPill,
  m4BtnDanger,
  m4BtnDangerSolid,
  m4BtnGhost,
  m4BtnGold,
  m4BtnPrimary,
  m4Input,
  type PillTone,
} from "./FamilyUI";

type TabId = "links" | "evidence" | "audit";

function linkTone(status: string): PillTone {
  if (status === "verified" || status === "active") return "ok";
  if (status === "pending" || status === "pending_verification" || status === "restricted") return "warn";
  if (status === "rejected" || status === "revoked" || status === "suspended") return "bad";
  return "neutral";
}

function evidenceTone(status: string): PillTone {
  if (status === "accepted") return "ok";
  if (status === "pending") return "warn";
  if (status === "rejected") return "bad";
  return "neutral";
}

export function RelationshipsConsole({ role, directory }: { role: string; directory: FamilyDirectory }) {
  const principal = isPrincipalRole(role);
  const [tab, setTab] = useState<TabId>("links");

  const [links, setLinks] = useState<GuardianLinkRow[]>([]);
  const [evidence, setEvidence] = useState<EvidenceRow[]>([]);
  const [grants, setGrants] = useState<AccessGrantRow[]>([]);
  const [accessLog, setAccessLog] = useState<AccessLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [evidenceStatusFilter, setEvidenceStatusFilter] = useState<string>("all");
  const [auditDecisionFilter, setAuditDecisionFilter] = useState<string>("all");

  // Create link modal
  const [showCreateLink, setShowCreateLink] = useState(false);
  const [newStudentId, setNewStudentId] = useState(directory.students[0]?.id ?? "");
  const [newGuardianId, setNewGuardianId] = useState(directory.guardians[0]?.id ?? "");
  const [newRelationship, setNewRelationship] = useState<(typeof FAM_RELATIONSHIPS)[number]>("father");
  const [submitting, setSubmitting] = useState(false);

  // Add evidence modal
  const [showAddEvidence, setShowAddEvidence] = useState(false);
  const [evLinkId, setEvLinkId] = useState("");
  const [evKind, setEvKind] = useState<(typeof FAM_EVIDENCE_KINDS)[number]>("birth_certificate");
  const [evDocRef, setEvDocRef] = useState("");
  const [evSha256, setEvSha256] = useState("");
  const [evMime, setEvMime] = useState<"application/pdf" | "image/jpeg" | "image/png">("application/pdf");
  const [evSize, setEvSize] = useState("");

  // Review evidence modal
  const [reviewingEvidence, setReviewingEvidence] = useState<EvidenceRow | null>(null);
  const [reviewDecision, setReviewDecision] = useState<"accepted" | "rejected">("accepted");
  const [reviewNote, setReviewNote] = useState("");

  // Selected link drawer
  const [selectedLink, setSelectedLink] = useState<GuardianLinkRow | null>(null);
  const [linkEvents, setLinkEvents] = useState<LinkEventRow[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [decisionNote, setDecisionNote] = useState("");
  const [designation, setDesignation] = useState<"primary" | "secondary" | "none">("primary");
  const [replaceDesignation, setReplaceDesignation] = useState(false);
  const [grantState, setGrantState] = useState<Record<FamCategory, boolean>>(() => {
    const init = {} as Record<FamCategory, boolean>;
    for (const c of FAM_CATEGORIES) init[c] = true;
    return init;
  });
  const [accessReason, setAccessReason] = useState("");
  const [lifecycleReason, setLifecycleReason] = useState("");
  const [flagCanPickup, setFlagCanPickup] = useState(false);
  const [flagReceivesAlerts, setFlagReceivesAlerts] = useState(true);
  const [flagCanConsent, setFlagCanConsent] = useState(true);

  // Contact plan lookup
  const [planStudentId, setPlanStudentId] = useState(directory.students[0]?.id ?? "");
  const [planCategory, setPlanCategory] = useState<FamCategory>("attendance");
  const [planResult, setPlanResult] = useState<unknown>(null);
  const [planLoading, setPlanLoading] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [linksRes, evRes, grantsRes, logRes] = await Promise.all([
        famFetch<{ items: GuardianLinkRow[] }>("/api/v1/family/guardians/lists/links?limit=200"),
        famFetch<{ items: EvidenceRow[] }>("/api/v1/family/guardians/lists/evidence?limit=200"),
        famFetch<{ items: AccessGrantRow[] }>("/api/v1/family/guardians/lists/grants?limit=500"),
        famFetch<{ items: AccessLogRow[] }>("/api/v1/family/guardians/lists/access_log?limit=150"),
      ]);
      setLinks(linksRes.items ?? []);
      setEvidence(evRes.items ?? []);
      setGrants(grantsRes.items ?? []);
      setAccessLog(logRes.items ?? []);
    } catch (e) {
      setError(e instanceof FamilyApiError ? e.message : "Could not load relationship records.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAll();
    });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const openLinkDrawer = useCallback(
    async (link: GuardianLinkRow) => {
      setSelectedLink(link);
      setDecisionNote("");
      setAccessReason("");
      setLifecycleReason("");
      setDesignation(link.is_primary ? "primary" : link.is_secondary ? "secondary" : "none");
      setReplaceDesignation(false);
      setFlagCanPickup(link.can_pickup);
      setFlagReceivesAlerts(link.receives_alerts);
      setFlagCanConsent(link.can_consent);

      const nextGrants = {} as Record<FamCategory, boolean>;
      for (const c of FAM_CATEGORIES) nextGrants[c] = true;
      for (const g of grants) {
        if (g.link_id === link.id) nextGrants[g.category] = g.allowed;
      }
      setGrantState(nextGrants);

      setEventsLoading(true);
      try {
        const res = await famFetch<{ items: LinkEventRow[] }>(
          `/api/v1/family/guardians/lists/link_events?link_id=${encodeURIComponent(link.id)}&limit=50`,
        );
        setLinkEvents(res.items ?? []);
      } catch {
        setLinkEvents([]);
      } finally {
        setEventsLoading(false);
      }
    },
    [grants],
  );

  const filteredLinks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return links.filter((l) => {
      if (statusFilter !== "all" && l.verification_status !== statusFilter && l.access_state !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const sName = labelOf(directory.studentLabels, l.student_id).toLowerCase();
      const gName = labelOf(directory.guardianLabels, l.guardian_id).toLowerCase();
      return sName.includes(q) || gName.includes(q) || l.relationship.toLowerCase().includes(q);
    });
  }, [links, search, statusFilter, directory]);

  const filteredEvidence = useMemo(() => {
    return evidence.filter((ev) => evidenceStatusFilter === "all" || ev.status === evidenceStatusFilter);
  }, [evidence, evidenceStatusFilter]);

  const filteredAudit = useMemo(() => {
    return accessLog.filter((row) => auditDecisionFilter === "all" || row.decision === auditDecisionFilter);
  }, [accessLog, auditDecisionFilter]);

  const linkLabelMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const l of links) {
      map[l.id] = `${labelOf(directory.guardianLabels, l.guardian_id)} → ${labelOf(directory.studentLabels, l.student_id)} (${humanize(l.relationship)})`;
    }
    return map;
  }, [links, directory]);

  async function handleCreateLink(e: React.FormEvent) {
    e.preventDefault();
    if (!newStudentId || !newGuardianId) {
      setFeedback({ tone: "error", text: "Select both a student and a guardian." });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch("/api/v1/family/guardians/links", {
        method: "POST",
        body: JSON.stringify({
          student_id: newStudentId,
          guardian_id: newGuardianId,
          relationship: newRelationship,
        }),
      });
      setFeedback({ tone: "success", text: "Guardian-student link request created." });
      setShowCreateLink(false);
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not create link." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddEvidence(e: React.FormEvent) {
    e.preventDefault();
    const keyErr = validatePrivateStorageKey(evDocRef);
    if (keyErr) {
      setFeedback({ tone: "error", text: keyErr });
      return;
    }
    const hashErr = validateSha256(evSha256);
    if (hashErr) {
      setFeedback({ tone: "error", text: hashErr });
      return;
    }
    if (!evLinkId) {
      setFeedback({ tone: "error", text: "Select a guardian link." });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/links/${evLinkId}/evidence`, {
        method: "POST",
        body: JSON.stringify({
          kind: evKind,
          document_ref: evDocRef.trim(),
          sha256: evSha256.trim().toLowerCase(),
          mime_type: evMime,
          size_bytes: evSize ? Number(evSize) : null,
        }),
      });
      setFeedback({ tone: "success", text: "Relationship evidence attached for review." });
      setShowAddEvidence(false);
      setEvDocRef("");
      setEvSha256("");
      setEvSize("");
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not attach evidence." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReviewEvidence(e: React.FormEvent) {
    e.preventDefault();
    if (!reviewingEvidence) return;
    if (reviewNote.trim().length < 3) {
      setFeedback({ tone: "error", text: "Review note must be at least 3 characters." });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/evidence/${reviewingEvidence.id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision: reviewDecision, note: reviewNote.trim() }),
      });
      setFeedback({ tone: "success", text: `Evidence marked ${reviewDecision}.` });
      setReviewingEvidence(null);
      setReviewNote("");
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not review evidence." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecideLink(decision: "approve" | "reject") {
    if (!selectedLink) return;
    if (decisionNote.trim().length < 3) {
      setFeedback({ tone: "error", text: "Enter a verification note (minimum 3 characters)." });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/links/${selectedLink.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision, note: decisionNote.trim() }),
      });
      setFeedback({ tone: "success", text: `Link ${decision === "approve" ? "approved" : "rejected"}.` });
      setSelectedLink(null);
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not decide link." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveDesignation() {
    if (!selectedLink) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/links/${selectedLink.id}/designation`, {
        method: "POST",
        body: JSON.stringify({ designation, replace: replaceDesignation }),
      });
      setFeedback({ tone: "success", text: `Designation updated to ${designation}.` });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not update designation." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveFlags() {
    if (!selectedLink) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/links/${selectedLink.id}/flags`, {
        method: "POST",
        body: JSON.stringify({
          can_pickup: flagCanPickup,
          receives_alerts: flagReceivesAlerts,
          can_consent: flagCanConsent,
        }),
      });
      setFeedback({ tone: "success", text: "Guardian link flags updated." });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not update flags." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveAccess() {
    if (!selectedLink) return;
    if (accessReason.trim().length < 3) {
      setFeedback({ tone: "error", text: "Provide a reason (minimum 3 characters) for updating access grants." });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/links/${selectedLink.id}/access`, {
        method: "POST",
        body: JSON.stringify({
          grants: FAM_CATEGORIES.map((category) => ({ category, allowed: grantState[category] })),
          reason: accessReason.trim(),
        }),
      });
      setFeedback({ tone: "success", text: "Per-category access grants saved." });
      setAccessReason("");
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not update access grants." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLifecycle(action: "suspend" | "restore" | "revoke") {
    if (!selectedLink) return;
    if (lifecycleReason.trim().length < 3) {
      setFeedback({ tone: "error", text: "Enter a reason (minimum 3 characters) for this lifecycle action." });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/links/${selectedLink.id}/${action}`, {
        method: "POST",
        body: JSON.stringify({ reason: lifecycleReason.trim() }),
      });
      setFeedback({ tone: "success", text: `Link ${action} completed.` });
      setSelectedLink(null);
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : `Could not ${action} link.` });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCheckContactPlan() {
    if (!planStudentId) return;
    setPlanLoading(true);
    setPlanResult(null);
    try {
      const res = await famFetch<unknown>(
        `/api/v1/family/guardians/students/${planStudentId}/contact-plan?category=${encodeURIComponent(planCategory)}`,
      );
      setPlanResult(res);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not fetch contact plan." });
    } finally {
      setPlanLoading(false);
    }
  }

  const pendingLinksCount = links.filter((l) => l.verification_status === "pending").length;
  const pendingEvidenceCount = evidence.filter((e) => e.status === "pending").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          ariaLabel="Relationship management sections"
          value={tab}
          onChange={setTab}
          items={[
            { id: "links", label: "Guardian links", icon: <Link2 className="h-4 w-4" />, count: links.length },
            { id: "evidence", label: "Evidence review", icon: <FileCheck2 className="h-4 w-4" />, count: pendingEvidenceCount },
            { id: "audit", label: "Access audit & plan", icon: <History className="h-4 w-4" />, count: accessLog.length },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void loadAll()} className={m4BtnGhost} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          {tab === "links" ? (
            <button type="button" onClick={() => setShowCreateLink(true)} className={m4BtnPrimary}>
              <Plus className="h-4 w-4" />
              Request link
            </button>
          ) : null}
          {tab === "evidence" ? (
            <button
              type="button"
              onClick={() => {
                setEvLinkId(links[0]?.id ?? "");
                setShowAddEvidence(true);
              }}
              className={m4BtnPrimary}
            >
              <Plus className="h-4 w-4" />
              Attach evidence
            </button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <FamilyAlert tone={feedback.tone} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </FamilyAlert>
      ) : null}
      {error ? <FamilyAlert tone="error">{error}</FamilyAlert> : null}

      {tab === "links" ? (
        <FamilyCard
          title="Guardian-student links"
          subtitle={`${pendingLinksCount} awaiting verification · Click Manage to approve, configure 11-category access, or view event history`}
          icon={<UserCheck className="h-4 w-4" />}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search student or guardian…"
                  className={`${m4Input} w-52 pl-9 py-2`}
                />
              </div>
              <select
                aria-label="Filter links by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className={`${m4Input} w-40 py-2`}
              >
                <option value="all">All statuses</option>
                <option value="pending">Pending</option>
                <option value="verified">Verified</option>
                <option value="rejected">Rejected</option>
                <option value="restricted">Restricted</option>
                <option value="suspended">Suspended</option>
                <option value="revoked">Revoked</option>
              </select>
            </div>
          }
        >
          {loading ? (
            <FamilySkeleton rows={4} />
          ) : filteredLinks.length === 0 ? (
            <FamilyEmpty
              icon={<Link2 className="h-5 w-5" />}
              title="No guardian links match"
              description="Create a new guardian-student link request or adjust your filter."
            />
          ) : (
            <FamilyTable head={["Student", "Guardian", "Relationship", "Verification", "Access", "Flags", ""]}>
              {filteredLinks.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50/70">
                  <FamilyTd className="font-medium text-adm-navy">
                    {labelOf(directory.studentLabels, l.student_id)}
                  </FamilyTd>
                  <FamilyTd>
                    <div className="font-medium text-slate-900">{labelOf(directory.guardianLabels, l.guardian_id)}</div>
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {l.is_primary ? <StatusPill tone="gold">Primary</StatusPill> : null}
                      {l.is_secondary ? <StatusPill tone="neutral">Secondary</StatusPill> : null}
                    </div>
                  </FamilyTd>
                  <FamilyTd className="capitalize text-slate-700">{humanize(l.relationship)}</FamilyTd>
                  <FamilyTd>
                    <StatusPill tone={linkTone(l.verification_status)}>{humanize(l.verification_status)}</StatusPill>
                  </FamilyTd>
                  <FamilyTd>
                    <StatusPill tone={linkTone(l.access_state)}>{humanize(l.access_state)}</StatusPill>
                  </FamilyTd>
                  <FamilyTd>
                    <div className="flex flex-wrap gap-1 text-[11px] text-slate-600">
                      {l.can_pickup ? <span className="rounded bg-slate-100 px-1.5 py-0.5">Pickup</span> : null}
                      {l.receives_alerts ? <span className="rounded bg-slate-100 px-1.5 py-0.5">Alerts</span> : null}
                      {l.can_consent ? <span className="rounded bg-slate-100 px-1.5 py-0.5">Consent</span> : null}
                    </div>
                  </FamilyTd>
                  <FamilyTd className="text-right">
                    <button type="button" onClick={() => void openLinkDrawer(l)} className={m4BtnGhost}>
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Manage
                    </button>
                  </FamilyTd>
                </tr>
              ))}
            </FamilyTable>
          )}
        </FamilyCard>
      ) : null}

      {tab === "evidence" ? (
        <FamilyCard
          title="Relationship evidence queue"
          subtitle="Review birth certificates, court orders, and government IDs (maker-checker enforced)"
          icon={<FileCheck2 className="h-4 w-4" />}
          action={
            <select
              aria-label="Filter evidence by status"
              value={evidenceStatusFilter}
              onChange={(e) => setEvidenceStatusFilter(e.target.value)}
              className={`${m4Input} w-40 py-2`}
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="accepted">Accepted</option>
              <option value="rejected">Rejected</option>
            </select>
          }
        >
          {loading ? (
            <FamilySkeleton rows={4} />
          ) : filteredEvidence.length === 0 ? (
            <FamilyEmpty
              icon={<FileCheck2 className="h-5 w-5" />}
              title="No evidence documents found"
              description="Attach private storage references and SHA-256 checksums for guardian verification."
            />
          ) : (
            <FamilyTable head={["Link", "Kind", "Checksum (SHA-256)", "Status", "Submitted", ""]}>
              {filteredEvidence.map((ev) => (
                <tr key={ev.id} className="hover:bg-slate-50/70">
                  <FamilyTd className="font-medium text-adm-navy">
                    {linkLabelMap[ev.link_id] ?? `${ev.link_id.slice(0, 8)}…`}
                  </FamilyTd>
                  <FamilyTd className="capitalize text-slate-700">{humanize(ev.kind)}</FamilyTd>
                  <FamilyTd className="font-mono text-xs text-slate-500">{ev.sha256.slice(0, 16)}…</FamilyTd>
                  <FamilyTd>
                    <StatusPill tone={evidenceTone(ev.status)}>{humanize(ev.status)}</StatusPill>
                  </FamilyTd>
                  <FamilyTd className="text-xs text-slate-500">{formatDateTime(ev.created_at)}</FamilyTd>
                  <FamilyTd className="text-right">
                    {ev.status === "pending" ? (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewingEvidence(ev);
                          setReviewDecision("accepted");
                          setReviewNote("");
                        }}
                        className={m4BtnGold}
                      >
                        Review
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">Reviewed {formatDateTime(ev.reviewed_at)}</span>
                    )}
                  </FamilyTd>
                </tr>
              ))}
            </FamilyTable>
          )}
        </FamilyCard>
      ) : null}

      {tab === "audit" ? (
        <div className="space-y-6">
          <FamilyCard
            title="Student contact plan resolver"
            subtitle="Check which guardians can be contacted for a given student and category under active custody and opt-out rules"
            icon={<ShieldCheck className="h-4 w-4" />}
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <FamilyField label="Student">
                <select value={planStudentId} onChange={(e) => setPlanStudentId(e.target.value)} className={m4Input}>
                  <option value="">Select student…</option>
                  {directory.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} {s.admission_no ? `(${s.admission_no})` : ""}
                    </option>
                  ))}
                </select>
              </FamilyField>
              <FamilyField label="Category">
                <select
                  value={planCategory}
                  onChange={(e) => setPlanCategory(e.target.value as FamCategory)}
                  className={m4Input}
                >
                  {FAM_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {humanize(c)}
                    </option>
                  ))}
                </select>
              </FamilyField>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => void handleCheckContactPlan()}
                  disabled={planLoading || !planStudentId}
                  className={`${m4BtnPrimary} w-full`}
                >
                  {planLoading ? "Resolving…" : "Resolve contact plan"}
                </button>
              </div>
            </div>
            {planResult !== null ? (
              <pre className="mt-4 max-h-56 overflow-auto rounded-xl border border-slate-200 bg-slate-50/90 p-3.5 text-xs text-slate-700">
                {JSON.stringify(planResult, null, 2)}
              </pre>
            ) : null}
          </FamilyCard>

          <FamilyCard
            title="Portal access authorization log"
            subtitle="Every guardian access check recorded by authorize_guardian_access"
            icon={<History className="h-4 w-4" />}
            action={
              <select
                aria-label="Filter access log by decision"
                value={auditDecisionFilter}
                onChange={(e) => setAuditDecisionFilter(e.target.value)}
                className={`${m4Input} w-40 py-2`}
              >
                <option value="all">All decisions</option>
                <option value="allow">Allowed</option>
                <option value="deny">Denied</option>
              </select>
            }
          >
            {loading ? (
              <FamilySkeleton rows={4} />
            ) : filteredAudit.length === 0 ? (
              <FamilyEmpty icon={<History className="h-5 w-5" />} title="No portal access events recorded" />
            ) : (
              <FamilyTable head={["Timestamp", "Student", "Guardian", "Category", "Decision", "Reason"]}>
                {filteredAudit.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <FamilyTd className="whitespace-nowrap text-xs text-slate-500">
                      {formatDateTime(row.created_at)}
                    </FamilyTd>
                    <FamilyTd className="font-medium text-adm-navy">
                      {labelOf(directory.studentLabels, row.student_id)}
                    </FamilyTd>
                    <FamilyTd className="text-slate-700">
                      {labelOf(directory.guardianLabels, row.guardian_id)}
                    </FamilyTd>
                    <FamilyTd className="capitalize text-slate-700">{humanize(row.category)}</FamilyTd>
                    <FamilyTd>
                      <StatusPill tone={row.decision === "allow" ? "ok" : "bad"}>{row.decision}</StatusPill>
                    </FamilyTd>
                    <FamilyTd className="text-xs text-slate-600">{row.reason ?? row.purpose}</FamilyTd>
                  </tr>
                ))}
              </FamilyTable>
            )}
          </FamilyCard>
        </div>
      ) : null}

      {/* Create Link Modal */}
      {showCreateLink ? (
        <FamilyModal
          title="Request guardian-student link"
          subtitle="Creates a pending relationship link ready for evidence and maker-checker verification."
          onClose={() => setShowCreateLink(false)}
        >
          <form onSubmit={handleCreateLink} className="space-y-4">
            <FamilyField label="Student">
              <select value={newStudentId} onChange={(e) => setNewStudentId(e.target.value)} className={m4Input} required>
                <option value="">Select student…</option>
                {directory.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} {s.admission_no ? `(${s.admission_no})` : ""}
                  </option>
                ))}
              </select>
            </FamilyField>
            <FamilyField label="Guardian">
              <select
                value={newGuardianId}
                onChange={(e) => setNewGuardianId(e.target.value)}
                className={m4Input}
                required
              >
                <option value="">Select guardian…</option>
                {directory.guardians.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name} {g.phone ? `· ${g.phone}` : ""}
                  </option>
                ))}
              </select>
            </FamilyField>
            <FamilyField label="Relationship">
              <select
                value={newRelationship}
                onChange={(e) => setNewRelationship(e.target.value as (typeof FAM_RELATIONSHIPS)[number])}
                className={m4Input}
              >
                {FAM_RELATIONSHIPS.map((r) => (
                  <option key={r} value={r}>
                    {humanize(r)}
                  </option>
                ))}
              </select>
            </FamilyField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreateLink(false)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                {submitting ? "Creating…" : "Create link"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Add Evidence Modal */}
      {showAddEvidence ? (
        <FamilyModal
          title="Attach relationship evidence"
          subtitle="Provide a private storage key (no public URL) and 64-char SHA-256 digest."
          onClose={() => setShowAddEvidence(false)}
        >
          <form onSubmit={handleAddEvidence} className="space-y-3.5">
            <FamilyField label="Guardian link">
              <select value={evLinkId} onChange={(e) => setEvLinkId(e.target.value)} className={m4Input} required>
                <option value="">Select link…</option>
                {links.map((l) => (
                  <option key={l.id} value={l.id}>
                    {linkLabelMap[l.id]}
                  </option>
                ))}
              </select>
            </FamilyField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Document kind">
                <select
                  value={evKind}
                  onChange={(e) => setEvKind(e.target.value as (typeof FAM_EVIDENCE_KINDS)[number])}
                  className={m4Input}
                >
                  {FAM_EVIDENCE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {humanize(k)}
                    </option>
                  ))}
                </select>
              </FamilyField>
              <FamilyField label="MIME type">
                <select
                  value={evMime}
                  onChange={(e) => setEvMime(e.target.value as "application/pdf" | "image/jpeg" | "image/png")}
                  className={m4Input}
                >
                  <option value="application/pdf">application/pdf</option>
                  <option value="image/jpeg">image/jpeg</option>
                  <option value="image/png">image/png</option>
                </select>
              </FamilyField>
            </div>
            <FamilyField label="Private storage key" hint="e.g. fam/evidence/2026/birth-cert-001.pdf">
              <input
                value={evDocRef}
                onChange={(e) => setEvDocRef(e.target.value)}
                placeholder="fam/evidence/..."
                className={m4Input}
                required
              />
            </FamilyField>
            <FamilyField label="SHA-256 digest (64 hex chars)">
              <input
                value={evSha256}
                onChange={(e) => setEvSha256(e.target.value)}
                placeholder="a1b2c3..."
                className={`${m4Input} font-mono text-xs`}
                required
              />
            </FamilyField>
            <FamilyField label="File size in bytes (optional)">
              <input
                type="number"
                min={1}
                max={26214400}
                value={evSize}
                onChange={(e) => setEvSize(e.target.value)}
                placeholder="245760"
                className={m4Input}
              />
            </FamilyField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddEvidence(false)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                {submitting ? "Attaching…" : "Attach evidence"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Review Evidence Modal */}
      {reviewingEvidence ? (
        <FamilyModal
          title="Review relationship evidence"
          subtitle={`${humanize(reviewingEvidence.kind)} · ${linkLabelMap[reviewingEvidence.link_id] ?? reviewingEvidence.link_id}`}
          onClose={() => setReviewingEvidence(null)}
        >
          <form onSubmit={handleReviewEvidence} className="space-y-4">
            <FamilyField label="Decision">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setReviewDecision("accepted")}
                  className={reviewDecision === "accepted" ? m4BtnPrimary : m4BtnGhost}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => setReviewDecision("rejected")}
                  className={reviewDecision === "rejected" ? m4BtnDangerSolid : m4BtnGhost}
                >
                  <XCircle className="h-4 w-4" />
                  Reject
                </button>
              </div>
            </FamilyField>
            <FamilyField label="Verification note">
              <textarea
                rows={3}
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder="Record document verification details…"
                className={m4Input}
                required
              />
            </FamilyField>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReviewingEvidence(null)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                {submitting ? "Saving…" : "Submit review"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Link Management Drawer */}
      {selectedLink ? (
        <FamilyDrawer
          title={`${labelOf(directory.guardianLabels, selectedLink.guardian_id)} → ${labelOf(directory.studentLabels, selectedLink.student_id)}`}
          subtitle={
            <span className="flex flex-wrap items-center gap-2 pt-1">
              <StatusPill tone={linkTone(selectedLink.verification_status)}>
                {humanize(selectedLink.verification_status)}
              </StatusPill>
              <StatusPill tone={linkTone(selectedLink.access_state)}>
                Access: {humanize(selectedLink.access_state)}
              </StatusPill>
              <span className="capitalize text-xs text-slate-500">{humanize(selectedLink.relationship)}</span>
            </span>
          }
          onClose={() => setSelectedLink(null)}
        >
          {/* Verification decision */}
          {selectedLink.verification_status === "pending" ? (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-4 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-amber-900">
                Maker-checker verification decision
              </div>
              <FamilyField label="Decision note">
                <input
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder="Verified against admission register & birth certificate"
                  className={m4Input}
                />
              </FamilyField>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleDecideLink("approve")}
                  className={m4BtnPrimary}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Approve link
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleDecideLink("reject")}
                  className={m4BtnDanger}
                >
                  <XCircle className="h-4 w-4" />
                  Reject link
                </button>
              </div>
            </div>
          ) : null}

          {/* Designation */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Guardian designation</div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={designation}
                onChange={(e) => setDesignation(e.target.value as "primary" | "secondary" | "none")}
                className={`${m4Input} w-44`}
              >
                <option value="primary">Primary guardian</option>
                <option value="secondary">Secondary guardian</option>
                <option value="none">None</option>
              </select>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={replaceDesignation}
                  onChange={(e) => setReplaceDesignation(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Replace existing holder
              </label>
              <button type="button" disabled={submitting} onClick={() => void handleSaveDesignation()} className={m4BtnGhost}>
                Update designation
              </button>
            </div>
          </div>

          {/* Operational flags */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Operational permissions</div>
            <div className="flex flex-wrap gap-4 text-sm text-slate-700">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={flagCanPickup}
                  onChange={(e) => setFlagCanPickup(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Can pick up student
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={flagReceivesAlerts}
                  onChange={(e) => setFlagReceivesAlerts(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Receives alerts
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={flagCanConsent}
                  onChange={(e) => setFlagCanConsent(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Can sign consents
              </label>
            </div>
            <button type="button" disabled={submitting} onClick={() => void handleSaveFlags()} className={m4BtnGhost}>
              Save flags
            </button>
          </div>

          {/* 11-category access grants */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Portal category access (11 categories)
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {FAM_CATEGORIES.map((cat) => (
                <label
                  key={cat}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium capitalize transition-colors ${
                    grantState[cat]
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                      : "border-slate-200 bg-slate-50 text-slate-500"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={grantState[cat]}
                    onChange={(e) => setGrantState((prev) => ({ ...prev, [cat]: e.target.checked }))}
                    className="h-3.5 w-3.5 rounded border-slate-300"
                  />
                  {humanize(cat)}
                </label>
              ))}
            </div>
            <FamilyField label="Reason for access change">
              <input
                value={accessReason}
                onChange={(e) => setAccessReason(e.target.value)}
                placeholder="e.g. Updated per parent request"
                className={m4Input}
              />
            </FamilyField>
            <button type="button" disabled={submitting} onClick={() => void handleSaveAccess()} className={m4BtnPrimary}>
              Save category grants
            </button>
          </div>

          {/* Principal-only lifecycle controls */}
          {principal ? (
            <div className="rounded-xl border border-rose-200/80 bg-rose-50/40 p-4 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-rose-800">
                <ShieldAlert className="h-4 w-4" />
                Principal lifecycle controls
              </div>
              <FamilyField label="Reason (required)">
                <input
                  value={lifecycleReason}
                  onChange={(e) => setLifecycleReason(e.target.value)}
                  placeholder="Document legal or safeguarding basis…"
                  className={m4Input}
                />
              </FamilyField>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleLifecycle("suspend")}
                  className={m4BtnDanger}
                >
                  Suspend access
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleLifecycle("restore")}
                  className={m4BtnGhost}
                >
                  Restore access
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleLifecycle("revoke")}
                  className={m4BtnDangerSolid}
                >
                  Revoke link permanently
                </button>
              </div>
            </div>
          ) : null}

          {/* Link event history */}
          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Relationship event history</div>
            {eventsLoading ? (
              <FamilySkeleton rows={2} />
            ) : linkEvents.length === 0 ? (
              <p className="text-xs text-slate-500">No events recorded for this link yet.</p>
            ) : (
              <ul className="space-y-2">
                {linkEvents.map((ev) => (
                  <li key={ev.id} className="rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold capitalize text-adm-navy">{humanize(ev.event_type)}</span>
                      <span className="text-slate-400">{formatDateTime(ev.created_at)}</span>
                    </div>
                    {ev.note ? <p className="mt-1 text-slate-600">{ev.note}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </FamilyDrawer>
      ) : null}
    </div>
  );
}
