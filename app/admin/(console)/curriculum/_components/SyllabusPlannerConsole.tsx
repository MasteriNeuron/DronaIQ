"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, Calendar, Layers, Target } from "lucide-react";
import {
  formatDisplayDate,
  groupPlansByMonth,
  m6Fetch,
  type CompetencyItem,
  type CurriculumChapter,
  type CurriculumFramework,
  type CurriculumTopic,
  type ExamTermRow,
  type LessonPlanRow,
} from "../_lib/api";
import type { CurriculumDirectory } from "../_lib/directory";
import { CurriculumSubNav } from "./CurriculumSubNav";
import {
  CurCard,
  CurEmpty,
  CurHero,
  CurPill,
  CurSkeleton,
  CurTable,
  CurTd,
} from "./CurriculumUI";

export function SyllabusPlannerConsole({
  directory,
  role,
}: {
  directory: CurriculumDirectory;
  role: string;
}) {
  const isOffice = role === "principal" || role === "admin_staff" || role === "trustee";
  const [frameworks, setFrameworks] = useState<CurriculumFramework[]>([]);
  const [frameworkId, setFrameworkId] = useState("");
  const [classId, setClassId] = useState(directory.classes[0]?.id ?? "");
  const [subjectId, setSubjectId] = useState(directory.subjects[0]?.id ?? "");
  const [chapters, setChapters] = useState<CurriculumChapter[]>([]);
  const [selectedChapterId, setSelectedChapterId] = useState("");
  const [topics, setTopics] = useState<CurriculumTopic[]>([]);
  const [competencies, setCompetencies] = useState<CompetencyItem[]>([]);
  const [terms, setTerms] = useState<ExamTermRow[]>([]);
  const [plans, setPlans] = useState<LessonPlanRow[]>([]);
  const [loading, setLoading] = useState(true);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    const sid = directory.activeSessionId;
    const [fwRes, termRes, planRes] = await Promise.all([
      m6Fetch<{ items: CurriculumFramework[] }>("/api/v1/academic/curriculum?kind=framework&limit=50"),
      m6Fetch<{ items: ExamTermRow[] }>(`/api/v1/exams/terms${sid ? `?academic_session_id=${encodeURIComponent(sid)}` : ""}`),
      isOffice
        ? m6Fetch<{ items: LessonPlanRow[] }>("/api/v1/teacher/lesson-plans/review?status=approved")
        : m6Fetch<{ items: LessonPlanRow[] }>("/api/v1/teacher/lesson-plans"),
    ]);
    const fws = fwRes.ok ? fwRes.data.items ?? [] : [];
    setFrameworks(fws);
    setFrameworkId((prev) => (prev && fws.some((f) => f.id === prev) ? prev : fws[0]?.id ?? ""));
    setTerms(termRes.ok ? termRes.data.items ?? [] : []);
    setPlans(planRes.ok ? planRes.data.items ?? [] : []);
    setLoading(false);
  }, [directory.activeSessionId, isOffice]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads frameworks, terms, and approved lesson plans
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (frameworkId) params.set("framework_id", frameworkId);
    if (classId) params.set("class_id", classId);
    if (subjectId) params.set("subject_id", subjectId);
    const qs = params.toString();

    void Promise.all([
      m6Fetch<{ items: CurriculumChapter[] }>(`/api/v1/academic/curriculum?kind=chapter${qs ? `&${qs}` : ""}&limit=100`),
      m6Fetch<{ items: CompetencyItem[] }>(`/api/v1/academic/competencies${qs ? `?${qs}&limit=100` : "?limit=100"}`),
    ]).then(([chRes, coRes]) => {
      if (!active) return;
      const chList = chRes.ok ? chRes.data.items ?? [] : [];
      setChapters(chList);
      setCompetencies(coRes.ok ? coRes.data.items ?? [] : []);
      setSelectedChapterId((prev) => (prev && chList.some((c) => c.id === prev) ? prev : chList[0]?.id ?? ""));
    });
    return () => {
      active = false;
    };
  }, [frameworkId, classId, subjectId]);

  useEffect(() => {
    if (!selectedChapterId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears topic list when no chapter selected
      setTopics([]);
      return;
    }
    let active = true;
    void m6Fetch<{ items: CurriculumTopic[] }>(
      `/api/v1/academic/curriculum?kind=topic&chapter_id=${encodeURIComponent(selectedChapterId)}&limit=100`,
    ).then((r) => {
      if (!active) return;
      setTopics(r.ok ? r.data.items ?? [] : []);
    });
    return () => {
      active = false;
    };
  }, [selectedChapterId]);

  const subjectPlans = useMemo(
    () => (subjectId ? plans.filter((p) => p.subject_id === subjectId) : plans),
    [plans, subjectId],
  );

  const monthlyPacing = useMemo(() => groupPlansByMonth(subjectPlans), [subjectPlans]);

  return (
    <div className="space-y-6">
      <CurHero
        eyebrow="Module 6 · Syllabus Mapping & Annual / Term / Monthly Pacing"
        title="Board & Subject-Wise Syllabus Planning"
        subtitle="Inspect M5 board frameworks, chapters, prerequisite topics, and NCF-SE outcomes alongside M9 exam terms and monthly approved lesson-plan execution."
        actions={
          <div className="flex flex-wrap gap-2">
            <select aria-label="Framework" className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-medium text-white" value={frameworkId} onChange={(e) => setFrameworkId(e.target.value)}>
              <option value="" className="text-slate-900">All frameworks</option>
              {frameworks.map((f) => (
                <option key={f.id} value={f.id} className="text-slate-900">{f.name} ({f.board_code})</option>
              ))}
            </select>
            <select aria-label="Class" className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-medium text-white" value={classId} onChange={(e) => setClassId(e.target.value)}>
              <option value="" className="text-slate-900">All classes</option>
              {directory.classes.map((c) => (
                <option key={c.id} value={c.id} className="text-slate-900">{c.name}</option>
              ))}
            </select>
            <select aria-label="Subject" className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-medium text-white" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="" className="text-slate-900">All subjects</option>
              {directory.subjects.map((s) => (
                <option key={s.id} value={s.id} className="text-slate-900">{s.name}</option>
              ))}
            </select>
          </div>
        }
      />

      <CurriculumSubNav />

      {/* Annual & Term Milestones (M5 Session + M9 Terms) */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <CurCard
            title="Annual & Term-Wise Assessment Milestones (M9)"
            subtitle="Align chapter completion targets with scheduled examination terms"
          >
            {loading ? (
              <CurSkeleton rows={3} />
            ) : terms.length === 0 ? (
              <CurEmpty
                icon={<Calendar className="h-5 w-5" />}
                title="No exam terms configured"
                description="Add academic/exam terms in M5 Structure or M9 Examinations to establish term-wise syllabus milestones."
              />
            ) : (
              <div className="space-y-2.5">
                {terms.map((t) => (
                  <div key={t.id} className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white/85 px-4 py-3 text-xs">
                    <div>
                      <p className="font-semibold text-[#0B1B3B]">{t.name}</p>
                      <p className="mt-0.5 text-slate-500">
                        {formatDisplayDate(t.starts_on)} → {formatDisplayDate(t.ends_on)}
                      </p>
                    </div>
                    <CurPill tone={t.status === "published" ? "ok" : "gold"}>{t.status ?? "planned"}</CurPill>
                  </div>
                ))}
              </div>
            )}
          </CurCard>
        </div>

        <div className="lg:col-span-6">
          <CurCard
            title="Monthly Lesson-Plan Execution Pacing"
            subtitle={`Approved M20 lesson plans for ${subjectId ? directory.subjectLabels[subjectId] ?? "selected subject" : "all subjects"}`}
          >
            {monthlyPacing.length === 0 ? (
              <CurEmpty
                icon={<Layers className="h-5 w-5" />}
                title="No monthly lesson plans recorded yet"
                description="Create and approve lesson plans in Lesson Calendar & Plans to track monthly teaching cadence."
              />
            ) : (
              <CurTable head={["Month", "Total Plans", "Approved", "Pending / Returned"]}>
                {monthlyPacing.map((m) => (
                  <tr key={m.month}>
                    <CurTd className="font-semibold text-[#0B1B3B]">{m.month}</CurTd>
                    <CurTd className="font-mono">{m.total}</CurTd>
                    <CurTd className="font-mono font-semibold text-emerald-700">{m.approved}</CurTd>
                    <CurTd className="font-mono text-amber-700">{m.submitted + m.returned}</CurTd>
                  </tr>
                ))}
              </CurTable>
            )}
          </CurCard>
        </div>
      </div>

      {/* Chapter -> Topic -> Competency Syllabus Map */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <CurCard
            title={`Chapters (${chapters.length})`}
            subtitle="Select a chapter to inspect its topics and prerequisite links"
          >
            {chapters.length === 0 ? (
              <CurEmpty
                icon={<BookOpen className="h-5 w-5" />}
                title="No chapters mapped"
                description="Choose another Class/Subject filter or add chapters in M5 Curriculum."
              />
            ) : (
              <ul className="space-y-2">
                {chapters.map((ch) => (
                  <li key={ch.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedChapterId(ch.id)}
                      className={`w-full rounded-xl border p-3.5 text-left transition ${
                        ch.id === selectedChapterId
                          ? "border-[#0B1B3B] bg-[#0B1B3B]/5"
                          : "border-slate-200/80 bg-white/85 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#C89B3C]">Chapter {ch.chapter_no}</span>
                        <CurPill tone="navy">{directory.classLabels[ch.class_id] ?? "Class"}</CurPill>
                      </div>
                      <p className="mt-1 font-semibold text-[#0B1B3B]">{ch.title}</p>
                      {ch.title_hi ? <p className="mt-0.5 text-xs text-slate-500">{ch.title_hi}</p> : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CurCard>
        </div>

        <div className="space-y-6 lg:col-span-7">
          <CurCard
            title={`Chapter Topics (${topics.length})`}
            subtitle="Structured topic sequence from M5 curriculum_topics"
          >
            {topics.length === 0 ? (
              <p className="text-xs text-slate-500">Select a chapter with topics to view its breakdown.</p>
            ) : (
              <CurTable head={["Code", "Topic", "Hindi Title"]}>
                {topics.map((tp) => (
                  <tr key={tp.id}>
                    <CurTd className="font-mono text-xs font-semibold text-[#0B1B3B]">{tp.topic_code}</CurTd>
                    <CurTd className="font-medium text-slate-800">{tp.title}</CurTd>
                    <CurTd className="text-xs text-slate-500">{tp.title_hi ?? "—"}</CurTd>
                  </tr>
                ))}
              </CurTable>
            )}
          </CurCard>

          <CurCard
            title={`Mapped Learning Outcomes & Competencies (${competencies.length})`}
            subtitle="NCF-SE outcomes and Bloom levels guiding daily lesson objectives"
          >
            {competencies.length === 0 ? (
              <CurEmpty
                icon={<Target className="h-5 w-5" />}
                title="No competencies for this filter"
                description="Register learning outcomes in M5 Academics to guide lesson-plan objectives."
              />
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {competencies.map((c) => (
                  <div key={c.id} className="rounded-xl border border-slate-200/80 bg-white/85 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#0B1B3B]">{c.code}</span>
                      <CurPill tone="gold">{c.bloom_level}</CurPill>
                    </div>
                    <p className="mt-1.5 font-medium text-slate-800">{c.title}</p>
                    <p className="mt-1 text-[11px] text-slate-500">{c.descriptor_levels_json.join(" → ")}</p>
                  </div>
                ))}
              </div>
            )}
          </CurCard>
        </div>
      </div>

      {/* Explicit note about chapter completion persistence contract */}
      <div className="rounded-2xl border border-amber-200/80 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
        <strong>Contract Note:</strong> Chapter/topic completion percentages and planned-month targets are currently derived from approved M20 lesson plans; dedicated per-chapter completion status persistence awaits a backend endpoint on <code className="font-mono">curriculum_chapters</code> / <code className="font-mono">curriculum_topics</code>.
      </div>
    </div>
  );
}
