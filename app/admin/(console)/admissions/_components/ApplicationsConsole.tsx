"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileCheck2,
  FileText,
  KeyRound,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import type { AdmissionsDirectory, DirectoryApplication } from "../_lib/directory";
import {
  APPROVAL_ACTIONS,
  APP_STATUSES,
  AdmissionsApiError,
  FORM_FIELD_TYPES,
  TRANSITION_TARGETS,
  admFetch,
  canEnrollRole,
  formatDateTime,
  humanize,
  labelOf,
  makeIdempotencyKey,
  validateSnakeKey,
  type ApplicationDetail,
  type ApplicationDocRow,
  type FormFieldDef,
  type FormVersionData,
} from "../_lib/api";
import {
  AdmAlert,
  AdmCard,
  AdmDrawer,
  AdmEmpty,
  AdmField,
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

type TabId = "apps" | "form" | "requirements";

function appTone(status: string): PillTone {
  if (status === "enrolled" || status === "accepted" || status === "verified") return "ok";
  if (status === "offered" || status === "shortlisted" || status === "waived") return "gold";
  if (status === "submitted" || status === "under_review" || status === "waitlisted" || status === "handoff_pending" || status === "uploaded" || status === "pending") return "warn";
  if (status === "rejected" || status === "withdrawn" || status === "cancelled" || status === "missing") return "bad";
  return "neutral";
}

export function ApplicationsConsole({
  role,
  tenantSlug,
  directory,
}: {
  role: string;
  tenantSlug: string;
  directory: AdmissionsDirectory;
}) {
  const canEnroll = canEnrollRole(role);
  const [tab, setTab] = useState<TabId>("apps");
  const [apps, setApps] = useState<DirectoryApplication[]>(directory.applications);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Selected Application Drawer
  const [selectedApp, setSelectedApp] = useState<ApplicationDetail | null>(null);
  const [docs, setDocs] = useState<ApplicationDocRow[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [transitionTo, setTransitionTo] = useState<(typeof TRANSITION_TARGETS)[number]>("under_review");
  const [transitionReason, setTransitionReason] = useState("");
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [approvalAction, setApprovalAction] = useState<(typeof APPROVAL_ACTIONS)[number]>("approve_admission");
  const [approvalReason, setApprovalReason] = useState("");
  const [offerCategory, setOfferCategory] = useState("general");
  const [docAttachRef, setDocAttachRef] = useState<Record<string, string>>({});
  const [docReason, setDocReason] = useState("");

  // Form Builder
  const [formVersion, setFormVersion] = useState<FormVersionData | null>(null);
  const [formLoading, setFormLoading] = useState(false);
  const [draftFields, setDraftFields] = useState<FormFieldDef[]>([
    { key: "previous_school", type: "text", label: "Previous School Name", required: false },
    { key: "transport_needed", type: "boolean", label: "Requires School Bus Transport", required: false },
  ]);

  // Document Requirements
  const [reqKey, setReqKey] = useState("");
  const [reqLabel, setReqLabel] = useState("");
  const [reqMandatory, setReqMandatory] = useState(true);
  const [reqClassId, setReqClassId] = useState("");

  const loadForm = useCallback(async () => {
    setFormLoading(true);
    try {
      const res = await admFetch<FormVersionData | null>("/api/v1/admissions-crm/form");
      if (res && res.id) {
        setFormVersion(res);
        if (Array.isArray(res.fields) && res.fields.length > 0) setDraftFields(res.fields);
      }
    } catch {
      // ignore if no form version yet
    } finally {
      setFormLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadForm();
    });
    return () => {
      active = false;
    };
  }, [loadForm]);

  const openApplication = useCallback(async (id: string) => {
    setDrawerLoading(true);
    setIssuedToken(null);
    try {
      const [detail, docsRes] = await Promise.all([
        admFetch<ApplicationDetail>(`/api/v1/admissions-crm/applications/${id}`),
        admFetch<ApplicationDocRow[] | { items?: ApplicationDocRow[] }>(`/api/v1/admissions-crm/applications/${id}/documents`),
      ]);
      setSelectedApp(detail);
      setDocs(Array.isArray(docsRes) ? docsRes : (docsRes.items ?? []));
      setApps((prev) => prev.map((a) => (a.id === id ? { ...a, status: detail.status, fee_status: detail.fee_status ?? a.fee_status } : a)));
    } catch (e) {
      setFeedback({ tone: "error", text: e instanceof AdmissionsApiError ? e.message : "Could not load application." });
    } finally {
      setDrawerLoading(false);
    }
  }, []);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return apps.filter((a) => {
      if (statusFilter !== "all" && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.application_no.toLowerCase().includes(q) ||
        a.applicant_name.toLowerCase().includes(q) ||
        labelOf(directory.classLabels, a.target_class_id).toLowerCase().includes(q)
      );
    });
  }, [apps, search, statusFilter, directory.classLabels]);

  async function runAppAction(fn: () => Promise<void>, successText: string) {
    if (!selectedApp) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await fn();
      setFeedback({ tone: "success", text: successText });
      await openApplication(selectedApp.id);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Action failed." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveForm(e: React.FormEvent) {
    e.preventDefault();
    for (const f of draftFields) {
      const err = validateSnakeKey(f.key);
      if (err) {
        setFeedback({ tone: "error", text: `Field "${f.label || f.key}": ${err}` });
        return;
      }
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch("/api/v1/admissions-crm/form", {
        method: "PUT",
        body: JSON.stringify({ fields: draftFields }),
      });
      setFeedback({ tone: "success", text: "Draft application form version saved." });
      await loadForm();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not save form." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePublishForm() {
    if (!formVersion) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch(`/api/v1/admissions-crm/form/${formVersion.id}/publish`, { method: "POST" });
      setFeedback({ tone: "success", text: `Form version v${formVersion.version} published.` });
      await loadForm();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not publish form." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveRequirement(e: React.FormEvent) {
    e.preventDefault();
    const err = validateSnakeKey(reqKey);
    if (err) {
      setFeedback({ tone: "error", text: err });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch("/api/v1/admissions-crm/document-requirements", {
        method: "PUT",
        body: JSON.stringify({
          key: reqKey.trim(),
          label: reqLabel.trim(),
          mandatory: reqMandatory,
          class: reqClassId || undefined,
          active: true,
        }),
      });
      setFeedback({ tone: "success", text: `Document requirement "${reqLabel.trim()}" saved.` });
      setReqKey("");
      setReqLabel("");
    } catch (e2) {
      setFeedback({ tone: "error", text: e2 instanceof AdmissionsApiError ? e2.message : "Could not save requirement." });
    } finally {
      setSubmitting(false);
    }
  }

  const approvedByAction = useMemo(() => {
    const map: Record<string, string> = {};
    for (const a of selectedApp?.approvals ?? []) {
      if (a.status === "approved") map[a.action] = a.id;
    }
    return map;
  }, [selectedApp]);

  return (
    <div className="space-y-6">
      <SegmentedTabs
        ariaLabel="Applications and forms sections"
        value={tab}
        onChange={setTab}
        items={[
          { id: "apps", label: "Applications", icon: <FileText className="h-4 w-4" />, count: apps.length },
          { id: "form", label: "Application form", icon: <ClipboardCheck className="h-4 w-4" /> },
          { id: "requirements", label: "Document checklist", icon: <FileCheck2 className="h-4 w-4" />, count: directory.requirements.length },
        ]}
      />

      {feedback ? (
        <AdmAlert tone={feedback.tone} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </AdmAlert>
      ) : null}

      {tab === "apps" ? (
        <AdmCard
          title="Online applications"
          subtitle="Click Review to verify documents, issue secure parent links, decide maker-checker approvals, make offers, or approve enrolment"
          icon={<FileText className="h-4 w-4" />}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="App no, student, class…"
                  className={`${m2Input} w-52 pl-9 py-2`}
                />
              </div>
              <select
                aria-label="Filter applications by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className={`${m2Input} w-44 py-2`}
              >
                <option value="all">All statuses</option>
                {APP_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {humanize(st)}
                  </option>
                ))}
              </select>
            </div>
          }
        >
          {filteredApps.length === 0 ? (
            <AdmEmpty
              icon={<FileText className="h-5 w-5" />}
              title="No applications match"
              description="Start an application from any lead in Enquiries & Leads."
            />
          ) : (
            <AdmTable head={["Application No", "Applicant", "Class & Session", "Status", "Fee", "Created", ""]}>
              {filteredApps.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50/70">
                  <AdmTd className="font-mono text-xs font-semibold text-adm-navy">{a.application_no}</AdmTd>
                  <AdmTd className="font-medium text-slate-900">{a.applicant_name}</AdmTd>
                  <AdmTd>
                    <div className="text-slate-800">{labelOf(directory.classLabels, a.target_class_id)}</div>
                    <div className="text-xs text-slate-500">{labelOf(directory.sessionLabels, a.academic_session_id)}</div>
                  </AdmTd>
                  <AdmTd>
                    <StatusPill tone={appTone(a.status)}>{humanize(a.status)}</StatusPill>
                  </AdmTd>
                  <AdmTd>
                    <StatusPill tone={a.fee_status === "paid" || a.fee_status === "waived" ? "ok" : "neutral"}>
                      {a.fee_status ? humanize(a.fee_status) : "—"}
                    </StatusPill>
                  </AdmTd>
                  <AdmTd className="text-xs text-slate-500">{formatDateTime(a.created_at)}</AdmTd>
                  <AdmTd className="text-right">
                    <button type="button" onClick={() => void openApplication(a.id)} className={m2BtnGhost}>
                      Review
                    </button>
                  </AdmTd>
                </tr>
              ))}
            </AdmTable>
          )}
        </AdmCard>
      ) : null}

      {tab === "form" ? (
        <AdmCard
          title="Versioned online application form"
          subtitle={
            formVersion
              ? `Current version v${formVersion.version} (${formVersion.status}) · Government-ID field keys are refused by backend policy`
              : "Configure custom fields shown to parents on the online application form"
          }
          icon={<ClipboardCheck className="h-4 w-4" />}
          action={
            formVersion && formVersion.status === "draft" && canEnroll ? (
              <button type="button" disabled={submitting} onClick={() => void handlePublishForm()} className={m2BtnGold}>
                Publish v{formVersion.version}
              </button>
            ) : null
          }
        >
          {formLoading ? (
            <AdmSkeleton rows={3} />
          ) : (
            <form onSubmit={handleSaveForm} className="space-y-4">
              {draftFields.map((f, idx) => (
                <div key={idx} className="grid gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <AdmField label="Key (snake_case)">
                      <input
                        disabled={!canEnroll}
                        value={f.key}
                        onChange={(e) =>
                          setDraftFields((prev) => prev.map((row, i) => (i === idx ? { ...row, key: e.target.value } : row)))
                        }
                        className={`${m2Input} font-mono text-xs`}
                        required
                      />
                    </AdmField>
                  </div>
                  <div className="sm:col-span-4">
                    <AdmField label="Field label">
                      <input
                        disabled={!canEnroll}
                        value={f.label}
                        onChange={(e) =>
                          setDraftFields((prev) => prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row)))
                        }
                        className={m2Input}
                        required
                      />
                    </AdmField>
                  </div>
                  <div className="sm:col-span-3">
                    <AdmField label="Type">
                      <select
                        disabled={!canEnroll}
                        value={f.type}
                        onChange={(e) =>
                          setDraftFields((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, type: e.target.value as (typeof FORM_FIELD_TYPES)[number] } : row,
                            ),
                          )
                        }
                        className={m2Input}
                      >
                        {FORM_FIELD_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {humanize(t)}
                          </option>
                        ))}
                      </select>
                    </AdmField>
                  </div>
                  <div className="flex items-end justify-between gap-2 sm:col-span-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        disabled={!canEnroll}
                        checked={Boolean(f.required)}
                        onChange={(e) =>
                          setDraftFields((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, required: e.target.checked } : row)),
                          )
                        }
                      />
                      Req
                    </label>
                    {canEnroll && draftFields.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => setDraftFields((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                        aria-label="Remove field"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
              {canEnroll ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDraftFields((prev) => [...prev, { key: `field_${prev.length + 1}`, type: "text", label: "New field", required: false }])
                    }
                    className={m2BtnGhost}
                  >
                    <Plus className="h-4 w-4" />
                    Add field
                  </button>
                  <button type="submit" disabled={submitting} className={m2BtnPrimary}>
                    Save draft form
                  </button>
                </div>
              ) : null}
            </form>
          )}
        </AdmCard>
      ) : null}

      {tab === "requirements" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <AdmCard title="Active document requirements" icon={<FileCheck2 className="h-4 w-4" />}>
            {directory.requirements.length === 0 ? (
              <AdmEmpty title="No document requirements configured yet" />
            ) : (
              <AdmTable head={["Key", "Label", "Class", "Rule"]}>
                {directory.requirements.map((r) => (
                  <tr key={r.id}>
                    <AdmTd className="font-mono text-xs text-adm-navy">{r.doc_key}</AdmTd>
                    <AdmTd className="font-medium text-slate-900">{r.label}</AdmTd>
                    <AdmTd className="text-xs text-slate-600">
                      {r.class_id ? labelOf(directory.classLabels, r.class_id) : "All classes"}
                    </AdmTd>
                    <AdmTd>
                      <StatusPill tone={r.mandatory ? "gold" : "neutral"}>
                        {r.mandatory ? "Mandatory" : "Optional"}
                      </StatusPill>
                    </AdmTd>
                  </tr>
                ))}
              </AdmTable>
            )}
          </AdmCard>
          <AdmCard
            title="Add or update requirement"
            subtitle={canEnroll ? "Shortlisting is automatically blocked until mandatory documents are verified or waived" : "Requires Principal role"}
            icon={<Plus className="h-4 w-4" />}
          >
            <form onSubmit={handleSaveRequirement} className="space-y-3.5">
              <AdmField label="Requirement key (snake_case)">
                <input
                  disabled={!canEnroll}
                  value={reqKey}
                  onChange={(e) => setReqKey(e.target.value)}
                  placeholder="birth_certificate"
                  className={`${m2Input} font-mono text-xs`}
                  required
                />
              </AdmField>
              <AdmField label="Label">
                <input
                  disabled={!canEnroll}
                  value={reqLabel}
                  onChange={(e) => setReqLabel(e.target.value)}
                  placeholder="Birth Certificate"
                  className={m2Input}
                  required
                />
              </AdmField>
              <AdmField label="Target class (optional)">
                <select disabled={!canEnroll} value={reqClassId} onChange={(e) => setReqClassId(e.target.value)} className={m2Input}>
                  <option value="">All classes</option>
                  {directory.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </AdmField>
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  disabled={!canEnroll}
                  checked={reqMandatory}
                  onChange={(e) => setReqMandatory(e.target.checked)}
                />
                Mandatory before shortlisting
              </label>
              <div>
                <button type="submit" disabled={!canEnroll || submitting} className={m2BtnPrimary}>
                  Save requirement
                </button>
              </div>
            </form>
          </AdmCard>
        </div>
      ) : null}

      {/* Application Detail Drawer */}
      {selectedApp ? (
        <AdmDrawer
          title={`${selectedApp.application_no} · ${selectedApp.applicant_json?.full_name || "Draft Applicant"}`}
          subtitle={
            <span className="flex flex-wrap items-center gap-2 pt-1">
              <StatusPill tone={appTone(selectedApp.status)}>{humanize(selectedApp.status)}</StatusPill>
              <span>{labelOf(directory.classLabels, selectedApp.target_class_id)}</span>
              <span>· {labelOf(directory.sessionLabels, selectedApp.academic_session_id)}</span>
            </span>
          }
          onClose={() => setSelectedApp(null)}
        >
          {drawerLoading ? <AdmSkeleton rows={3} /> : null}

          {/* Workflow & Transitions */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Application workflow</div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedApp.status === "draft" ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    void runAppAction(
                      async () => {
                        await admFetch(`/api/v1/admissions-crm/applications/${selectedApp.id}/submit`, { method: "POST" });
                      },
                      "Application submitted and locked.",
                    )
                  }
                  className={m2BtnPrimary}
                >
                  <Send className="h-4 w-4" />
                  Submit application
                </button>
              ) : null}
              <select
                value={transitionTo}
                onChange={(e) => setTransitionTo(e.target.value as (typeof TRANSITION_TARGETS)[number])}
                className={`${m2Input} w-44 py-2 text-xs`}
              >
                {TRANSITION_TARGETS.map((t) => (
                  <option key={t} value={t}>
                    Move to {humanize(t)}
                  </option>
                ))}
              </select>
              <input
                value={transitionReason}
                onChange={(e) => setTransitionReason(e.target.value)}
                placeholder="Reason (optional)"
                className={`${m2Input} flex-1 py-2 text-xs`}
              />
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  void runAppAction(
                    async () => {
                      await admFetch(`/api/v1/admissions-crm/applications/${selectedApp.id}/transition`, {
                        method: "POST",
                        body: JSON.stringify({ to: transitionTo, reason: transitionReason.trim() || undefined }),
                      });
                      setTransitionReason("");
                    },
                    `Status moved to ${humanize(transitionTo)}.`,
                  )
                }
                className={m2BtnGhost}
              >
                Transition
              </button>
            </div>
          </div>

          {/* Secure Parent Link */}
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-900">
              <KeyRound className="h-4 w-4" />
              Parent self-service application link
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  setSubmitting(true);
                  try {
                    const res = await admFetch<{ token: string }>(
                      `/api/v1/admissions-crm/applications/${selectedApp.id}/applicant-link`,
                      { method: "POST", body: JSON.stringify({ ttl_hours: 72 }) },
                    );
                    setIssuedToken(res.token);
                    setFeedback({ tone: "success", text: "One-time parent token generated. Copy and share securely." });
                  } catch (err) {
                    setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not issue link." });
                  } finally {
                    setSubmitting(false);
                  }
                }}
                className={m2BtnGold}
              >
                Issue 72h token
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  void runAppAction(
                    async () => {
                      await admFetch(`/api/v1/admissions-crm/applications/${selectedApp.id}/applicant-link`, { method: "DELETE" });
                      setIssuedToken(null);
                    },
                    "Active parent links revoked.",
                  )
                }
                className={m2BtnDanger}
              >
                Revoke links
              </button>
            </div>
            {issuedToken ? (
              <div className="rounded-lg border border-amber-300/80 bg-white p-3 text-xs space-y-1.5">
                <div className="font-semibold text-adm-navy">Shown once — copy now:</div>
                <div className="flex items-center justify-between gap-2 font-mono text-[11px] break-all text-slate-700">
                  <span>{issuedToken}</span>
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard?.writeText(issuedToken)}
                    className={m2BtnGhost}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </button>
                </div>
                <div className="text-slate-500">
                  Parent portal URL: <code>/sites/{tenantSlug}/admissions</code> (paste token there; token is sent in header only).
                </div>
              </div>
            ) : null}
          </div>

          {/* Document Verification */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Document checklist ({docs.length})
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  void runAppAction(
                    async () => {
                      await admFetch(`/api/v1/admissions-crm/applications/${selectedApp.id}/documents/generate`, { method: "POST" });
                    },
                    "Document checklist generated from class requirements.",
                  )
                }
                className={m2BtnGhost}
              >
                Generate checklist
              </button>
            </div>
            <input
              value={docReason}
              onChange={(e) => setDocReason(e.target.value)}
              placeholder="Reject / waive reason (used for Reject or Waive buttons below)"
              className={`${m2Input} py-1.5 text-xs`}
            />
            {docs.length === 0 ? (
              <p className="text-xs text-slate-500">Click Generate checklist to populate required documents.</p>
            ) : (
              <ul className="space-y-2">
                {docs.map((d) => (
                  <li key={d.id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-adm-navy">
                        {d.label ?? d.doc_key ?? d.requirement_id.slice(0, 8)}
                        {d.mandatory ? <span className="ml-1 text-rose-600">*</span> : null}
                      </span>
                      <StatusPill tone={appTone(d.status)}>{humanize(d.status)}</StatusPill>
                    </div>
                    {d.status === "missing" || d.status === "rejected" ? (
                      <div className="flex gap-2">
                        <input
                          value={docAttachRef[d.requirement_id] ?? ""}
                          onChange={(e) =>
                            setDocAttachRef((prev) => ({ ...prev, [d.requirement_id]: e.target.value }))
                          }
                          placeholder="Module 25 document UUID…"
                          className={`${m2Input} py-1.5 font-mono text-[11px]`}
                        />
                        <button
                          type="button"
                          disabled={submitting || !(docAttachRef[d.requirement_id] ?? "").trim()}
                          onClick={() =>
                            void runAppAction(
                              async () => {
                                await admFetch(
                                  `/api/v1/admissions-crm/applications/${selectedApp.id}/documents/${d.requirement_id}/attach`,
                                  {
                                    method: "POST",
                                    body: JSON.stringify({ document_ref: (docAttachRef[d.requirement_id] ?? "").trim() }),
                                  },
                                );
                              },
                              "Document reference attached.",
                            )
                          }
                          className={m2BtnGhost}
                        >
                          Attach
                        </button>
                      </div>
                    ) : null}
                    <div className="flex flex-wrap gap-1.5">
                      {d.status === "uploaded" ? (
                        <>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                              void runAppAction(
                                async () => {
                                  await admFetch(
                                    `/api/v1/admissions-crm/applications/${selectedApp.id}/documents/${d.requirement_id}/verify`,
                                    { method: "POST", body: JSON.stringify({ accept: true }) },
                                  );
                                },
                                "Document verified.",
                              )
                            }
                            className={m2BtnPrimary}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Verify
                          </button>
                          <button
                            type="button"
                            disabled={submitting || !docReason.trim()}
                            onClick={() =>
                              void runAppAction(
                                async () => {
                                  await admFetch(
                                    `/api/v1/admissions-crm/applications/${selectedApp.id}/documents/${d.requirement_id}/verify`,
                                    { method: "POST", body: JSON.stringify({ accept: false, reason: docReason.trim() }) },
                                  );
                                },
                                "Document rejected.",
                              )
                            }
                            className={m2BtnDanger}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </>
                      ) : null}
                      {canEnroll && d.status !== "verified" && d.status !== "waived" ? (
                        <button
                          type="button"
                          disabled={submitting || !docReason.trim()}
                          onClick={() =>
                            void runAppAction(
                              async () => {
                                await admFetch(
                                  `/api/v1/admissions-crm/applications/${selectedApp.id}/documents/${d.requirement_id}/waive`,
                                  { method: "POST", body: JSON.stringify({ reason: docReason.trim() }) },
                                );
                              },
                              "Document waived by Principal.",
                            )
                          }
                          className={m2BtnGhost}
                        >
                          Waive (Principal)
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Maker-Checker Approvals */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <ShieldCheck className="h-4 w-4" />
              Maker-checker approvals ({selectedApp.approvals.length})
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <select
                value={approvalAction}
                onChange={(e) => setApprovalAction(e.target.value as (typeof APPROVAL_ACTIONS)[number])}
                className={`${m2Input} py-2 text-xs`}
              >
                {APPROVAL_ACTIONS.map((a) => (
                  <option key={a} value={a}>
                    {humanize(a)}
                  </option>
                ))}
              </select>
              <input
                value={approvalReason}
                onChange={(e) => setApprovalReason(e.target.value)}
                placeholder="Justification…"
                className={`${m2Input} py-2 text-xs`}
              />
              <button
                type="button"
                disabled={submitting || !approvalReason.trim()}
                onClick={() =>
                  void runAppAction(
                    async () => {
                      await admFetch(`/api/v1/admissions-crm/applications/${selectedApp.id}/approvals`, {
                        method: "POST",
                        body: JSON.stringify({ action: approvalAction, reason: approvalReason.trim() }),
                      });
                      setApprovalReason("");
                    },
                    "Approval request submitted.",
                  )
                }
                className={m2BtnGhost}
              >
                Request
              </button>
            </div>
            {selectedApp.approvals.map((ap) => (
              <div key={ap.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                <div>
                  <span className="font-semibold capitalize text-adm-navy">{humanize(ap.action)}</span>
                  <span className="ml-2 text-slate-500">{ap.reason}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusPill tone={ap.status === "approved" ? "ok" : ap.status === "pending" ? "warn" : "bad"}>
                    {ap.status}
                  </StatusPill>
                  {canEnroll && ap.status === "pending" ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void runAppAction(
                            async () => {
                              await admFetch(`/api/v1/admissions-crm/approvals/${ap.id}/decide`, {
                                method: "POST",
                                body: JSON.stringify({ approve: true }),
                              });
                            },
                            "Approval granted.",
                          )
                        }
                        className={m2BtnGold}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void runAppAction(
                            async () => {
                              await admFetch(`/api/v1/admissions-crm/approvals/${ap.id}/decide`, {
                                method: "POST",
                                body: JSON.stringify({ approve: false }),
                              });
                            },
                            "Approval rejected.",
                          )
                        }
                        className={m2BtnDanger}
                      >
                        Reject
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          {/* Fee, Offer & Enrolment Handoff */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Fee, seat offer & enrolment confirmation
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  void runAppAction(
                    async () => {
                      await admFetch(`/api/v1/admissions-crm/applications/${selectedApp.id}/fee-charge`, {
                        method: "POST",
                        idempotencyKey: makeIdempotencyKey("fee"),
                      });
                    },
                    "Application fee charge processed.",
                  )
                }
                className={m2BtnGhost}
              >
                Create fee charge
              </button>
              {canEnroll && approvedByAction.waive_application_fee ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    void runAppAction(
                      async () => {
                        await admFetch(`/api/v1/admissions-crm/applications/${selectedApp.id}/fee-waiver`, {
                          method: "POST",
                          body: JSON.stringify({ approval: approvedByAction.waive_application_fee }),
                        });
                      },
                      "Application fee waived.",
                    )
                  }
                  className={m2BtnGhost}
                >
                  Apply fee waiver
                </button>
              ) : null}
              <input
                value={offerCategory}
                onChange={(e) => setOfferCategory(e.target.value)}
                placeholder="general"
                className={`${m2Input} w-28 py-2 text-xs`}
                aria-label="Seat category"
              />
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  void runAppAction(
                    async () => {
                      await admFetch(`/api/v1/admissions-crm/applications/${selectedApp.id}/offers`, {
                        method: "POST",
                        body: JSON.stringify({
                          category: offerCategory.trim() || "general",
                          override_approval: approvedByAction.override_capacity || undefined,
                        }),
                      });
                    },
                    "Seat offer issued.",
                  )
                }
                className={m2BtnGold}
              >
                Issue seat offer
              </button>
              {selectedApp.status === "offered" ? (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() =>
                      void runAppAction(
                        async () => {
                          await admFetch(`/api/v1/admissions-crm/applications/${selectedApp.id}/offer-response`, {
                            method: "POST",
                            body: JSON.stringify({ accept: true }),
                          });
                        },
                        "Offer marked accepted.",
                      )
                    }
                    className={m2BtnPrimary}
                  >
                    Accept offer
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() =>
                      void runAppAction(
                        async () => {
                          await admFetch(`/api/v1/admissions-crm/applications/${selectedApp.id}/offer-response`, {
                            method: "POST",
                            body: JSON.stringify({ accept: false }),
                          });
                        },
                        "Offer declined.",
                      )
                    }
                    className={m2BtnDanger}
                  >
                    Decline offer
                  </button>
                </>
              ) : null}
              {canEnroll && approvedByAction.approve_admission ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    void runAppAction(
                      async () => {
                        await admFetch(`/api/v1/admissions-crm/applications/${selectedApp.id}/enrolment-approval`, {
                          method: "POST",
                          body: JSON.stringify({ approval: approvedByAction.approve_admission }),
                        });
                      },
                      "Enrolment approved and queued for Module 3 student handoff.",
                    )
                  }
                  className={m2BtnPrimary}
                >
                  Approve enrolment handoff
                </button>
              ) : null}
            </div>
          </div>
        </AdmDrawer>
      ) : null}
    </div>
  );
}
