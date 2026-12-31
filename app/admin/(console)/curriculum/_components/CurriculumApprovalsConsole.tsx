"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  RotateCcw,
} from "lucide-react";
import {
  buildM6Csv,
  detectDelayedPlans,
  downloadM6Csv,
  formatDisplayDate,
  m6Fetch,
  toIsoDate,
  validateLessonPlanDecision,
  type LessonPlanRow,
} from "../_lib/api";
import { CurriculumSubNav } from "./CurriculumSubNav";
import {
  CurAlert,
  CurCard,
  CurEmpty,
  CurField,
  CurHero,
  CurModal,
  CurPill,
  CurSkeleton,
  CurTable,
  CurTd,
  m6BtnDanger,
  m6BtnGhost,
  m6BtnPrimary,
  m6Input,
} from "./CurriculumUI";

type ReviewTab = "submitted" | "approved" | "returned";

export function CurriculumApprovalsConsole({ role }: { role: string }) {
  const canReview = role === "principal" || role === "admin_staff" || role === "trustee";
  const [statusTab, setStatusTab] = useState<ReviewTab>("submitted");
  const [plans, setPlans] = useState<LessonPlanRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<{ tone: "ok" | "bad" | "info"; text: string } | null>(null);

  const [inspectPlan, setInspectPlan] = useState<LessonPlanRow | null>(null);
  const [decisionNote, setDecisionNote] = useState("");

  const todayIso = useMemo(() => toIsoDate(new Date()), []);

  const loadQueue = useCallback(async (st: ReviewTab) => {
    setLoading(true);
    const res = await m6Fetch<{ items: LessonPlanRow[] }>(
      `/api/v1/teacher/lesson-plans/review?status=${encodeURIComponent(st)}`,
    );
    if (!res.ok) {
      setPlans([]);
      setAlert({ tone: "info", text: res.error });
    } else {
      setPlans(res.data.items ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads campus-scoped lesson plan review queue on status tab change
    void loadQueue(statusTab);
  }, [statusTab, loadQueue]);

  const delayed = useMemo(() => detectDelayedPlans(plans, todayIso), [plans, todayIso]);

  async function submitDecision(decision: "approved" | "returned") {
    if (!inspectPlan) return;
    const err = validateLessonPlanDecision(decision, decisionNote);
    if (err) {
      setAlert({ tone: "bad", text: err });
      return;
    }
    setBusy(true);
    const res = await m6Fetch(`/api/v1/teacher/lesson-plans/${inspectPlan.id}/decide`, {
      method: "POST",
      body: JSON.stringify({
        decision,
        ...(decisionNote.trim() ? { note: decisionNote.trim() } : {}),
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setInspectPlan(null);
    setDecisionNote("");
    setAlert({
      tone: "ok",
      text:
        decision === "approved"
          ? "Lesson plan approved (teacher notified via M18)."
          : "Lesson plan returned to teacher with feedback note.",
    });
    await loadQueue(statusTab);
  }

  function exportCsv() {
    if (plans.length === 0) return;
    const csv = buildM6Csv(
      ["Plan Date", "Period", "Teacher", "Section", "Subject", "Title", "Status", "Submitted At", "Reviewed At", "Review Note"],
      plans.map((p) => [
        p.plan_date,
        p.period_no ?? "",
        p.teacher ?? "",
        p.section ?? "",
        p.subject ?? "",
        p.title,
        p.status,
        p.submitted_at ?? "",
        p.reviewed_at ?? "",
        p.review_note ?? "",
      ]),
    );
    downloadM6Csv(`dronaiq-lesson-plans-${statusTab}-${todayIso}.csv`, csv);
  }

  return (
    <div className="space-y-6">
      <CurHero
        eyebrow="Module 6 · Principal & Academic Coordinator Approvals (M20 + M18 + M28)"
        title="Lesson-Plan Review Queue, Delayed Alerts & Reports"
        subtitle="Review teacher submissions within your M28 campus scope, approve or return with actionable guidance, and export syllabus execution CSV reports."
        actions={
          <button type="button" onClick={exportCsv} disabled={plans.length === 0} className={m6BtnGhost}>
            <Download className="h-4 w-4" />
            Export {statusTab} CSV
          </button>
        }
      />

      <CurriculumSubNav />

      {alert ? <CurAlert tone={alert.tone} text={alert.text} onDismiss={() => setAlert(null)} /> : null}

      {/* Delayed Alerts Banner */}
      {delayed.length > 0 ? (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/90 px-4 py-3.5 text-xs text-rose-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div>
            <p className="font-semibold">
              {delayed.length} delayed or urgent lesson plan{delayed.length === 1 ? "" : "s"} in this view
            </p>
            <p className="mt-0.5 opacity-90">
              {delayed.slice(0, 3).map((d) => `${d.plan.title} (${d.plan.plan_date})`).join(" · ")}
            </p>
          </div>
        </div>
      ) : null}

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "submitted", label: "Pending Review" },
            { id: "approved", label: "Approved" },
            { id: "returned", label: "Returned for Revision" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setStatusTab(t.id)}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              statusTab === t.id
                ? "bg-[#0B1B3B] text-white shadow-sm"
                : "border border-slate-200 bg-white/85 text-slate-700 hover:bg-slate-50"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Review Queue Table */}
      <CurCard
        title={`${statusTab === "submitted" ? "Submitted" : statusTab === "approved" ? "Approved" : "Returned"} Lesson Plans (${plans.length})`}
        subtitle="Campus-scoped via M28 policy; approving or returning automatically logs audit trail and teacher notification"
      >
        {loading ? (
          <CurSkeleton rows={4} />
        ) : plans.length === 0 ? (
          <CurEmpty
            icon={<ClipboardCheck className="h-5 w-5" />}
            title={`No ${statusTab} lesson plans`}
            description={
              canReview
                ? "All teacher submissions for this status tab are up to date."
                : "Coordinator review access requires Principal or Academic Coordinator permissions."
            }
          />
        ) : (
          <CurTable head={["Lesson & Date", "Teacher", "Section & Subject", "Status", "Action"]}>
            {plans.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50/70">
                <CurTd>
                  <p className="font-semibold text-[#0B1B3B]">{p.title}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {formatDisplayDate(p.plan_date)} {p.period_no ? `· Period ${p.period_no}` : ""}
                  </p>
                </CurTd>
                <CurTd className="font-medium text-slate-800">{p.teacher ?? "Teacher"}</CurTd>
                <CurTd>
                  <p className="font-medium text-[#0B1B3B]">{p.section ?? "Section"}</p>
                  <p className="text-xs text-slate-500">{p.subject ?? "Subject"}</p>
                </CurTd>
                <CurTd>
                  <CurPill tone={p.status === "approved" ? "ok" : p.status === "returned" ? "bad" : "gold"}>
                    {p.status}
                  </CurPill>
                  {p.review_note ? <p className="mt-1 max-w-xs text-[11px] text-slate-500">{p.review_note}</p> : null}
                </CurTd>
                <CurTd>
                  <button
                    type="button"
                    onClick={() => {
                      setDecisionNote(p.review_note ?? "");
                      setInspectPlan(p);
                    }}
                    className={p.status === "submitted" && canReview ? m6BtnPrimary : m6BtnGhost}
                  >
                    {p.status === "submitted" && canReview ? "Review & Decide" : "Inspect"}
                  </button>
                </CurTd>
              </tr>
            ))}
          </CurTable>
        )}
      </CurCard>

      {/* Inspection & Decision Modal */}
      {inspectPlan ? (
        <CurModal
          title={inspectPlan.title}
          subtitle={`${inspectPlan.teacher ?? "Teacher"} · ${inspectPlan.section ?? "Section"} · ${inspectPlan.subject ?? "Subject"} · ${formatDisplayDate(inspectPlan.plan_date)}`}
          onClose={() => setInspectPlan(null)}
        >
          <div className="space-y-4">
            <div className="grid gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-xl bg-slate-50 p-3.5">
                <p className="font-semibold text-[#0B1B3B]">Learning Objectives & Methodology</p>
                <p className="mt-1 whitespace-pre-wrap text-slate-700">{inspectPlan.objectives}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <p className="font-semibold text-[#0B1B3B]">Classroom Activities</p>
                <p className="mt-1 whitespace-pre-wrap text-slate-700">{inspectPlan.activities ?? "—"}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <p className="font-semibold text-[#0B1B3B]">Teaching Resources</p>
                <p className="mt-1 whitespace-pre-wrap text-slate-700">{inspectPlan.resources ?? "—"}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <p className="font-semibold text-[#0B1B3B]">Homework / Assignment Note</p>
                <p className="mt-1 whitespace-pre-wrap text-slate-700">{inspectPlan.homework_note ?? "—"}</p>
              </div>
            </div>

            {inspectPlan.status === "submitted" && canReview ? (
              <>
                <CurField
                  label="Coordinator / Principal Review Note"
                  hint="Optional when approving; mandatory (3–1000 chars) when returning for revision"
                >
                  <textarea
                    className={`${m6Input} min-h-[84px]`}
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    placeholder="e.g. Great activity flow — please add a formative check for slow learners before homework."
                  />
                </CurField>
                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setInspectPlan(null)} className={m6BtnGhost}>
                    Cancel
                  </button>
                  <button type="button" disabled={busy} onClick={() => void submitDecision("returned")} className={m6BtnDanger}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    Return for Revision
                  </button>
                  <button type="button" disabled={busy} onClick={() => void submitDecision("approved")} className={m6BtnPrimary}>
                    <CheckCircle2 className="h-4 w-4" />
                    Approve Lesson Plan
                  </button>
                </div>
              </>
            ) : (
              <div className="flex justify-end pt-2">
                <button type="button" onClick={() => setInspectPlan(null)} className={m6BtnGhost}>Close</button>
              </div>
            )}
          </div>
        </CurModal>
      ) : null}
    </div>
  );
}
