"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  RefreshCw,
  Target,
} from "lucide-react";
import {
  detectDelayedPlans,
  formatDisplayDate,
  groupPlansByMonth,
  m6Fetch,
  toIsoDate,
  type AcademicAnalyticsData,
  type CompetencyItem,
  type CurriculumChapter,
  type CurriculumFramework,
  type LessonPlanRow,
} from "../_lib/api";
import type { CurriculumDirectory } from "../_lib/directory";
import { CurriculumSubNav } from "./CurriculumSubNav";
import {
  CurCard,
  CurEmpty,
  CurHero,
  CurKpi,
  CurPill,
  CurSkeleton,
  CurTable,
  CurTd,
  m6BtnGhost,
  m6BtnGold,
} from "./CurriculumUI";

export function CurriculumDashboardConsole({
  directory,
  role,
}: {
  directory: CurriculumDirectory;
  role: string;
}) {
  const isOffice = role === "principal" || role === "admin_staff" || role === "trustee";
  const [frameworks, setFrameworks] = useState<CurriculumFramework[]>([]);
  const [chapters, setChapters] = useState<CurriculumChapter[]>([]);
  const [competencies, setCompetencies] = useState<CompetencyItem[]>([]);
  const [analytics, setAnalytics] = useState<AcademicAnalyticsData | null>(null);
  const [submittedPlans, setSubmittedPlans] = useState<LessonPlanRow[]>([]);
  const [approvedPlans, setApprovedPlans] = useState<LessonPlanRow[]>([]);
  const [returnedPlans, setReturnedPlans] = useState<LessonPlanRow[]>([]);
  const [ownPlans, setOwnPlans] = useState<LessonPlanRow[]>([]);
  const [loading, setLoading] = useState(true);

  const todayIso = useMemo(() => toIsoDate(new Date()), []);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    const [fwRes, chRes, coRes, anRes] = await Promise.all([
      m6Fetch<{ items: CurriculumFramework[] }>("/api/v1/academic/curriculum?kind=framework&limit=50"),
      m6Fetch<{ items: CurriculumChapter[] }>("/api/v1/academic/curriculum?kind=chapter&limit=200"),
      m6Fetch<{ items: CompetencyItem[] }>("/api/v1/academic/competencies?limit=200"),
      m6Fetch<AcademicAnalyticsData>("/api/v1/academic/analytics"),
    ]);

    setFrameworks(fwRes.ok ? fwRes.data.items ?? [] : []);
    setChapters(chRes.ok ? chRes.data.items ?? [] : []);
    setCompetencies(coRes.ok ? coRes.data.items ?? [] : []);
    setAnalytics(anRes.ok ? anRes.data : null);

    if (isOffice) {
      const [subRes, appRes, retRes] = await Promise.all([
        m6Fetch<{ items: LessonPlanRow[] }>("/api/v1/teacher/lesson-plans/review?status=submitted"),
        m6Fetch<{ items: LessonPlanRow[] }>("/api/v1/teacher/lesson-plans/review?status=approved"),
        m6Fetch<{ items: LessonPlanRow[] }>("/api/v1/teacher/lesson-plans/review?status=returned"),
      ]);
      setSubmittedPlans(subRes.ok ? subRes.data.items ?? [] : []);
      setApprovedPlans(appRes.ok ? appRes.data.items ?? [] : []);
      setReturnedPlans(retRes.ok ? retRes.data.items ?? [] : []);
      setOwnPlans([]);
    } else {
      const myRes = await m6Fetch<{ items: LessonPlanRow[] }>("/api/v1/teacher/lesson-plans");
      const list = myRes.ok ? myRes.data.items ?? [] : [];
      setOwnPlans(list);
      setSubmittedPlans(list.filter((p) => p.status === "submitted"));
      setApprovedPlans(list.filter((p) => p.status === "approved"));
      setReturnedPlans(list.filter((p) => p.status === "returned"));
    }
    setLoading(false);
  }, [isOffice]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads live curriculum & M20 lesson plan status on mount
    void loadDashboard();
  }, [loadDashboard]);

  const allPlans = useMemo(
    () => (isOffice ? [...submittedPlans, ...approvedPlans, ...returnedPlans] : ownPlans),
    [isOffice, submittedPlans, approvedPlans, returnedPlans, ownPlans],
  );

  const delayedAlerts = useMemo(() => detectDelayedPlans(allPlans, todayIso), [allPlans, todayIso]);
  const monthlyTrend = useMemo(() => groupPlansByMonth(allPlans), [allPlans]);

  const approvalRate = useMemo(() => {
    const decided = approvedPlans.length + returnedPlans.length + submittedPlans.length;
    if (decided === 0) return null;
    return Math.round((approvedPlans.length / decided) * 100);
  }, [approvedPlans.length, returnedPlans.length, submittedPlans.length]);

  return (
    <div className="space-y-6">
      <CurHero
        eyebrow="Module 6 · Curriculum Execution & Lesson Planning"
        title={isOffice ? "Curriculum Implementation & Approval Command" : "My Curriculum Pacing & Lesson Plans"}
        subtitle={
          isOffice
            ? "Monitor board-aligned syllabus coverage, planned-versus-approved lesson delivery, delayed syllabus alerts, and coordinator review queues across your campus scope."
            : "Plan daily and weekly lessons against your M7 timetable, align objectives with M5 competencies, and track coordinator approval status."
        }
        actions={
          <>
            <button type="button" onClick={() => void loadDashboard()} className={m6BtnGhost}>
              <RefreshCw className="h-4 w-4" />
              Refresh
            </button>
            <Link href={isOffice ? "/admin/curriculum/approvals" : "/admin/curriculum/planner"} className={m6BtnGold}>
              <CalendarRange className="h-4 w-4" />
              {isOffice ? `Review Queue (${submittedPlans.length})` : "Open Lesson Calendar"}
            </Link>
          </>
        }
      />

      <CurriculumSubNav />

      {/* Top KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <CurKpi
          label="Syllabus Chapters"
          value={chapters.length}
          hint={`${frameworks.length} board framework${frameworks.length === 1 ? "" : "s"} · ${competencies.length} learning outcomes`}
          icon={<BookOpen className="h-4 w-4" />}
          tone="navy"
        />
        <CurKpi
          label="Approved Lesson Plans"
          value={approvedPlans.length}
          hint={approvalRate !== null ? `${approvalRate}% of submitted plans approved` : "Awaiting teacher submissions"}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="ok"
        />
        <CurKpi
          label="Pending Coordinator Review"
          value={submittedPlans.length}
          hint={`${returnedPlans.length} returned for revision`}
          icon={<ClipboardList className="h-4 w-4" />}
          tone={submittedPlans.length > 0 ? "gold" : "neutral"}
        />
        <CurKpi
          label="Delayed Syllabus Alerts"
          value={delayedAlerts.length}
          hint={analytics ? `${analytics.gaps.open} open M5 learning gaps` : "Overdue reviews & unresubmitted plans"}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={delayedAlerts.length > 0 ? "bad" : "ok"}
        />
      </div>

      {/* Planned vs Approved Monthly Pacing + Delayed Alerts */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <CurCard
            title="Planned vs. Approved Lesson Execution (Monthly)"
            subtitle="Live execution progress grouped by plan month from M20 lesson plans"
            actions={
              <Link href="/admin/curriculum/syllabus" className={m6BtnGhost}>
                Syllabus Pacing
                <ArrowRight className="h-4 w-4" />
              </Link>
            }
          >
            {loading ? (
              <CurSkeleton rows={4} />
            ) : monthlyTrend.length === 0 ? (
              <CurEmpty
                icon={<CalendarRange className="h-5 w-5" />}
                title="No lesson plans logged yet"
                description="Once teachers create and submit lesson plans in the Lesson Calendar, monthly planned-versus-approved pacing bars populate automatically."
              />
            ) : (
              <div className="space-y-4">
                {monthlyTrend.map((m) => {
                  const pct = m.total > 0 ? Math.round((m.approved / m.total) * 100) : 0;
                  return (
                    <div key={m.month} className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
                        <span className="font-semibold text-[#0B1B3B]">{m.month}</span>
                        <span className="text-slate-600">
                          <strong className="text-emerald-700">{m.approved}</strong> approved ·{" "}
                          <strong className="text-amber-700">{m.submitted}</strong> pending ·{" "}
                          <strong className="text-rose-700">{m.returned}</strong> returned ({m.total} total)
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#0B1B3B] to-[#C89B3C] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CurCard>
        </div>

        <div className="lg:col-span-5">
          <CurCard
            title="Delayed Syllabus & Review Alerts"
            subtitle="Submitted plans past lesson date or returned plans nearing delivery"
            actions={
              <Link href="/admin/curriculum/approvals" className="text-xs font-semibold text-[#0B1B3B] hover:underline">
                Resolve →
              </Link>
            }
          >
            {loading ? (
              <CurSkeleton rows={4} />
            ) : delayedAlerts.length === 0 ? (
              <CurEmpty
                icon={<CheckCircle2 className="h-5 w-5" />}
                title="All lesson plans are on schedule"
                description="No overdue coordinator approvals or unresubmitted returned plans detected."
              />
            ) : (
              <ul className="space-y-2.5">
                {delayedAlerts.slice(0, 6).map(({ plan, reason, severity }) => (
                  <li
                    key={plan.id}
                    className={`rounded-xl border p-3.5 text-xs ${
                      severity === "priority"
                        ? "border-rose-200 bg-rose-50/80 text-rose-900"
                        : "border-amber-200 bg-amber-50/80 text-amber-900"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{plan.title}</span>
                      <CurPill tone={severity === "priority" ? "bad" : "warn"}>{plan.status}</CurPill>
                    </div>
                    <p className="mt-1 opacity-90">
                      {plan.section ?? "Section"} · {plan.subject ?? "Subject"}
                      {plan.teacher ? ` · ${plan.teacher}` : ""}
                    </p>
                    <p className="mt-1 text-[11px] opacity-80">{reason}</p>
                  </li>
                ))}
              </ul>
            )}
          </CurCard>
        </div>
      </div>

      {/* Board & Class-wise Syllabus Coverage Summary */}
      <CurCard
        title="Board & Class-Wise Syllabus Inventory (M5 Contract)"
        subtitle="Direct read-only view of frameworks, chapters, and competencies registered in Module 5"
        actions={
          <Link href="/admin/academics/curriculum" className={m6BtnGhost}>
            <Target className="h-4 w-4" />
            Manage M5 Frameworks
          </Link>
        }
      >
        {loading ? (
          <CurSkeleton rows={3} />
        ) : frameworks.length === 0 ? (
          <CurEmpty
            icon={<BookOpen className="h-5 w-5" />}
            title="No curriculum frameworks found"
            description="Create your board framework (CBSE, ICSE, State Board) in M5 Academics to map chapters and competencies."
          />
        ) : (
          <CurTable head={["Framework", "Board", "Version", "Mapped Chapters", "Competencies"]}>
            {frameworks.map((fw) => {
              const fwChapters = chapters.filter((c) => c.framework_id === fw.id).length;
              const fwComps = competencies.filter((c) => c.framework_id === fw.id).length;
              return (
                <tr key={fw.id} className="hover:bg-slate-50/70">
                  <CurTd className="font-semibold text-[#0B1B3B]">{fw.name}</CurTd>
                  <CurTd><CurPill tone="gold">{fw.board_code}</CurPill></CurTd>
                  <CurTd className="font-mono text-xs">{fw.version_label}</CurTd>
                  <CurTd className="font-mono font-semibold">{fwChapters}</CurTd>
                  <CurTd className="font-mono font-semibold">{fwComps}</CurTd>
                </tr>
              );
            })}
          </CurTable>
        )}
      </CurCard>

      {/* Active Session Window */}
      {directory.sessions[0] ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white/75 px-4 py-3 text-xs text-slate-600">
          <span>
            Active academic year: <strong className="text-[#0B1B3B]">{directory.sessions[0].name}</strong> (
            {formatDisplayDate(directory.sessions[0].starts_on)} – {formatDisplayDate(directory.sessions[0].ends_on)})
          </span>
          <span>Campus scope & permissions enforced automatically by M20 & M28 database policies.</span>
        </div>
      ) : null}
    </div>
  );
}
