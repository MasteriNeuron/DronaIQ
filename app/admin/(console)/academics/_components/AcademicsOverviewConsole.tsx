"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  CalendarDays,
  Layers,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  formatShortDate,
  m5Fetch,
  masteryBandColor,
  type AcademicAnalyticsData,
  type ClassSubjectRow,
  type ExamTermRow,
  type MisAcademicsSummary,
  type TeacherAssignmentRow,
} from "../_lib/api";
import type { AcademicDirectory } from "../_lib/directory";
import { AcademicsSubNav } from "./AcademicsSubNav";
import {
  AcadAlert,
  AcadCard,
  AcadEmpty,
  AcadHero,
  AcadKpi,
  AcadPill,
  AcadSkeleton,
  m5BtnGhost,
  m5BtnGold,
  m5Input,
} from "./AcademicsUI";

export function AcademicsOverviewConsole({
  directory,
  role,
}: {
  directory: AcademicDirectory;
  role: string;
}) {
  const canManage = role === "principal" || role === "admin_staff" || role === "trustee";
  const [sessionId, setSessionId] = useState<string>(directory.activeSessionId ?? "");
  const [analytics, setAnalytics] = useState<AcademicAnalyticsData | null>(null);
  const [terms, setTerms] = useState<ExamTermRow[]>([]);
  const [selectedTermId, setSelectedTermId] = useState<string>("");
  const [misSummary, setMisSummary] = useState<MisAcademicsSummary | null>(null);
  const [classSubjects, setClassSubjects] = useState<ClassSubjectRow[]>([]);
  const [assignments, setAssignments] = useState<TeacherAssignmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [alert, setAlert] = useState<{ tone: "ok" | "bad" | "info"; text: string } | null>(null);

  const activeSession = useMemo(
    () => directory.sessions.find((s) => s.id === sessionId) ?? directory.sessions[0] ?? null,
    [directory.sessions, sessionId],
  );

  const loadOverview = useCallback(async (sid: string) => {
    setLoading(true);
    const qs = sid ? `?academic_session_id=${encodeURIComponent(sid)}` : "";
    const [anRes, termRes, csRes, taRes] = await Promise.all([
      m5Fetch<AcademicAnalyticsData>(`/api/v1/academic/analytics${qs}`),
      m5Fetch<{ items: ExamTermRow[] }>(`/api/v1/exams/terms${qs}`),
      m5Fetch<{ items: ClassSubjectRow[] }>(`/api/v1/academics/class-subjects${qs ? `${qs}&limit=200` : "?limit=200"}`),
      m5Fetch<{ items: TeacherAssignmentRow[] }>(`/api/v1/academics/teacher-assignments${qs ? `${qs}&limit=200` : "?limit=200"}`),
    ]);

    setAnalytics(anRes.ok ? anRes.data : null);
    const termItems = termRes.ok ? termRes.data.items ?? [] : [];
    setTerms(termItems);
    setClassSubjects(csRes.ok ? csRes.data.items ?? [] : []);
    setAssignments(taRes.ok ? taRes.data.items ?? [] : []);

    if (termItems.length > 0 && termItems[0]) {
      const firstId = termItems[0].id;
      setSelectedTermId((prev) => (prev && termItems.some((t) => t.id === prev) ? prev : firstId));
    } else {
      setSelectedTermId("");
      setMisSummary(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads live session overview on mount/change
    void loadOverview(sessionId);
  }, [sessionId, loadOverview]);

  useEffect(() => {
    if (!selectedTermId) return;
    let active = true;
    void m5Fetch<MisAcademicsSummary>(
      `/api/v1/mis/academics-summary?exam_term_id=${encodeURIComponent(selectedTermId)}`,
    ).then((r) => {
      if (!active) return;
      setMisSummary(r.ok ? r.data : null);
    });
    return () => {
      active = false;
    };
  }, [selectedTermId]);

  async function handleSeedDefault() {
    setSeeding(true);
    setAlert(null);
    const res = await m5Fetch<{ academic_session_id: string; classes_added: number; sections_added: number }>(
      "/api/v1/academics/seed-default",
      { method: "POST", body: JSON.stringify({}) },
    );
    setSeeding(false);
    if (!res.ok) {
      setAlert({ tone: "bad", text: res.error });
      return;
    }
    setAlert({
      tone: "ok",
      text: `Indian K-12 structure synced: ${res.data.classes_added} classes and ${res.data.sections_added} sections added. Reloading overview…`,
    });
    window.location.reload();
  }

  const totalSnapshots = useMemo(() => {
    if (!analytics) return 0;
    const d = analytics.mastery_distribution;
    return d.exemplary + d.secure + d.developing + d.needs_support;
  }, [analytics]);

  const classTeacherCoverage = useMemo(() => {
    const covered = new Set(assignments.filter((a) => a.is_class_teacher).map((a) => a.section_id));
    return { covered: covered.size, total: directory.sections.length };
  }, [assignments, directory.sections.length]);

  return (
    <div className="space-y-6">
      <AcadHero
        eyebrow="Module 5 · Academic Management"
        title="Academic Command & Performance Overview"
        subtitle="Manage sessions, classes, sections, subjects, teacher allocations, competency outcomes, learning gaps, and principal approvals from one unified workspace."
        actions={
          <>
            <select
              aria-label="Academic session"
              className="rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-sm font-medium text-white backdrop-blur-md focus:border-[#E8C97A] focus:outline-none"
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
            >
              {directory.sessions.length === 0 ? <option value="">No sessions yet</option> : null}
              {directory.sessions.map((s) => (
                <option key={s.id} value={s.id} className="text-slate-900">
                  {s.name} {s.is_active || s.status === "active" ? "· Active" : ""}
                </option>
              ))}
            </select>
            <button type="button" onClick={() => void loadOverview(sessionId)} className={m5BtnGhost}>
              <RefreshCw className="h-4 w-4" />
              Refresh
            </button>
            {canManage && directory.classes.length === 0 ? (
              <button type="button" onClick={handleSeedDefault} disabled={seeding} className={m5BtnGold}>
                <Sparkles className="h-4 w-4" />
                {seeding ? "Seeding K-12…" : "Seed Default K-12 Structure"}
              </button>
            ) : null}
          </>
        }
      />

      <AcademicsSubNav />

      {alert ? <AcadAlert tone={alert.tone} text={alert.text} onDismiss={() => setAlert(null)} /> : null}

      {/* Top KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AcadKpi
          label="Active Session"
          value={activeSession ? activeSession.name : "Not configured"}
          hint={
            activeSession
              ? `${formatShortDate(activeSession.starts_on)} – ${formatShortDate(activeSession.ends_on)}`
              : "Create or seed an academic year"
          }
          icon={<CalendarDays className="h-4 w-4" />}
          tone="gold"
        />
        <AcadKpi
          label="Classes & Sections"
          value={`${directory.classes.length} · ${directory.sections.length}`}
          hint={`${directory.wings.length} wings · ${classTeacherCoverage.covered}/${classTeacherCoverage.total} class teachers assigned`}
          icon={<Layers className="h-4 w-4" />}
          tone="navy"
        />
        <AcadKpi
          label="Subjects & Allocations"
          value={`${directory.subjects.length} · ${classSubjects.length}`}
          hint={`${assignments.length} teacher assignment${assignments.length === 1 ? "" : "s"} in session`}
          icon={<BookOpen className="h-4 w-4" />}
          tone="ok"
        />
        <AcadKpi
          label="Open Learning Gaps"
          value={analytics ? analytics.gaps.open : "—"}
          hint={
            analytics && analytics.gaps.resolution_rate_pct !== null
              ? `${analytics.gaps.resolved} resolved (${analytics.gaps.resolution_rate_pct}% rate)`
              : "Competency gap telemetry"
          }
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={analytics && analytics.gaps.open > 0 ? "warn" : "ok"}
        />
      </div>

      {/* Mastery Distribution + MIS Term Performance */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <AcadCard
            title="Competency Mastery Distribution"
            subtitle="Live recency-weighted mastery bands across enrolled students in this academic session"
            actions={
              <Link href="/admin/academics/progress" className={m5BtnGhost}>
                Open Performance & Gaps
                <ArrowRight className="h-4 w-4" />
              </Link>
            }
          >
            {loading ? (
              <AcadSkeleton rows={4} />
            ) : !analytics || totalSnapshots === 0 ? (
              <AcadEmpty
                icon={<Award className="h-5 w-5" />}
                title="No competency snapshots recorded yet"
                description="Record exam, homework, or teacher observation evidence in Performance & Gaps to populate live mastery bands."
              />
            ) : (
              <div className="space-y-4">
                {(
                  [
                    { key: "exemplary", label: "Exemplary (85–100%)", color: "bg-emerald-500" },
                    { key: "secure", label: "Secure (70–84%)", color: "bg-sky-500" },
                    { key: "developing", label: "Developing (50–69%)", color: "bg-amber-500" },
                    { key: "needs_support", label: "Needs Support (<50%)", color: "bg-rose-500" },
                  ] as const
                ).map((band) => {
                  const count = analytics.mastery_distribution[band.key];
                  const pct = totalSnapshots > 0 ? Math.round((count / totalSnapshots) * 100) : 0;
                  return (
                    <div key={band.key} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-medium">
                        <span className="text-slate-700">{band.label}</span>
                        <span className="font-mono text-[#0B1B3B]">
                          {count} snapshots ({pct}%)
                        </span>
                      </div>
                      <progress
                        className="h-2.5 w-full overflow-hidden rounded-full accent-[#0B1B3B]"
                        value={pct}
                        max={100}
                        aria-label={`${band.label} ${pct}%`}
                      />
                    </div>
                  );
                })}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#0B1B3B]">
                    <TrendingUp className="h-4 w-4 text-[#C89B3C]" />
                    Intervention Impact:
                  </span>
                  <span>
                    {analytics.intervention_lift.completed_measured} completed ·{" "}
                    {analytics.intervention_lift.average_lift_pct_points !== null
                      ? `+${analytics.intervention_lift.average_lift_pct_points} pts avg lift`
                      : "No post-intervention lift measured yet"}
                  </span>
                </div>
              </div>
            )}
          </AcadCard>
        </div>

        <div className="lg:col-span-5">
          <AcadCard
            title="Term Exam Summary (M9 Integration)"
            subtitle="Pass rate and average percentage sourced directly from MIS & Examinations"
            actions={
              terms.length > 0 ? (
                <select
                  aria-label="Exam term"
                  className={`${m5Input} w-auto min-w-[160px] py-1.5 text-xs`}
                  value={selectedTermId}
                  onChange={(e) => setSelectedTermId(e.target.value)}
                >
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              ) : null
            }
          >
            {loading ? (
              <AcadSkeleton rows={4} />
            ) : terms.length === 0 ? (
              <AcadEmpty
                icon={<CalendarDays className="h-5 w-5" />}
                title="No exam terms configured"
                description="Create an academic/exam term in Sessions & Structure to track term-level pass rates and MIS exports."
              />
            ) : !misSummary ? (
              <AcadEmpty
                icon={<Users className="h-5 w-5" />}
                title="Awaiting published term marks"
                description="Once marks are recorded in Examinations (M9), section-wise pass rates and averages appear here automatically."
              />
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-200/80 bg-white/80 p-3.5">
                    <p className="text-[11px] font-semibold text-slate-500 uppercase">Pass Rate</p>
                    <p className="mt-1 font-display text-2xl font-semibold text-emerald-700">
                      {misSummary.pass_rate_pct != null ? `${misSummary.pass_rate_pct}%` : "—"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200/80 bg-white/80 p-3.5">
                    <p className="text-[11px] font-semibold text-slate-500 uppercase">School Average</p>
                    <p className="mt-1 font-display text-2xl font-semibold text-[#0B1B3B]">
                      {misSummary.average_pct != null ? `${misSummary.average_pct}%` : "—"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-slate-50/80 px-3.5 py-2.5 text-xs text-slate-600">
                  <span>Evaluated students: <strong className="text-[#0B1B3B]">{misSummary.students ?? 0}</strong></span>
                  <span>Compartments: <strong className="text-rose-700">{misSummary.compartments ?? 0}</strong></span>
                </div>
                <div className="flex justify-end">
                  <Link href="/admin/academics/approvals" className="text-xs font-semibold text-[#0B1B3B] underline-offset-4 hover:underline">
                    Export full MIS CSV / JSON →
                  </Link>
                </div>
              </div>
            )}
          </AcadCard>
        </div>
      </div>

      {/* Section x Subject Mastery Heatmap Preview */}
      <AcadCard
        title="Section × Subject Mastery Heatmap"
        subtitle="Real-time average competency mastery across classes and subjects"
        actions={
          <AcadPill tone="navy">{analytics?.heatmap.length ?? 0} active cells</AcadPill>
        }
      >
        {loading ? (
          <AcadSkeleton rows={3} />
        ) : !analytics || analytics.heatmap.length === 0 ? (
          <AcadEmpty
            icon={<Layers className="h-5 w-5" />}
            title="Heatmap will populate as evidence is logged"
            description="No section-subject mastery snapshots exist yet for the selected academic session."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {analytics.heatmap.slice(0, 12).map((cell) => {
              const band = masteryBandColor(cell.average_mastery_pct);
              return (
                <div
                  key={`${cell.section}-${cell.subject}`}
                  className={`m5-heatmap-cell rounded-xl border p-3.5 ${band.bg}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-semibold text-[#0B1B3B]">{cell.section}</p>
                    <span className={`font-mono text-sm font-bold ${band.text}`}>{cell.average_mastery_pct}%</span>
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-700">{cell.subject}</p>
                  <p className="mt-2 text-[11px] text-slate-500">
                    {band.label} · {cell.snapshots} snapshot{cell.snapshots === 1 ? "" : "s"}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </AcadCard>
    </div>
  );
}
