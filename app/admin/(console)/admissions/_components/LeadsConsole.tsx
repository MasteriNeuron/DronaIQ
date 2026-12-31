"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Inbox,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import type { AdmissionsDirectory } from "../_lib/directory";
import {
  AdmissionsApiError,
  CALL_OUTCOMES,
  FOLLOWUP_KINDS,
  LEAD_STAGES,
  SOURCE_KINDS,
  admFetch,
  canEnrollRole,
  formatDateTime,
  humanize,
  labelOf,
  makeIdempotencyKey,
  validatePhone,
  validateSnakeKey,
  type LeadDetail,
  type LeadSummary,
} from "../_lib/api";
import {
  AdmAlert,
  AdmCard,
  AdmDrawer,
  AdmEmpty,
  AdmField,
  AdmModal,
  AdmSkeleton,
  AdmTable,
  AdmTd,
  SegmentedTabs,
  StatusPill,
  m2BtnDanger,
  m2BtnGhost,
  m2BtnGold,
  m2BtnPrimary,
  m2Input,
  type PillTone,
} from "./AdmissionsUI";

type TabId = "inbox" | "sources" | "counsellors";
const PAGE_SIZE = 25;

function stageTone(stage: string): PillTone {
  if (stage === "enrolled") return "ok";
  if (stage === "applied" || stage === "visited") return "gold";
  if (stage === "new" || stage === "contacted" || stage === "visit_scheduled") return "warn";
  if (stage === "lost") return "bad";
  return "neutral";
}

export function LeadsConsole({ role, directory }: { role: string; directory: AdmissionsDirectory }) {
  const canEnroll = canEnrollRole(role);
  const [tab, setTab] = useState<TabId>("inbox");

  const [leads, setLeads] = useState<LeadSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Filters
  const [q, setQ] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);

  // Create Lead modal
  const [showCreate, setShowCreate] = useState(false);
  const [parentName, setParentName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [childName, setChildName] = useState("");
  const [classApplying, setClassApplying] = useState("");
  const [sourceKey, setSourceKey] = useState(directory.sources[0]?.key ?? "");
  const [campaign, setCampaign] = useState("");
  const [notes, setNotes] = useState("");

  // Lead Detail Drawer
  const [selectedLead, setSelectedLead] = useState<LeadDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [assignTo, setAssignTo] = useState(directory.staff[0]?.user_id ?? "");
  const [fuKind, setFuKind] = useState<(typeof FOLLOWUP_KINDS)[number]>("call");
  const [fuTitle, setFuTitle] = useState("");
  const [fuDue, setFuDue] = useState(() => new Date(Date.now() + 86400_000).toISOString().slice(0, 16));
  const [callDir, setCallDir] = useState<"outbound" | "inbound">("outbound");
  const [callOutcome, setCallOutcome] = useState<(typeof CALL_OUTCOMES)[number]>("connected");
  const [callDuration, setCallDuration] = useState("120");
  const [callNotes, setCallNotes] = useState("");
  const [lostReason, setLostReason] = useState("");
  const [startSessionId, setStartSessionId] = useState(directory.sessions.find((s) => s.is_current)?.id ?? directory.sessions[0]?.id ?? "");
  const [startClassId, setStartClassId] = useState(directory.classes[0]?.id ?? "");

  // Source & Counsellor forms (Principal / admissions:enroll)
  const [srcKey, setSrcKey] = useState("");
  const [srcName, setSrcName] = useState("");
  const [srcKind, setSrcKind] = useState<(typeof SOURCE_KINDS)[number]>("campaign");
  const [counUser, setCounUser] = useState(directory.staff[0]?.user_id ?? "");
  const [counMaxOpen, setCounMaxOpen] = useState(60);
  const [counActive, setCounActive] = useState(true);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
      if (q.trim()) params.set("q", q.trim());
      if (stageFilter) params.set("stage", stageFilter);
      if (overdueOnly) params.set("overdue", "true");
      const res = await admFetch<{ items: LeadSummary[]; total: number }>(
        `/api/v1/admissions-crm/leads?${params.toString()}`,
      );
      setLeads(res.items ?? []);
      setTotal(res.total ?? 0);
    } catch (e) {
      setError(e instanceof AdmissionsApiError ? e.message : "Could not load leads.");
    } finally {
      setLoading(false);
    }
  }, [offset, q, stageFilter, overdueOnly]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadLeads();
    });
    return () => {
      active = false;
    };
  }, [loadLeads]);

  const openLead = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const detail = await admFetch<LeadDetail>(`/api/v1/admissions-crm/leads/${id}`);
      setSelectedLead(detail);
      if (detail.counsellor_id) setAssignTo(detail.counsellor_id);
    } catch (e) {
      setFeedback({ tone: "error", text: e instanceof AdmissionsApiError ? e.message : "Could not load lead details." });
    } finally {
      setDetailLoading(false);
    }
  }, []);

  async function handleCreateLead(e: React.FormEvent) {
    e.preventDefault();
    const phoneErr = validatePhone(phone);
    if (phoneErr) {
      setFeedback({ tone: "error", text: phoneErr });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch("/api/v1/admissions-crm/leads", {
        method: "POST",
        idempotencyKey: makeIdempotencyKey("lead"),
        body: JSON.stringify({
          parent_name: parentName.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          child_name: childName.trim() || undefined,
          class_applying: classApplying.trim() || undefined,
          source_key: sourceKey || undefined,
          campaign: campaign.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      setFeedback({ tone: "success", text: `Enquiry for ${parentName.trim()} created.` });
      setShowCreate(false);
      setParentName("");
      setPhone("");
      setEmail("");
      setChildName("");
      setClassApplying("");
      setCampaign("");
      setNotes("");
      setOffset(0);
      await loadLeads();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not create enquiry." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAssign() {
    if (!selectedLead || !assignTo) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch(`/api/v1/admissions-crm/leads/${selectedLead.id}/assign`, {
        method: "POST",
        body: JSON.stringify({ to: assignTo }),
      });
      setFeedback({ tone: "success", text: "Counsellor assigned." });
      await Promise.all([openLead(selectedLead.id), loadLeads()]);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not assign lead." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateFollowup(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLead || !fuTitle.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch(`/api/v1/admissions-crm/leads/${selectedLead.id}/followups`, {
        method: "POST",
        body: JSON.stringify({
          kind: fuKind,
          title: fuTitle.trim(),
          due_at: new Date(fuDue).toISOString(),
          assigned_to: assignTo || undefined,
        }),
      });
      setFeedback({ tone: "success", text: "Follow-up task scheduled." });
      setFuTitle("");
      await Promise.all([openLead(selectedLead.id), loadLeads()]);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not schedule follow-up." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCompleteFollowup(id: string, cancel = false) {
    if (!selectedLead) return;
    setSubmitting(true);
    try {
      await admFetch(`/api/v1/admissions-crm/followups/${id}/complete`, {
        method: "POST",
        body: JSON.stringify({ outcome: cancel ? undefined : "Completed by admissions desk", cancel }),
      });
      await Promise.all([openLead(selectedLead.id), loadLeads()]);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not update follow-up." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogCall(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLead) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch(`/api/v1/admissions-crm/leads/${selectedLead.id}/calls`, {
        method: "POST",
        body: JSON.stringify({
          direction: callDir,
          outcome: callOutcome,
          duration_s: Number(callDuration) || 0,
          notes: callNotes.trim() || undefined,
        }),
      });
      setFeedback({ tone: "success", text: "Call logged to timeline." });
      setCallNotes("");
      await Promise.all([openLead(selectedLead.id), loadLeads()]);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not log call." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStartApplication() {
    if (!selectedLead || !startSessionId || !startClassId) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await admFetch<{ application_no?: string; id?: string }>("/api/v1/admissions-crm/applications", {
        method: "POST",
        body: JSON.stringify({ lead: selectedLead.id, session: startSessionId, class: startClassId }),
      });
      setFeedback({
        tone: "success",
        text: `Application ${res.application_no ?? ""} started. Open Applications & Docs to review or issue a parent link.`,
      });
      await Promise.all([openLead(selectedLead.id), loadLeads()]);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not start application." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMarkLost() {
    if (!selectedLead || !lostReason.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch(`/api/v1/admissions-crm/leads/${selectedLead.id}/lost`, {
        method: "POST",
        body: JSON.stringify({ reason: lostReason.trim() }),
      });
      setFeedback({ tone: "info", text: "Lead marked as lost." });
      setLostReason("");
      await Promise.all([openLead(selectedLead.id), loadLeads()]);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not mark lead lost." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResolveDuplicate(dupId: string, decision: "merged" | "dismissed") {
    if (!selectedLead) return;
    setSubmitting(true);
    try {
      await admFetch(`/api/v1/admissions-crm/duplicates/${dupId}/resolve`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      setFeedback({ tone: "success", text: `Duplicate marked ${decision}.` });
      await Promise.all([openLead(selectedLead.id), loadLeads()]);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not resolve duplicate." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveSource(e: React.FormEvent) {
    e.preventDefault();
    const keyErr = validateSnakeKey(srcKey);
    if (keyErr) {
      setFeedback({ tone: "error", text: keyErr });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch("/api/v1/admissions-crm/sources", {
        method: "PUT",
        body: JSON.stringify({ key: srcKey.trim(), name: srcName.trim(), kind: srcKind, active: true }),
      });
      setFeedback({ tone: "success", text: `Source "${srcName.trim()}" saved.` });
      setSrcKey("");
      setSrcName("");
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not save source." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveCounsellor(e: React.FormEvent) {
    e.preventDefault();
    if (!counUser) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch("/api/v1/admissions-crm/counsellors", {
        method: "PUT",
        body: JSON.stringify({ user: counUser, active: counActive, max_open: Number(counMaxOpen) }),
      });
      setFeedback({ tone: "success", text: "Counsellor roster updated." });
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not update counsellor." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          ariaLabel="Enquiries and CRM sections"
          value={tab}
          onChange={setTab}
          items={[
            { id: "inbox", label: "Enquiry inbox", icon: <Inbox className="h-4 w-4" />, count: total },
            { id: "sources", label: "Sources & campaigns", icon: <Settings2 className="h-4 w-4" />, count: directory.sources.length },
            { id: "counsellors", label: "Counsellor roster", icon: <Users className="h-4 w-4" />, count: directory.staff.length },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void loadLeads()} className={m2BtnGhost} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button type="button" onClick={() => setShowCreate(true)} className={m2BtnPrimary}>
            <Plus className="h-4 w-4" />
            New enquiry
          </button>
        </div>
      </div>

      {feedback ? (
        <AdmAlert tone={feedback.tone} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </AdmAlert>
      ) : null}
      {error ? <AdmAlert tone="error">{error}</AdmAlert> : null}

      {tab === "inbox" ? (
        <AdmCard
          title="Enquiry pipeline"
          subtitle="Click any lead to assign a counsellor, schedule follow-ups, log calls, or start an online application"
          icon={<Inbox className="h-4 w-4" />}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setOffset(0);
                  }}
                  placeholder="Parent, child, or phone…"
                  className={`${m2Input} w-52 pl-9 py-2`}
                />
              </div>
              <select
                aria-label="Filter leads by stage"
                value={stageFilter}
                onChange={(e) => {
                  setStageFilter(e.target.value);
                  setOffset(0);
                }}
                className={`${m2Input} w-40 py-2`}
              >
                <option value="">All stages</option>
                {LEAD_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {humanize(st)}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={overdueOnly}
                  onChange={(e) => {
                    setOverdueOnly(e.target.checked);
                    setOffset(0);
                  }}
                />
                Overdue only
              </label>
            </div>
          }
        >
          {loading ? (
            <AdmSkeleton rows={5} />
          ) : leads.length === 0 ? (
            <AdmEmpty
              icon={<Inbox className="h-5 w-5" />}
              title="No enquiries match your filters"
              description="Create a new walk-in/phone enquiry or clear the active filter."
            />
          ) : (
            <>
              <AdmTable head={["Parent & Child", "Class", "Stage", "Counsellor", "Next Follow-up", ""]}>
                {leads.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/70">
                    <AdmTd>
                      <div className="font-medium text-adm-navy">{l.parent_name}</div>
                      <div className="text-xs text-slate-500">
                        {l.child_name ? `${l.child_name} · ` : ""}
                        <span className="font-mono">{l.phone}</span>
                      </div>
                      {l.pending_duplicates > 0 ? (
                        <div className="mt-1">
                          <StatusPill tone="warn">{l.pending_duplicates} possible duplicate</StatusPill>
                        </div>
                      ) : null}
                    </AdmTd>
                    <AdmTd className="text-slate-700">{l.class_applying ?? "—"}</AdmTd>
                    <AdmTd>
                      <StatusPill tone={stageTone(l.stage)}>{humanize(l.stage)}</StatusPill>
                    </AdmTd>
                    <AdmTd className="text-xs capitalize text-slate-600">
                      {labelOf(directory.staffLabels, l.counsellor_id)}
                    </AdmTd>
                    <AdmTd className="text-xs text-slate-500">{formatDateTime(l.next_follow_up_at)}</AdmTd>
                    <AdmTd className="text-right">
                      <button type="button" onClick={() => void openLead(l.id)} className={m2BtnGhost}>
                        Open
                      </button>
                    </AdmTd>
                  </tr>
                ))}
              </AdmTable>

              <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                <span>
                  Showing {offset + 1}–{Math.min(offset + leads.length, total)} of {total}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={offset === 0}
                    onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                    className={m2BtnGhost}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={offset + PAGE_SIZE >= total}
                    onClick={() => setOffset(offset + PAGE_SIZE)}
                    className={m2BtnGhost}
                  >
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </>
          )}
        </AdmCard>
      ) : null}

      {tab === "sources" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <AdmCard title="Configured enquiry sources" icon={<Settings2 className="h-4 w-4" />}>
            {directory.sources.length === 0 ? (
              <AdmEmpty title="No sources configured yet" />
            ) : (
              <AdmTable head={["Key", "Name", "Channel", "Status"]}>
                {directory.sources.map((s) => (
                  <tr key={s.id}>
                    <AdmTd className="font-mono text-xs text-adm-navy">{s.key}</AdmTd>
                    <AdmTd className="font-medium text-slate-900">{s.name}</AdmTd>
                    <AdmTd className="capitalize text-xs text-slate-600">{humanize(s.kind)}</AdmTd>
                    <AdmTd>
                      <StatusPill tone={s.is_active ? "ok" : "neutral"}>{s.is_active ? "Active" : "Inactive"}</StatusPill>
                    </AdmTd>
                  </tr>
                ))}
              </AdmTable>
            )}
          </AdmCard>
          <AdmCard
            title="Add or update source"
            subtitle={canEnroll ? "Principal / admissions:enroll permission" : "Requires Principal role"}
            icon={<Plus className="h-4 w-4" />}
          >
            <form onSubmit={handleSaveSource} className="space-y-3.5">
              <AdmField label="Source key (snake_case)">
                <input
                  disabled={!canEnroll}
                  value={srcKey}
                  onChange={(e) => setSrcKey(e.target.value)}
                  placeholder="instagram_2026"
                  className={`${m2Input} font-mono text-xs`}
                  required
                />
              </AdmField>
              <AdmField label="Display name">
                <input
                  disabled={!canEnroll}
                  value={srcName}
                  onChange={(e) => setSrcName(e.target.value)}
                  placeholder="Instagram Admissions 2026"
                  className={m2Input}
                  required
                />
              </AdmField>
              <AdmField label="Channel kind">
                <select
                  disabled={!canEnroll}
                  value={srcKind}
                  onChange={(e) => setSrcKind(e.target.value as (typeof SOURCE_KINDS)[number])}
                  className={m2Input}
                >
                  {SOURCE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {humanize(k)}
                    </option>
                  ))}
                </select>
              </AdmField>
              <button type="submit" disabled={!canEnroll || submitting} className={m2BtnPrimary}>
                Save source
              </button>
            </form>
          </AdmCard>
        </div>
      ) : null}

      {tab === "counsellors" ? (
        <AdmCard
          title="Counsellor capacity roster"
          subtitle="Configure active admissions counsellors and open-lead capacity caps"
          icon={<Users className="h-4 w-4" />}
        >
          <form onSubmit={handleSaveCounsellor} className="grid gap-4 sm:grid-cols-3">
            <AdmField label="Staff member">
              <select
                disabled={!canEnroll}
                value={counUser}
                onChange={(e) => setCounUser(e.target.value)}
                className={m2Input}
                required
              >
                <option value="">Select staff…</option>
                {directory.staff.map((s) => (
                  <option key={s.user_id} value={s.user_id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </AdmField>
            <AdmField label="Max open leads">
              <input
                type="number"
                min={1}
                max={500}
                disabled={!canEnroll}
                value={counMaxOpen}
                onChange={(e) => setCounMaxOpen(Number(e.target.value))}
                className={m2Input}
              />
            </AdmField>
            <div className="flex items-end gap-3">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  disabled={!canEnroll}
                  checked={counActive}
                  onChange={(e) => setCounActive(e.target.checked)}
                />
                Active
              </label>
              <button type="submit" disabled={!canEnroll || submitting} className={m2BtnPrimary}>
                Save
              </button>
            </div>
          </form>
        </AdmCard>
      ) : null}

      {/* Create Enquiry Modal */}
      {showCreate ? (
        <AdmModal title="Create new enquiry" subtitle="Automatically checks for duplicate phone/child records." onClose={() => setShowCreate(false)}>
          <form onSubmit={handleCreateLead} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <AdmField label="Parent / guardian name">
                <input value={parentName} onChange={(e) => setParentName(e.target.value)} className={m2Input} required />
              </AdmField>
              <AdmField label="Phone">
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+919876543210"
                  className={m2Input}
                  required
                />
              </AdmField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <AdmField label="Child name (optional)">
                <input value={childName} onChange={(e) => setChildName(e.target.value)} className={m2Input} />
              </AdmField>
              <AdmField label="Class applying for (optional)">
                <input
                  value={classApplying}
                  onChange={(e) => setClassApplying(e.target.value)}
                  placeholder="Grade 1"
                  className={m2Input}
                />
              </AdmField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <AdmField label="Email (optional)">
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={m2Input} />
              </AdmField>
              <AdmField label="Source">
                <select value={sourceKey} onChange={(e) => setSourceKey(e.target.value)} className={m2Input}>
                  <option value="">Unspecified</option>
                  {directory.sources.map((s) => (
                    <option key={s.id} value={s.key}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </AdmField>
            </div>
            <AdmField label="Campaign (optional)">
              <input value={campaign} onChange={(e) => setCampaign(e.target.value)} className={m2Input} />
            </AdmField>
            <AdmField label="Notes (optional)">
              <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={m2Input} />
            </AdmField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className={m2BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m2BtnPrimary}>
                {submitting ? "Creating…" : "Create enquiry"}
              </button>
            </div>
          </form>
        </AdmModal>
      ) : null}

      {/* Lead Detail Drawer */}
      {selectedLead ? (
        <AdmDrawer
          title={selectedLead.parent_name}
          subtitle={
            <span className="flex flex-wrap items-center gap-2 pt-1">
              <StatusPill tone={stageTone(selectedLead.stage)}>{humanize(selectedLead.stage)}</StatusPill>
              <span className="font-mono text-xs">{selectedLead.phone}</span>
              {selectedLead.child_name ? <span>· {selectedLead.child_name}</span> : null}
            </span>
          }
          onClose={() => setSelectedLead(null)}
        >
          {detailLoading ? <AdmSkeleton rows={3} /> : null}

          {/* Assign & Convert to Application */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <UserPlus className="h-3.5 w-3.5" />
                Assign counsellor
              </div>
              <select value={assignTo} onChange={(e) => setAssignTo(e.target.value)} className={m2Input}>
                <option value="">Select staff…</option>
                {directory.staff.map((s) => (
                  <option key={s.user_id} value={s.user_id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <button type="button" disabled={submitting || !assignTo} onClick={() => void handleAssign()} className={m2BtnGhost}>
                Assign
              </button>
            </div>

            <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-900">
                <FilePlus2 className="h-3.5 w-3.5" />
                Start online application
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select value={startSessionId} onChange={(e) => setStartSessionId(e.target.value)} className={`${m2Input} py-1.5 text-xs`}>
                  {directory.sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select value={startClassId} onChange={(e) => setStartClassId(e.target.value)} className={`${m2Input} py-1.5 text-xs`}>
                  {directory.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                disabled={submitting || !startSessionId || !startClassId}
                onClick={() => void handleStartApplication()}
                className={m2BtnGold}
              >
                Start application
              </button>
            </div>
          </div>

          {/* Pending Duplicates */}
          {selectedLead.duplicates.some((d) => d.status === "pending") ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-amber-900">Possible duplicates</div>
              {selectedLead.duplicates
                .filter((d) => d.status === "pending")
                .map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-700">{d.reason ?? `Duplicate candidate ${d.id.slice(0, 8)}…`}</span>
                    <div className="flex gap-1.5">
                      <button type="button" onClick={() => void handleResolveDuplicate(d.id, "merged")} className={m2BtnPrimary}>
                        Merge
                      </button>
                      <button type="button" onClick={() => void handleResolveDuplicate(d.id, "dismissed")} className={m2BtnGhost}>
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          ) : null}

          {/* Follow-up tasks */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <CalendarClock className="h-3.5 w-3.5" />
              Follow-up tasks ({selectedLead.followups.length})
            </div>
            <form onSubmit={handleCreateFollowup} className="grid gap-2 sm:grid-cols-3">
              <select
                value={fuKind}
                onChange={(e) => setFuKind(e.target.value as (typeof FOLLOWUP_KINDS)[number])}
                className={`${m2Input} py-2 text-xs`}
              >
                {FOLLOWUP_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {humanize(k)}
                  </option>
                ))}
              </select>
              <input
                value={fuTitle}
                onChange={(e) => setFuTitle(e.target.value)}
                placeholder="Call back about campus tour"
                className={`${m2Input} py-2 text-xs`}
                required
              />
              <input
                type="datetime-local"
                value={fuDue}
                onChange={(e) => setFuDue(e.target.value)}
                className={`${m2Input} py-2 text-xs`}
                required
              />
              <div className="sm:col-span-3">
                <button type="submit" disabled={submitting} className={m2BtnGhost}>
                  Schedule follow-up
                </button>
              </div>
            </form>
            <ul className="space-y-1.5">
              {selectedLead.followups.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                  <div>
                    <span className="font-semibold text-adm-navy">{f.title}</span>
                    <span className="ml-2 text-slate-500">
                      ({f.kind} · due {formatDateTime(f.due_at)})
                    </span>
                  </div>
                  {f.status === "open" ? (
                    <div className="flex gap-1">
                      <button type="button" onClick={() => void handleCompleteFollowup(f.id, false)} className="text-emerald-700 hover:underline">
                        <CheckCircle2 className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => void handleCompleteFollowup(f.id, true)} className="text-rose-600 hover:underline">
                        <XCircle className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <StatusPill tone={f.status === "done" ? "ok" : "neutral"}>{f.status}</StatusPill>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {/* Call log */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <PhoneCall className="h-3.5 w-3.5" />
              Log call ({selectedLead.calls.length})
            </div>
            <form onSubmit={handleLogCall} className="grid gap-2 sm:grid-cols-3">
              <select value={callDir} onChange={(e) => setCallDir(e.target.value as "outbound" | "inbound")} className={`${m2Input} py-2 text-xs`}>
                <option value="outbound">Outbound</option>
                <option value="inbound">Inbound</option>
              </select>
              <select
                value={callOutcome}
                onChange={(e) => setCallOutcome(e.target.value as (typeof CALL_OUTCOMES)[number])}
                className={`${m2Input} py-2 text-xs`}
              >
                {CALL_OUTCOMES.map((o) => (
                  <option key={o} value={o}>
                    {humanize(o)}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                value={callDuration}
                onChange={(e) => setCallDuration(e.target.value)}
                placeholder="Seconds"
                className={`${m2Input} py-2 text-xs`}
              />
              <input
                value={callNotes}
                onChange={(e) => setCallNotes(e.target.value)}
                placeholder="Call summary…"
                className={`${m2Input} py-2 text-xs sm:col-span-2`}
              />
              <button type="submit" disabled={submitting} className={m2BtnGhost}>
                Log call
              </button>
            </form>
            {selectedLead.calls.length > 0 ? (
              <ul className="space-y-1.5">
                {selectedLead.calls.map((c) => (
                  <li key={c.id} className="rounded-lg bg-slate-50 px-3 py-2 text-xs">
                    <div className="flex justify-between text-slate-500">
                      <span className="font-medium capitalize text-adm-navy">
                        {c.direction} · {humanize(c.outcome)} ({c.duration_s}s)
                      </span>
                      <span>{formatDateTime(c.called_at)}</span>
                    </div>
                    {c.notes ? <p className="mt-1 text-slate-600">{c.notes}</p> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {/* Stage timeline */}
          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Stage timeline</div>
            {selectedLead.history.length === 0 ? (
              <p className="text-xs text-slate-500">No stage changes yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {selectedLead.history.map((h) => (
                  <li key={h.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                    <span className="capitalize text-adm-navy">
                      {h.from_stage ? `${humanize(h.from_stage)} → ` : ""}
                      <strong>{humanize(h.to_stage)}</strong>
                    </span>
                    <span className="text-slate-400">{formatDateTime(h.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Mark lost */}
          {selectedLead.stage !== "lost" && selectedLead.stage !== "enrolled" ? (
            <div className="rounded-xl border border-rose-200/80 bg-rose-50/40 p-4 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-rose-800">Close enquiry as lost</div>
              <div className="flex gap-2">
                <input
                  value={lostReason}
                  onChange={(e) => setLostReason(e.target.value)}
                  placeholder="Reason (e.g. Chose another campus)…"
                  className={m2Input}
                />
                <button type="button" disabled={submitting || !lostReason.trim()} onClick={() => void handleMarkLost()} className={m2BtnDanger}>
                  Mark lost
                </button>
              </div>
            </div>
          ) : null}
        </AdmDrawer>
      ) : null}
    </div>
  );
}
