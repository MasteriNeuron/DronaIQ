"use client";

import { CampusSelect } from "@/components/admin/CampusSelect";
import { useEffect, useMemo, useState } from "react";
import {
  computeVacancyFillRate,
  formatInrFromPaise,
  parseRupeesToPaise,
  recApi,
  type ApplicationFormRecord,
  type EmploymentType,
  type JobDescriptionRecord,
  type PostingRecord,
  type RequisitionRecord,
  type StaffCategory,
  type WorkforcePlanRecord,
} from "../_lib/api";
import type { RecruitmentDirectory } from "../_lib/directory";
import { EmptyState, InlineBanner, KpiTile, ModalDialog, RecCard, StatusBadge } from "../_components/RecUI";

type TabId = "requisitions" | "postings" | "templates" | "plans";

function statusTone(status: string): "emerald" | "amber" | "rose" | "sky" | "slate" {
  if (status === "approved" || status === "published" || status === "open") return "emerald";
  if (status === "pending_approval" || status === "draft") return "amber";
  if (status === "rejected" || status === "cancelled") return "rose";
  if (status === "closed" || status === "filled") return "sky";
  return "slate";
}

export function VacanciesConsole({ directory }: { directory: RecruitmentDirectory }) {
  const [tab, setTab] = useState<TabId>("requisitions");
  const [plans, setPlans] = useState<WorkforcePlanRecord[]>([]);
  const [requisitions, setRequisitions] = useState<RequisitionRecord[]>([]);
  const [jds, setJds] = useState<JobDescriptionRecord[]>([]);
  const [forms, setForms] = useState<ApplicationFormRecord[]>([]);
  const [postings, setPostings] = useState<PostingRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Decision / Close notes
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});

  // Create Plan Modal
  const [showPlan, setShowPlan] = useState(false);
  const [planYear, setPlanYear] = useState(directory.defaultAcademicYear);
  const [planDept, setPlanDept] = useState("");
  const [planDesig, setPlanDesig] = useState("");
  const [planTarget, setPlanTarget] = useState("5");
  const [planCurrent, setPlanCurrent] = useState("3");
  const [planBudgetRs, setPlanBudgetRs] = useState("2400000");

  // Create Requisition Modal
  const [showReq, setShowReq] = useState(false);
  const [reqPlanId, setReqPlanId] = useState("");
  const [reqDept, setReqDept] = useState("");
  const [reqDesig, setReqDesig] = useState("");
  const [reqCat, setReqCat] = useState<StaffCategory>("teaching");
  const [reqEmpType, setReqEmpType] = useState<EmploymentType>("full_time");
  const [reqCampusRef, setReqCampusRef] = useState("");
  const [reqHeadcount, setReqHeadcount] = useState("1");
  const [reqSalMinRs, setReqSalMinRs] = useState("450000");
  const [reqSalMaxRs, setReqSalMaxRs] = useState("700000");
  const [reqJoinDate, setReqJoinDate] = useState(directory.todayYmd);
  const [reqJustif, setReqJustif] = useState("");

  // Create JD Modal
  const [showJd, setShowJd] = useState(false);
  const [jdCode, setJdCode] = useState("JD-PHY-01");
  const [jdTitle, setJdTitle] = useState("");
  const [jdSummary, setJdSummary] = useState("");
  const [jdRespText, setJdRespText] = useState("Deliver CBSE Class XI–XII Physics curriculum\nConduct weekly lab practicals");
  const [jdQualText, setJdQualText] = useState("M.Sc. Physics with B.Ed.\nMinimum 3 years senior secondary teaching experience");

  // Create Form Modal
  const [showForm, setShowForm] = useState(false);
  const [formCode, setFormCode] = useState("FORM-TEACH-01");
  const [formFieldsJson, setFormFieldsJson] = useState(
    "subject_specialization|Subject Specialization|text|true\nyears_cbse|Years of CBSE Experience|number|true\nbed_qualified|B.Ed. Qualified|boolean|true",
  );

  // Create Posting Modal
  const [showPosting, setShowPosting] = useState(false);
  const [postReqId, setPostReqId] = useState("");
  const [postJdId, setPostJdId] = useState("");
  const [postFormId, setPostFormId] = useState("");
  const [postChannel, setPostChannel] = useState<"internal" | "public">("internal");
  const [postSlug, setPostSlug] = useState("");
  const [postVacancies, setPostVacancies] = useState("1");
  const [postOpensAt, setPostOpensAt] = useState(`${directory.todayYmd}T09:00:00+05:30`);
  const [postClosesAt, setPostClosesAt] = useState("2027-01-31T18:00:00+05:30");

  useEffect(() => {
    let active = true;
    Promise.all([
      recApi.list<WorkforcePlanRecord>("plans").catch(() => ({ items: [] })),
      recApi.list<RequisitionRecord>("requisitions").catch(() => ({ items: [] })),
      recApi.list<JobDescriptionRecord>("job_descriptions").catch(() => ({ items: [] })),
      recApi.list<ApplicationFormRecord>("application_forms").catch(() => ({ items: [] })),
      recApi.list<PostingRecord>("postings").catch(() => ({ items: [] })),
    ])
      .then(([pRes, rRes, jRes, fRes, poRes]) => {
        if (!active) return;
        setPlans(pRes.items ?? []);
        setRequisitions(rRes.items ?? []);
        setJds(jRes.items ?? []);
        setForms(fRes.items ?? []);
        setPostings(poRes.items ?? []);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load vacancies & plans");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const reqMap = useMemo(() => {
    const map = new Map<string, RequisitionRecord>();
    for (const r of requisitions) map.set(r.id, r);
    return map;
  }, [requisitions]);

  const jdMap = useMemo(() => {
    const map = new Map<string, JobDescriptionRecord>();
    for (const j of jds) map.set(j.id, j);
    return map;
  }, [jds]);

  const approvedReqs = useMemo(() => requisitions.filter((r) => r.status === "approved"), [requisitions]);
  const approvedJds = useMemo(() => jds.filter((j) => j.status === "approved"), [jds]);
  const approvedForms = useMemo(() => forms.filter((f) => f.status === "approved"), [forms]);

  const kpis = useMemo(() => {
    const totalHc = requisitions.reduce((s, r) => s + r.headcount, 0);
    const totalFilled = requisitions.reduce((s, r) => s + (r.filled_count ?? 0), 0);
    const livePostings = postings.filter((p) => p.status === "published").length;
    const pendingReqs = requisitions.filter((r) => r.status === "pending_approval").length;
    return {
      totalReqs: requisitions.length,
      pendingReqs,
      livePostings,
      fillRate: computeVacancyFillRate(totalFilled, totalHc),
    };
  }, [requisitions, postings]);

  async function handleSavePlan(e: React.FormEvent) {
    e.preventDefault();
    const budget = planBudgetRs.trim() ? parseRupeesToPaise(planBudgetRs) : null;
    setSubmitting(true);
    setError(null);
    try {
      await recApi.savePlan({
        academic_year: planYear.trim(),
        department: planDept.trim(),
        designation: planDesig.trim(),
        planned_headcount: Number(planTarget) || 1,
        current_headcount: Number(planCurrent) || 0,
        budget_paise: budget,
      });
      setShowPlan(false);
      setPlanDept("");
      setPlanDesig("");
      setSuccess("Workforce plan saved.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save workforce plan");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApprovePlan(id: string) {
    setSubmitting(true);
    setError(null);
    try {
      await recApi.approvePlan(id);
      setSuccess("Workforce plan approved.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to approve plan");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateReq(e: React.FormEvent) {
    e.preventDefault();
    if (reqJustif.trim().length < 10) {
      setError("Justification must be at least 10 characters.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await recApi.createRequisition({
        plan_id: reqPlanId || null,
        department: reqDept.trim(),
        designation: reqDesig.trim(),
        staff_category: reqCat,
        employment_type: reqEmpType,
        campus_ref: reqCampusRef.trim() || null,
        headcount: Number(reqHeadcount) || 1,
        salary_min_paise: reqSalMinRs.trim() ? parseRupeesToPaise(reqSalMinRs) : null,
        salary_max_paise: reqSalMaxRs.trim() ? parseRupeesToPaise(reqSalMaxRs) : null,
        justification: reqJustif.trim(),
        target_join_date: reqJoinDate || null,
      });
      setShowReq(false);
      setReqDept("");
      setReqDesig("");
      setReqJustif("");
      setSuccess("Vacancy requisition created in draft state.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create requisition");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReqAction(id: string, action: "submit" | "approve" | "reject" | "close") {
    setSubmitting(true);
    setError(null);
    try {
      const note = decisionNotes[id]?.trim() || "Reviewed and confirmed via recruitment console";
      if (action === "submit") {
        await recApi.submitRequisition(id);
        setSuccess("Requisition submitted for Principal approval.");
      } else if (action === "approve" || action === "reject") {
        await recApi.decideRequisition(id, { decision: action, note });
        setSuccess(`Requisition ${action}d.`);
      } else {
        await recApi.closeRequisition(id, { kind: "close", reason: note });
        setSuccess("Requisition closed.");
      }
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : `Failed to ${action} requisition`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveJd(e: React.FormEvent) {
    e.preventDefault();
    const responsibilities = jdRespText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const qualifications = jdQualText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    setSubmitting(true);
    setError(null);
    try {
      await recApi.saveJobDescription({
        code: jdCode.trim().toUpperCase(),
        title: jdTitle.trim(),
        summary: jdSummary.trim(),
        responsibilities,
        qualifications,
      });
      setShowJd(false);
      setJdTitle("");
      setJdSummary("");
      setSuccess("Job description saved (awaiting second-person approval).");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save job description");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveForm(e: React.FormEvent) {
    e.preventDefault();
    const fields = formFieldsJson
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [key, label, type, req] = line.split("|");
        return {
          key: (key ?? "field").trim(),
          label: (label ?? key ?? "Field").trim(),
          type: ((type ?? "text").trim() as "text" | "number" | "choice" | "boolean" | "document"),
          required: (req ?? "false").trim() === "true",
        };
      });
    setSubmitting(true);
    setError(null);
    try {
      await recApi.saveForm({ code: formCode.trim().toUpperCase(), fields });
      setShowForm(false);
      setSuccess("Application form saved (awaiting second-person approval).");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save application form");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApproveTemplate(kind: "jd" | "form", id: string) {
    setSubmitting(true);
    setError(null);
    try {
      if (kind === "jd") {
        await recApi.approveJobDescription(id);
        setSuccess("Job description approved and frozen.");
      } else {
        await recApi.approveForm(id);
        setSuccess("Application form approved and frozen.");
      }
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to approve template");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreatePosting(e: React.FormEvent) {
    e.preventDefault();
    if (!postReqId || !postJdId || !postFormId) {
      setError("Select an approved requisition, job description, and application form.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await recApi.createPosting({
        requisition_id: postReqId,
        jd_id: postJdId,
        form_id: postFormId,
        channel: postChannel,
        public_slug: postChannel === "public" && postSlug.trim() ? postSlug.trim().toLowerCase() : null,
        vacancies: Number(postVacancies) || 1,
        opens_at: postOpensAt,
        closes_at: postClosesAt,
      });
      setShowPosting(false);
      setSuccess("Job posting created in draft state.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create posting");
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePostingAction(id: string, action: "publish" | "close") {
    setSubmitting(true);
    setError(null);
    try {
      if (action === "publish") {
        await recApi.publishPosting(id);
        setSuccess("Job posting published.");
      } else {
        await recApi.closePosting(id);
        setSuccess("Job posting closed.");
      }
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : `Failed to ${action} posting`);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {success ? <InlineBanner tone="success" message={success} onDismiss={() => setSuccess(null)} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile label="Requisitions" value={kpis.totalReqs} hint="All departments" tone="navy" />
        <KpiTile label="Pending Approval" value={kpis.pendingReqs} hint="Maker-checker queue" tone="amber" />
        <KpiTile label="Published Postings" value={kpis.livePostings} hint="Accepting applicants" tone="emerald" />
        <KpiTile label="Vacancy Fill Rate" value={`${kpis.fillRate}%`} hint="Filled vs requested" tone="gold" />
      </div>

      <RecCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["requisitions", `Requisitions (${requisitions.length})`],
                ["postings", `Job Postings (${postings.length})`],
                ["templates", `JDs & Forms (${jds.length + forms.length})`],
                ["plans", `Workforce Plans (${plans.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={tab === id ? "rec-btn-primary" : "rec-btn-ghost"}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {tab === "requisitions" && directory.canManage ? (
              <button type="button" onClick={() => setShowReq(true)} className="rec-btn-gold">
                + New Requisition
              </button>
            ) : null}
            {tab === "postings" && directory.canManage ? (
              <button type="button" onClick={() => setShowPosting(true)} className="rec-btn-gold">
                + New Job Posting
              </button>
            ) : null}
            {tab === "templates" && directory.canManage ? (
              <>
                <button type="button" onClick={() => setShowForm(true)} className="rec-btn-ghost">
                  + Application Form
                </button>
                <button type="button" onClick={() => setShowJd(true)} className="rec-btn-gold">
                  + Job Description
                </button>
              </>
            ) : null}
            {tab === "plans" && directory.canManage ? (
              <button type="button" onClick={() => setShowPlan(true)} className="rec-btn-gold">
                + Workforce Plan
              </button>
            ) : null}
          </div>
        </div>
      </RecCard>

      {tab === "requisitions" ? (
        <RecCard className="p-5">
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">Loading requisitions...</p>
          ) : requisitions.length === 0 ? (
            <EmptyState
              title="No vacancy requisitions"
              description="Create a vacancy requisition to define headcount, salary band, and campus assignment."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="rec-table">
                <thead>
                  <tr>
                    <th>Position &amp; Department</th>
                    <th>Type / Category</th>
                    <th>Headcount</th>
                    <th>Salary Band</th>
                    <th>Status</th>
                    <th className="text-right">Workflow</th>
                  </tr>
                </thead>
                <tbody>
                  {requisitions.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <div className="font-bold text-[#0f1e3c]">{r.designation}</div>
                        <div className="text-xs text-slate-500">
                          {r.department} {r.code ? `· ${r.code}` : ""}
                        </div>
                      </td>
                      <td className="text-xs capitalize">
                        {r.staff_category.replace("_", " ")} · {r.employment_type.replace("_", " ")}
                      </td>
                      <td className="font-semibold">
                        {r.filled_count ?? 0} / {r.headcount}
                      </td>
                      <td className="text-xs">
                        {r.salary_min_paise || r.salary_max_paise
                          ? `${formatInrFromPaise(r.salary_min_paise)} – ${formatInrFromPaise(r.salary_max_paise)}`
                          : "—"}
                      </td>
                      <td>
                        <StatusBadge tone={statusTone(r.status)}>
                          {r.status.replace("_", " ")}
                        </StatusBadge>
                      </td>
                      <td className="text-right">
                        <div className="flex flex-col items-end gap-1.5">
                          {(r.status === "pending_approval" || r.status === "approved") ? (
                            <input
                              className="rec-input max-w-[180px] py-1 text-xs"
                              placeholder="Approval / close note (min 5 chars)"
                              value={decisionNotes[r.id] ?? ""}
                              onChange={(e) =>
                                setDecisionNotes((prev) => ({ ...prev, [r.id]: e.target.value }))
                              }
                            />
                          ) : null}
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {r.status === "draft" && directory.canManage ? (
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleReqAction(r.id, "submit")}
                                className="rec-btn-primary px-2.5 py-1 text-xs"
                              >
                                Submit
                              </button>
                            ) : null}
                            {r.status === "pending_approval" && directory.canApprove ? (
                              <>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleReqAction(r.id, "approve")}
                                  className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleReqAction(r.id, "reject")}
                                  className="rounded-md bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-800"
                                >
                                  Reject
                                </button>
                              </>
                            ) : null}
                            {r.status === "approved" && directory.canManage ? (
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleReqAction(r.id, "close")}
                                className="rec-btn-ghost px-2.5 py-1 text-xs"
                              >
                                Close
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </RecCard>
      ) : null}

      {tab === "postings" ? (
        <RecCard className="p-5">
          {postings.length === 0 ? (
            <EmptyState
              title="No job postings yet"
              description="Link an approved requisition, job description, and application form to publish a vacancy."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="rec-table">
                <thead>
                  <tr>
                    <th>Position / JD</th>
                    <th>Channel</th>
                    <th>Vacancies</th>
                    <th>Window</th>
                    <th>Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {postings.map((p) => {
                    const req = reqMap.get(p.requisition_id);
                    const jd = jdMap.get(p.jd_id);
                    return (
                      <tr key={p.id}>
                        <td>
                          <div className="font-bold text-[#0f1e3c]">
                            {jd?.title ?? req?.designation ?? p.id.slice(0, 8)}
                          </div>
                          <div className="text-xs text-slate-500">
                            {req?.department ?? ""} {p.public_slug ? `· /${p.public_slug}` : ""}
                          </div>
                        </td>
                        <td>
                          <StatusBadge tone={p.channel === "public" ? "gold" : "navy"}>
                            {p.channel}
                          </StatusBadge>
                        </td>
                        <td className="font-semibold">{p.vacancies}</td>
                        <td className="text-xs text-slate-600">
                          {p.opens_at.slice(0, 10)} → {p.closes_at.slice(0, 10)}
                        </td>
                        <td>
                          <StatusBadge tone={statusTone(p.status)}>{p.status}</StatusBadge>
                        </td>
                        <td className="text-right">
                          <div className="inline-flex gap-1.5">
                            {p.status === "draft" && directory.canManage ? (
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handlePostingAction(p.id, "publish")}
                                className="rec-btn-primary px-2.5 py-1 text-xs"
                              >
                                Publish
                              </button>
                            ) : null}
                            {p.status === "published" && directory.canManage ? (
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handlePostingAction(p.id, "close")}
                                className="rec-btn-ghost px-2.5 py-1 text-xs"
                              >
                                Close
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </RecCard>
      ) : null}

      {tab === "templates" ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <RecCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Job Descriptions</h2>
            {jds.length === 0 ? (
              <EmptyState title="No job descriptions" description="Create and approve JDs before posting vacancies." />
            ) : (
              <div className="space-y-2.5">
                {jds.map((jd) => (
                  <div
                    key={jd.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-white p-3 text-sm"
                  >
                    <div>
                      <p className="font-bold text-[#0f1e3c]">
                        {jd.title} <span className="font-mono text-xs text-slate-500">({jd.code})</span>
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">{jd.summary}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <StatusBadge tone={statusTone(jd.status)}>{jd.status}</StatusBadge>
                      {jd.status === "draft" && directory.canApprove ? (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleApproveTemplate("jd", jd.id)}
                          className="rec-btn-primary px-2.5 py-1 text-xs"
                        >
                          Approve
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </RecCard>

          <RecCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Application Forms</h2>
            {forms.length === 0 ? (
              <EmptyState title="No application forms" description="Define structured candidate intake fields." />
            ) : (
              <div className="space-y-2.5">
                {forms.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-white p-3 text-sm"
                  >
                    <div>
                      <p className="font-mono text-xs font-bold text-[#0f1e3c]">{f.code}</p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {Array.isArray(f.fields) ? f.fields.length : 0} fields configured
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <StatusBadge tone={statusTone(f.status)}>{f.status}</StatusBadge>
                      {f.status === "draft" && directory.canApprove ? (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleApproveTemplate("form", f.id)}
                          className="rec-btn-primary px-2.5 py-1 text-xs"
                        >
                          Approve
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </RecCard>
        </div>
      ) : null}

      {tab === "plans" ? (
        <RecCard className="p-5">
          {plans.length === 0 ? (
            <EmptyState
              title="No workforce plans"
              description="Define annual headcount and budget targets per department and designation."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="rec-table">
                <thead>
                  <tr>
                    <th>Year</th>
                    <th>Department / Designation</th>
                    <th>Headcount (Current / Planned)</th>
                    <th>Budget</th>
                    <th>Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {plans.map((p) => (
                    <tr key={p.id}>
                      <td className="font-mono text-xs font-bold text-[#0f1e3c]">{p.academic_year}</td>
                      <td>
                        <div className="font-semibold text-slate-900">{p.designation}</div>
                        <div className="text-xs text-slate-500">{p.department}</div>
                      </td>
                      <td>
                        {p.current_headcount} / <strong>{p.planned_headcount}</strong>
                      </td>
                      <td>{p.budget_paise ? formatInrFromPaise(p.budget_paise) : "—"}</td>
                      <td>
                        <StatusBadge tone={statusTone(p.status)}>{p.status}</StatusBadge>
                      </td>
                      <td className="text-right">
                        {p.status === "draft" && directory.canApprove ? (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleApprovePlan(p.id)}
                            className="rec-btn-primary px-2.5 py-1 text-xs"
                          >
                            Approve Plan
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </RecCard>
      ) : null}

      {/* Workforce Plan Modal */}
      <ModalDialog open={showPlan} title="Save Workforce Plan" onClose={() => setShowPlan(false)}>
        <form onSubmit={handleSavePlan} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Academic Year *</label>
              <input className="rec-input" value={planYear} onChange={(e) => setPlanYear(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Department *</label>
              <input className="rec-input" value={planDept} onChange={(e) => setPlanDept(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Designation *</label>
              <input className="rec-input" value={planDesig} onChange={(e) => setPlanDesig(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Annual Budget (INR)</label>
              <input className="rec-input" value={planBudgetRs} onChange={(e) => setPlanBudgetRs(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Planned Headcount</label>
              <input type="number" className="rec-input" value={planTarget} onChange={(e) => setPlanTarget(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Current Headcount</label>
              <input type="number" className="rec-input" value={planCurrent} onChange={(e) => setPlanCurrent(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowPlan(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Save Plan</button>
          </div>
        </form>
      </ModalDialog>

      {/* Requisition Modal */}
      <ModalDialog open={showReq} title="Create Vacancy Requisition" onClose={() => setShowReq(false)}>
        <form onSubmit={handleCreateReq} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Workforce Plan (optional)</label>
              <select className="rec-select" value={reqPlanId} onChange={(e) => setReqPlanId(e.target.value)}>
                <option value="">Standalone requisition</option>
                {plans.filter((p) => p.status === "approved").map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.academic_year} · {p.department} — {p.designation}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Department *</label>
              <input className="rec-input" value={reqDept} onChange={(e) => setReqDept(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Designation *</label>
              <input className="rec-input" value={reqDesig} onChange={(e) => setReqDesig(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Category</label>
              <select className="rec-select" value={reqCat} onChange={(e) => setReqCat(e.target.value as StaffCategory)}>
                <option value="teaching">Teaching</option>
                <option value="non_teaching">Non-Teaching</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Employment Type</label>
              <select className="rec-select" value={reqEmpType} onChange={(e) => setReqEmpType(e.target.value as EmploymentType)}>
                <option value="full_time">Full Time</option>
                <option value="part_time">Part Time</option>
                <option value="contract">Contract</option>
                <option value="visiting">Visiting</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Headcount *</label>
              <input type="number" min={1} className="rec-input" value={reqHeadcount} onChange={(e) => setReqHeadcount(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Target Join Date</label>
              <input type="date" className="rec-input" value={reqJoinDate} onChange={(e) => setReqJoinDate(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Min Annual CTC (INR)</label>
              <input className="rec-input" value={reqSalMinRs} onChange={(e) => setReqSalMinRs(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Max Annual CTC (INR)</label>
              <input className="rec-input" value={reqSalMaxRs} onChange={(e) => setReqSalMaxRs(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Campus (optional)</label>
              <CampusSelect className="rec-input" emptyLabel="School-wide" value={reqCampusRef} onChange={setReqCampusRef} />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Business Justification (min 10 chars) *</label>
              <textarea className="rec-textarea" rows={3} value={reqJustif} onChange={(e) => setReqJustif(e.target.value)} required />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowReq(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Create Requisition</button>
          </div>
        </form>
      </ModalDialog>

      {/* JD Modal */}
      <ModalDialog open={showJd} title="Create Job Description" onClose={() => setShowJd(false)}>
        <form onSubmit={handleSaveJd} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">JD Code *</label>
              <input className="rec-input" value={jdCode} onChange={(e) => setJdCode(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Role Title *</label>
              <input className="rec-input" value={jdTitle} onChange={(e) => setJdTitle(e.target.value)} required />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Summary (min 10 chars) *</label>
              <textarea className="rec-textarea" rows={2} value={jdSummary} onChange={(e) => setJdSummary(e.target.value)} required />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Responsibilities (one per line)</label>
              <textarea className="rec-textarea" rows={3} value={jdRespText} onChange={(e) => setJdRespText(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Eligibility &amp; Qualifications (one per line)</label>
              <textarea className="rec-textarea" rows={3} value={jdQualText} onChange={(e) => setJdQualText(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowJd(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Save JD</button>
          </div>
        </form>
      </ModalDialog>

      {/* Form Modal */}
      <ModalDialog open={showForm} title="Create Application Form" onClose={() => setShowForm(false)}>
        <form onSubmit={handleSaveForm} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Form Code *</label>
            <input className="rec-input" value={formCode} onChange={(e) => setFormCode(e.target.value)} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Fields (key|Label|type|required per line)
            </label>
            <textarea className="rec-textarea font-mono text-xs" rows={5} value={formFieldsJson} onChange={(e) => setFormFieldsJson(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowForm(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Save Form</button>
          </div>
        </form>
      </ModalDialog>

      {/* Posting Modal */}
      <ModalDialog open={showPosting} title="Create Job Posting" onClose={() => setShowPosting(false)}>
        <form onSubmit={handleCreatePosting} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Approved Requisition *</label>
              <select className="rec-select" value={postReqId} onChange={(e) => setPostReqId(e.target.value)} required>
                <option value="">Select approved requisition...</option>
                {approvedReqs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.designation} · {r.department} ({r.headcount - (r.filled_count ?? 0)} open)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Approved JD *</label>
              <select className="rec-select" value={postJdId} onChange={(e) => setPostJdId(e.target.value)} required>
                <option value="">Select approved JD...</option>
                {approvedJds.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.code} — {j.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Approved Form *</label>
              <select className="rec-select" value={postFormId} onChange={(e) => setPostFormId(e.target.value)} required>
                <option value="">Select approved form...</option>
                {approvedForms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.code}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Channel</label>
              <select className="rec-select" value={postChannel} onChange={(e) => setPostChannel(e.target.value as "internal" | "public")}>
                <option value="internal">Internal</option>
                <option value="public">Public (Slug)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Vacancies *</label>
              <input type="number" min={1} className="rec-input" value={postVacancies} onChange={(e) => setPostVacancies(e.target.value)} required />
            </div>
            {postChannel === "public" ? (
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">Public Slug (6-60 chars)</label>
                <input className="rec-input" placeholder="pgt-physics-2026" value={postSlug} onChange={(e) => setPostSlug(e.target.value)} />
              </div>
            ) : null}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Opens At (ISO)</label>
              <input className="rec-input" value={postOpensAt} onChange={(e) => setPostOpensAt(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Closes At (ISO)</label>
              <input className="rec-input" value={postClosesAt} onChange={(e) => setPostClosesAt(e.target.value)} required />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowPosting(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Create Posting</button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
