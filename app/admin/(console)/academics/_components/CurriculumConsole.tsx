"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  BookOpenCheck,
  Calendar,
  ExternalLink,
  GitBranch,
  Layers,
  Link2,
  Plus,
  Sparkles,
  Target,
} from "lucide-react";
import {
  formatShortDate,
  labelFor,
  m5Fetch,
  parseDescriptorLevels,
  type BloomLevel,
  type ClassroomLinkRow,
  type CompetencyDomain,
  type CompetencyItem,
  type CurriculumChapter,
  type CurriculumFramework,
  type CurriculumTopic,
  type HomeworkRow,
  type SchoolEventRow,
} from "../_lib/api";
import type { AcademicDirectory } from "../_lib/directory";
import { AcademicsSubNav } from "./AcademicsSubNav";
import {
  AcadAlert,
  AcadCard,
  AcadEmpty,
  AcadField,
  AcadHero,
  AcadModal,
  AcadPill,
  AcadSkeleton,
  AcadTable,
  AcadTd,
  m5BtnGhost,
  m5BtnPrimary,
  m5Input,
} from "./AcademicsUI";

type CurTab = "syllabus" | "competencies" | "activities";

export function CurriculumConsole({
  directory,
  role,
}: {
  directory: AcademicDirectory;
  role: string;
}) {
  const canManage = role === "principal" || role === "admin_staff" || role === "trustee";
  const [tab, setTab] = useState<CurTab>("syllabus");
  const [frameworks, setFrameworks] = useState<CurriculumFramework[]>([]);
  const [chapters, setChapters] = useState<CurriculumChapter[]>([]);
  const [topics, setTopics] = useState<CurriculumTopic[]>([]);
  const [competencies, setCompetencies] = useState<CompetencyItem[]>([]);
  const [homework, setHomework] = useState<HomeworkRow[]>([]);
  const [events, setEvents] = useState<SchoolEventRow[]>([]);
  const [links, setLinks] = useState<ClassroomLinkRow[]>([]);

  const [frameworkId, setFrameworkId] = useState("");
  const [classId, setClassId] = useState(directory.classes[0]?.id ?? "");
  const [subjectId, setSubjectId] = useState(directory.subjects[0]?.id ?? "");
  const [selectedChapterId, setSelectedChapterId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<{ tone: "ok" | "bad" | "info"; text: string } | null>(null);

  // Modals
  const [showFwModal, setShowFwModal] = useState(false);
  const [showChapModal, setShowChapModal] = useState(false);
  const [showTopicModal, setShowTopicModal] = useState(false);
  const [showCompModal, setShowCompModal] = useState(false);
  const [showMapModal, setShowMapModal] = useState(false);

  // Forms
  const [fwName, setFwName] = useState("CBSE NCF-SE 2023");
  const [fwBoard, setFwBoard] = useState("CBSE");
  const [fwVersion, setFwVersion] = useState("2026.1");

  const [chapNo, setChapNo] = useState("1");
  const [chapTitle, setChapTitle] = useState("");
  const [chapTitleHi, setChapTitleHi] = useState("");

  const [topicCode, setTopicCode] = useState("");
  const [topicTitle, setTopicTitle] = useState("");
  const [topicTitleHi, setTopicTitleHi] = useState("");
  const [topicPrereq, setTopicPrereq] = useState("");

  const [compCode, setCompCode] = useState("");
  const [compTitle, setCompTitle] = useState("");
  const [compDesc, setCompDesc] = useState("");
  const [compDomain, setCompDomain] = useState<CompetencyDomain>("academic");
  const [compBloom, setCompBloom] = useState<BloomLevel>("understand");
  const [compLevels, setCompLevels] = useState("Emerging, Developing, Proficient, Exemplary");

  const [mapSourceType, setMapSourceType] = useState<"exam_schedule" | "homework_assignment" | "quiz" | "class_activity">("homework_assignment");
  const [mapSourceId, setMapSourceId] = useState("");
  const [mapCompId, setMapCompId] = useState("");
  const [mapQuestionRef, setMapQuestionRef] = useState("overall");
  const [mapWeight, setMapWeight] = useState("1");
  const [mapDiff, setMapDiff] = useState<"easy" | "medium" | "hard">("medium");

  const loadCurriculum = useCallback(async () => {
    setLoading(true);
    const [fwRes, hwRes, evRes, lnkRes] = await Promise.all([
      m5Fetch<{ items: CurriculumFramework[] }>("/api/v1/academic/curriculum?kind=framework&limit=50"),
      m5Fetch<{ items: HomeworkRow[] }>("/api/v1/homework"),
      m5Fetch<{ items: SchoolEventRow[] }>("/api/v1/activities/events"),
      m5Fetch<{ items: ClassroomLinkRow[] }>("/api/v1/classroom-links"),
    ]);
    const fws = fwRes.ok ? fwRes.data.items ?? [] : [];
    setFrameworks(fws);
    setFrameworkId((prev) => (prev && fws.some((f) => f.id === prev) ? prev : fws[0]?.id ?? ""));
    setHomework(hwRes.ok ? hwRes.data.items ?? [] : []);
    setEvents(evRes.ok ? evRes.data.items ?? [] : []);
    setLinks(lnkRes.ok ? lnkRes.data.items ?? [] : []);
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads initial curriculum and activity feeds on mount
    void loadCurriculum();
  }, [loadCurriculum]);

  const loadFiltered = useCallback(async (fwId: string, cId: string, sId: string) => {
    const params = new URLSearchParams();
    if (fwId) params.set("framework_id", fwId);
    if (cId) params.set("class_id", cId);
    if (sId) params.set("subject_id", sId);
    const qs = params.toString();

    const [chRes, coRes] = await Promise.all([
      m5Fetch<{ items: CurriculumChapter[] }>(`/api/v1/academic/curriculum?kind=chapter${qs ? `&${qs}` : ""}&limit=100`),
      m5Fetch<{ items: CompetencyItem[] }>(`/api/v1/academic/competencies${qs ? `?${qs}&limit=100` : "?limit=100"}`),
    ]);
    const chList = chRes.ok ? chRes.data.items ?? [] : [];
    setChapters(chList);
    setCompetencies(coRes.ok ? coRes.data.items ?? [] : []);
    setSelectedChapterId((prev) => (prev && chList.some((c) => c.id === prev) ? prev : chList[0]?.id ?? ""));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refreshes chapters/competencies on filter change
    void loadFiltered(frameworkId, classId, subjectId);
  }, [frameworkId, classId, subjectId, loadFiltered]);

  useEffect(() => {
    if (!selectedChapterId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- resets topics when chapter unselected
      setTopics([]);
      return;
    }
    let active = true;
    void m5Fetch<{ items: CurriculumTopic[] }>(
      `/api/v1/academic/curriculum?kind=topic&chapter_id=${encodeURIComponent(selectedChapterId)}&limit=100`,
    ).then((r) => {
      if (!active) return;
      setTopics(r.ok ? r.data.items ?? [] : []);
    });
    return () => {
      active = false;
    };
  }, [selectedChapterId]);

  async function saveFramework(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await m5Fetch("/api/v1/academic/curriculum", {
      method: "POST",
      body: JSON.stringify({
        kind: "framework",
        data: { name: fwName.trim(), board_code: fwBoard.trim().toUpperCase(), version_label: fwVersion.trim() },
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowFwModal(false);
    setAlert({ tone: "ok", text: "Curriculum framework saved." });
    await loadCurriculum();
  }

  async function saveChapter(e: FormEvent) {
    e.preventDefault();
    if (!frameworkId || !classId || !subjectId) {
      return setAlert({ tone: "bad", text: "Select a framework, class, and subject first." });
    }
    setBusy(true);
    const res = await m5Fetch("/api/v1/academic/curriculum", {
      method: "POST",
      body: JSON.stringify({
        kind: "chapter",
        data: {
          framework_id: frameworkId,
          class_id: classId,
          subject_id: subjectId,
          chapter_no: Number(chapNo) || 1,
          title: chapTitle.trim(),
          ...(chapTitleHi.trim() ? { title_hi: chapTitleHi.trim() } : {}),
          sort_order: Number(chapNo) || 0,
        },
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowChapModal(false);
    setChapTitle("");
    setChapTitleHi("");
    setAlert({ tone: "ok", text: "Syllabus chapter added." });
    await loadFiltered(frameworkId, classId, subjectId);
  }

  async function saveTopic(e: FormEvent) {
    e.preventDefault();
    if (!selectedChapterId) return setAlert({ tone: "bad", text: "Select a chapter first." });
    setBusy(true);
    const res = await m5Fetch("/api/v1/academic/curriculum", {
      method: "POST",
      body: JSON.stringify({
        kind: "topic",
        data: {
          chapter_id: selectedChapterId,
          topic_code: topicCode.trim().toUpperCase(),
          title: topicTitle.trim(),
          ...(topicTitleHi.trim() ? { title_hi: topicTitleHi.trim() } : {}),
          ...(topicPrereq ? { prerequisite_topic_id: topicPrereq } : {}),
          sort_order: topics.length + 1,
        },
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowTopicModal(false);
    setTopicCode("");
    setTopicTitle("");
    setTopicTitleHi("");
    setAlert({ tone: "ok", text: "Syllabus topic added." });
    const r = await m5Fetch<{ items: CurriculumTopic[] }>(
      `/api/v1/academic/curriculum?kind=topic&chapter_id=${encodeURIComponent(selectedChapterId)}&limit=100`,
    );
    if (r.ok) setTopics(r.data.items ?? []);
  }

  async function saveCompetency(e: FormEvent) {
    e.preventDefault();
    if (!frameworkId || !classId || !subjectId) {
      return setAlert({ tone: "bad", text: "Select a framework, class, and subject first." });
    }
    const parsedLevels = parseDescriptorLevels(compLevels);
    if (!parsedLevels.ok) return setAlert({ tone: "bad", text: parsedLevels.error });
    setBusy(true);
    const res = await m5Fetch("/api/v1/academic/competencies", {
      method: "POST",
      body: JSON.stringify({
        framework_id: frameworkId,
        class_id: classId,
        subject_id: subjectId,
        ...(topics[0] ? { topic_id: topics[0].id } : {}),
        code: compCode.trim().toUpperCase(),
        title: compTitle.trim(),
        ...(compDesc.trim() ? { description: compDesc.trim() } : {}),
        domain: compDomain,
        bloom_level: compBloom,
        descriptor_levels_json: parsedLevels.levels,
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowCompModal(false);
    setCompCode("");
    setCompTitle("");
    setCompDesc("");
    setAlert({ tone: "ok", text: "Learning outcome / competency registered." });
    await loadFiltered(frameworkId, classId, subjectId);
  }

  async function saveMapping(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await m5Fetch("/api/v1/academic/mappings", {
      method: "POST",
      body: JSON.stringify({
        source_type: mapSourceType,
        source_id: mapSourceId.trim(),
        question_ref: mapQuestionRef.trim() || "overall",
        competency_id: mapCompId,
        weight: Number(mapWeight) || 1,
        difficulty: mapDiff,
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowMapModal(false);
    setMapSourceId("");
    setAlert({ tone: "ok", text: "Assessment mapped to competency." });
  }

  return (
    <div className="space-y-6">
      <AcadHero
        eyebrow="Module 5 · Curriculum, Outcomes & Teaching Feeds"
        title="Curriculum, Syllabus, Competencies & School Activities"
        subtitle="Author board-aligned frameworks, chapters, prerequisite topics, and NCF-SE competencies, and monitor live homework, classroom links, and school activities."
        actions={
          canManage ? (
            <>
              <button type="button" onClick={() => setShowFwModal(true)} className={m5BtnGhost}>
                <Plus className="h-4 w-4" />
                New Framework
              </button>
              <button type="button" onClick={() => setShowMapModal(true)} className={m5BtnGhost}>
                <Link2 className="h-4 w-4" />
                Map Assessment
              </button>
            </>
          ) : null
        }
      />

      <AcademicsSubNav />

      {alert ? <AcadAlert tone={alert.tone} text={alert.text} onDismiss={() => setAlert(null)} /> : null}

      {/* Tabs + Global Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "syllabus", label: `Curriculum & Syllabus (${chapters.length})`, icon: BookOpenCheck },
              { id: "competencies", label: `Learning Outcomes (${competencies.length})`, icon: Target },
              { id: "activities", label: `Teaching & Activities (${homework.length + events.length})`, icon: Calendar },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                  tab === t.id
                    ? "bg-[#0B1B3B] text-white shadow-sm"
                    : "border border-slate-200 bg-white/80 text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        {tab !== "activities" ? (
          <div className="flex flex-wrap gap-2">
            <select aria-label="Framework" className={`${m5Input} w-auto py-1.5 text-xs`} value={frameworkId} onChange={(e) => setFrameworkId(e.target.value)}>
              <option value="">All frameworks</option>
              {frameworks.map((f) => (
                <option key={f.id} value={f.id}>{f.name} ({f.board_code})</option>
              ))}
            </select>
            <select aria-label="Class" className={`${m5Input} w-auto py-1.5 text-xs`} value={classId} onChange={(e) => setClassId(e.target.value)}>
              <option value="">All classes</option>
              {directory.classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select aria-label="Subject" className={`${m5Input} w-auto py-1.5 text-xs`} value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="">All subjects</option>
              {directory.subjects.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      {/* TAB 1: SYLLABUS TREE */}
      {tab === "syllabus" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <AcadCard
              title="Syllabus Chapters"
              subtitle="Select a chapter to inspect or add topics and prerequisite links"
              actions={
                canManage ? (
                  <button type="button" onClick={() => setShowChapModal(true)} disabled={!frameworkId} className={m5BtnPrimary}>
                    <Plus className="h-4 w-4" />
                    Add Chapter
                  </button>
                ) : null
              }
            >
              {loading ? (
                <AcadSkeleton rows={4} />
              ) : chapters.length === 0 ? (
                <AcadEmpty
                  icon={<Layers className="h-5 w-5" />}
                  title="No chapters for this selection"
                  description="Create a curriculum framework and add chapters for the chosen class and subject."
                />
              ) : (
                <ul className="space-y-2">
                  {chapters.map((ch) => {
                    const active = ch.id === selectedChapterId;
                    return (
                      <li key={ch.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedChapterId(ch.id)}
                          className={`w-full rounded-xl border p-3.5 text-left transition ${
                            active
                              ? "border-[#0B1B3B] bg-[#0B1B3B]/5 shadow-xs"
                              : "border-slate-200/80 bg-white/80 hover:border-slate-300"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#C89B3C]">Chapter {ch.chapter_no}</span>
                            <AcadPill tone="neutral">{labelFor(directory.classLabels, ch.class_id)}</AcadPill>
                          </div>
                          <p className="mt-1 font-semibold text-[#0B1B3B]">{ch.title}</p>
                          {ch.title_hi ? <p className="mt-0.5 text-xs text-slate-500">{ch.title_hi}</p> : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </AcadCard>
          </div>

          <div className="lg:col-span-6">
            <AcadCard
              title="Topics & Prerequisites"
              subtitle="Prerequisite topic links power automatic foundation-gap detection"
              actions={
                canManage ? (
                  <button type="button" onClick={() => setShowTopicModal(true)} disabled={!selectedChapterId} className={m5BtnPrimary}>
                    <Plus className="h-4 w-4" />
                    Add Topic
                  </button>
                ) : null
              }
            >
              {!selectedChapterId ? (
                <AcadEmpty
                  icon={<GitBranch className="h-5 w-5" />}
                  title="Select a chapter"
                  description="Choose a syllabus chapter on the left to manage its topics."
                />
              ) : topics.length === 0 ? (
                <AcadEmpty
                  icon={<GitBranch className="h-5 w-5" />}
                  title="No topics in this chapter"
                  description="Add topics with topic codes (e.g. ALG-1.1) and optional prerequisite references."
                />
              ) : (
                <AcadTable head={["Code", "Topic Title", "Hindi Title"]}>
                  {topics.map((tp) => (
                    <tr key={tp.id}>
                      <AcadTd className="font-mono text-xs font-semibold text-[#0B1B3B]">{tp.topic_code}</AcadTd>
                      <AcadTd className="font-medium text-slate-800">{tp.title}</AcadTd>
                      <AcadTd className="text-xs text-slate-500">{tp.title_hi ?? "—"}</AcadTd>
                    </tr>
                  ))}
                </AcadTable>
              )}
            </AcadCard>
          </div>
        </div>
      ) : null}

      {/* TAB 2: COMPETENCIES */}
      {tab === "competencies" ? (
        <AcadCard
          title="Learning Outcomes & Competencies"
          subtitle="NCF-SE / CBSE domains, Bloom taxonomy levels, and mastery descriptor rubrics"
          actions={
            canManage ? (
              <button type="button" onClick={() => setShowCompModal(true)} disabled={!frameworkId} className={m5BtnPrimary}>
                <Sparkles className="h-4 w-4" />
                Add Competency
              </button>
            ) : null
          }
        >
          {competencies.length === 0 ? (
            <AcadEmpty
              icon={<Target className="h-5 w-5" />}
              title="No competencies registered"
              description="Define measurable learning outcomes to track mastery, learning gaps, and interventions."
            />
          ) : (
            <AcadTable head={["Code", "Learning Outcome", "Domain", "Bloom", "Descriptor Levels"]}>
              {competencies.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <AcadTd className="font-mono text-xs font-semibold text-[#0B1B3B]">{c.code}</AcadTd>
                  <AcadTd>
                    <p className="font-semibold text-[#0B1B3B]">{c.title}</p>
                    {c.description ? <p className="mt-0.5 text-xs text-slate-500">{c.description}</p> : null}
                  </AcadTd>
                  <AcadTd>
                    <AcadPill tone="navy">{c.domain.replace("_", " ")}</AcadPill>
                  </AcadTd>
                  <AcadTd>
                    <AcadPill tone="gold">{c.bloom_level}</AcadPill>
                  </AcadTd>
                  <AcadTd className="text-xs text-slate-600">{c.descriptor_levels_json.join(" → ")}</AcadTd>
                </tr>
              ))}
            </AcadTable>
          )}
        </AcadCard>
      ) : null}

      {/* TAB 3: TEACHING PROGRESS, CLASSROOM LINKS & ACTIVITIES */}
      {tab === "activities" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <AcadCard
            title="Published Homework & Teaching Assignments"
            subtitle="Read-only feed from /api/v1/homework"
          >
            {homework.length === 0 ? (
              <AcadEmpty
                icon={<BookOpenCheck className="h-5 w-5" />}
                title="No homework items found"
                description="Homework assigned by subject teachers appears here for academic oversight."
              />
            ) : (
              <AcadTable head={["Title", "Section", "Due", "Status"]}>
                {homework.slice(0, 12).map((h) => (
                  <tr key={h.id}>
                    <AcadTd className="font-medium text-[#0B1B3B]">{h.title}</AcadTd>
                    <AcadTd>{labelFor(directory.sectionLabels, h.section_id)}</AcadTd>
                    <AcadTd>{formatShortDate(h.due_date)}</AcadTd>
                    <AcadTd><AcadPill tone="ok">{h.status ?? "published"}</AcadPill></AcadTd>
                  </tr>
                ))}
              </AcadTable>
            )}
          </AcadCard>

          <AcadCard
            title="School Academic Activities & Events"
            subtitle="Read-only feed from /api/v1/activities/events and /api/v1/classroom-links"
          >
            {events.length === 0 && links.length === 0 ? (
              <AcadEmpty
                icon={<Calendar className="h-5 w-5" />}
                title="No upcoming academic events or classroom links"
                description="School events and digital classroom links will appear here once published."
              />
            ) : (
              <div className="space-y-4">
                {events.length > 0 ? (
                  <AcadTable head={["Event", "Schedule", "Status"]}>
                    {events.slice(0, 8).map((ev) => (
                      <tr key={ev.id}>
                        <AcadTd className="font-medium text-[#0B1B3B]">{ev.title}</AcadTd>
                        <AcadTd>{formatShortDate(ev.starts_at)}</AcadTd>
                        <AcadTd><AcadPill tone="gold">{ev.status ?? "scheduled"}</AcadPill></AcadTd>
                      </tr>
                    ))}
                  </AcadTable>
                ) : null}
                {links.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-500 uppercase">Digital Classroom Links</p>
                    {links.slice(0, 5).map((l) => (
                      <div key={l.id} className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-2 text-xs">
                        <span className="font-medium text-[#0B1B3B]">{l.title}</span>
                        {l.url ? (
                          <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-[#C89B3C] hover:underline">
                            Open <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            )}
          </AcadCard>
        </div>
      ) : null}

      {/* MODALS */}
      {showFwModal ? (
        <AcadModal title="Create Curriculum Framework" onClose={() => setShowFwModal(false)}>
          <form onSubmit={saveFramework} className="space-y-4">
            <AcadField label="Framework Name *">
              <input className={m5Input} value={fwName} onChange={(e) => setFwName(e.target.value)} required />
            </AcadField>
            <div className="grid gap-3 sm:grid-cols-2">
              <AcadField label="Board Code *" hint="e.g. CBSE, ICSE, UPBOARD">
                <input className={m5Input} value={fwBoard} onChange={(e) => setFwBoard(e.target.value)} required />
              </AcadField>
              <AcadField label="Version Label *">
                <input className={m5Input} value={fwVersion} onChange={(e) => setFwVersion(e.target.value)} required />
              </AcadField>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowFwModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Save Framework</button>
            </div>
          </form>
        </AcadModal>
      ) : null}

      {showChapModal ? (
        <AcadModal title="Add Syllabus Chapter" onClose={() => setShowChapModal(false)}>
          <form onSubmit={saveChapter} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <AcadField label="Chapter No *">
                <input type="number" min={1} max={500} className={m5Input} value={chapNo} onChange={(e) => setChapNo(e.target.value)} required />
              </AcadField>
              <div className="sm:col-span-2">
                <AcadField label="Chapter Title (English) *">
                  <input className={m5Input} value={chapTitle} onChange={(e) => setChapTitle(e.target.value)} required />
                </AcadField>
              </div>
            </div>
            <AcadField label="Chapter Title (Hindi, optional)">
              <input className={m5Input} value={chapTitleHi} onChange={(e) => setChapTitleHi(e.target.value)} />
            </AcadField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowChapModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Add Chapter</button>
            </div>
          </form>
        </AcadModal>
      ) : null}

      {showTopicModal ? (
        <AcadModal title="Add Syllabus Topic" onClose={() => setShowTopicModal(false)}>
          <form onSubmit={saveTopic} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <AcadField label="Topic Code *" hint="e.g. MATH-10-1.1">
                <input className={m5Input} value={topicCode} onChange={(e) => setTopicCode(e.target.value)} required />
              </AcadField>
              <AcadField label="Prerequisite Topic (optional)">
                <select className={m5Input} value={topicPrereq} onChange={(e) => setTopicPrereq(e.target.value)}>
                  <option value="">None</option>
                  {topics.map((t) => (
                    <option key={t.id} value={t.id}>{t.topic_code} · {t.title}</option>
                  ))}
                </select>
              </AcadField>
            </div>
            <AcadField label="Topic Title (English) *">
              <input className={m5Input} value={topicTitle} onChange={(e) => setTopicTitle(e.target.value)} required />
            </AcadField>
            <AcadField label="Topic Title (Hindi, optional)">
              <input className={m5Input} value={topicTitleHi} onChange={(e) => setTopicTitleHi(e.target.value)} />
            </AcadField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowTopicModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Add Topic</button>
            </div>
          </form>
        </AcadModal>
      ) : null}

      {showCompModal ? (
        <AcadModal title="Register Learning Outcome / Competency" onClose={() => setShowCompModal(false)}>
          <form onSubmit={saveCompetency} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <AcadField label="Competency Code *" hint="e.g. LO-MATH-10.1">
                <input className={m5Input} value={compCode} onChange={(e) => setCompCode(e.target.value)} required />
              </AcadField>
              <AcadField label="Domain *">
                <select className={m5Input} value={compDomain} onChange={(e) => setCompDomain(e.target.value as CompetencyDomain)}>
                  <option value="academic">Academic</option>
                  <option value="cognitive">Cognitive</option>
                  <option value="social_emotional">Social-Emotional</option>
                  <option value="physical">Physical</option>
                  <option value="creative_cultural">Creative & Cultural</option>
                </select>
              </AcadField>
            </div>
            <AcadField label="Outcome Title *">
              <input className={m5Input} value={compTitle} onChange={(e) => setCompTitle(e.target.value)} required />
            </AcadField>
            <AcadField label="Bloom's Taxonomy Level *">
              <select className={m5Input} value={compBloom} onChange={(e) => setCompBloom(e.target.value as BloomLevel)}>
                <option value="remember">Remember</option>
                <option value="understand">Understand</option>
                <option value="apply">Apply</option>
                <option value="analyze">Analyze</option>
                <option value="evaluate">Evaluate</option>
                <option value="create">Create</option>
              </select>
            </AcadField>
            <AcadField label="Descriptor Levels (lowest to highest, comma-separated) *">
              <input className={m5Input} value={compLevels} onChange={(e) => setCompLevels(e.target.value)} required />
            </AcadField>
            <AcadField label="Description (optional)">
              <textarea className={`${m5Input} min-h-[72px]`} value={compDesc} onChange={(e) => setCompDesc(e.target.value)} />
            </AcadField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCompModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Save Competency</button>
            </div>
          </form>
        </AcadModal>
      ) : null}

      {showMapModal ? (
        <AcadModal title="Map Assessment to Competency" onClose={() => setShowMapModal(false)}>
          <form onSubmit={saveMapping} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <AcadField label="Source Type *">
                <select className={m5Input} value={mapSourceType} onChange={(e) => setMapSourceType(e.target.value as typeof mapSourceType)}>
                  <option value="exam_schedule">Exam Schedule</option>
                  <option value="homework_assignment">Homework Assignment</option>
                  <option value="quiz">Quiz</option>
                  <option value="class_activity">Class Activity</option>
                </select>
              </AcadField>
              <AcadField label="Source UUID *">
                <input className={m5Input} value={mapSourceId} onChange={(e) => setMapSourceId(e.target.value)} placeholder="UUID of exam/homework" required />
              </AcadField>
            </div>
            <AcadField label="Competency *">
              <select className={m5Input} value={mapCompId} onChange={(e) => setMapCompId(e.target.value)} required>
                <option value="">Select competency…</option>
                {competencies.map((c) => (
                  <option key={c.id} value={c.id}>{c.code} · {c.title}</option>
                ))}
              </select>
            </AcadField>
            <div className="grid gap-3 sm:grid-cols-3">
              <AcadField label="Question Ref">
                <input className={m5Input} value={mapQuestionRef} onChange={(e) => setMapQuestionRef(e.target.value)} />
              </AcadField>
              <AcadField label="Weight (0–10)">
                <input type="number" step="0.1" min="0.1" max="10" className={m5Input} value={mapWeight} onChange={(e) => setMapWeight(e.target.value)} />
              </AcadField>
              <AcadField label="Difficulty">
                <select className={m5Input} value={mapDiff} onChange={(e) => setMapDiff(e.target.value as typeof mapDiff)}>
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </AcadField>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowMapModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Save Mapping</button>
            </div>
          </form>
        </AcadModal>
      ) : null}
    </div>
  );
}
