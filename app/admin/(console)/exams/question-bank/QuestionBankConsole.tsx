"use client";

import { useEffect, useMemo, useState } from "react";
import type { ExamDirectory } from "../_lib/directory";
import {
  examsApi,
  generateIdempotencyKey,
  type BloomLevel,
  type QuestionBankItem,
  type QuestionDifficulty,
  type QuestionType,
} from "../_lib/api";
import {
  EmptyState,
  ExamCard,
  InlineBanner,
  ModalDialog,
  StatusBadge,
} from "../_components/ExamsUI";
import { buildQuestionAnswer } from "../_lib/answer";
import { buildBlueprintConfig } from "../_lib/blueprint";

export function QuestionBankConsole({ directory }: { directory: ExamDirectory }) {
  const [subjectFilter, setSubjectFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [difficultyFilter, setDifficultyFilter] = useState("");
  const [searchText, setSearchText] = useState("");
  const [questions, setQuestions] = useState<QuestionBankItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create Question Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [qClassId, setQClassId] = useState(directory.classes[0]?.id ?? "");
  const [qSubjectId, setQSubjectId] = useState(directory.subjects[0]?.id ?? "");
  const [qType, setQType] = useState<QuestionType>("mcq");
  const [qText, setQText] = useState("");
  const [qOptionA, setQOptionA] = useState("");
  const [qOptionB, setQOptionB] = useState("");
  const [qOptionC, setQOptionC] = useState("");
  const [qOptionD, setQOptionD] = useState("");
  const [qCorrectKey, setQCorrectKey] = useState("A");
  const [qAnswerText, setQAnswerText] = useState("");
  const [qMarks, setQMarks] = useState(2);
  const [qDifficulty, setQDifficulty] = useState<QuestionDifficulty>("medium");
  const [qBloom, setQBloom] = useState<BloomLevel>("understand");
  const [saving, setSaving] = useState(false);

  // Blueprint & Paper quick generator
  const [bpCode, setBpCode] = useState("");
  const [bpName, setBpName] = useState("");
  const [paperScheduleId, setPaperScheduleId] = useState("");
  const [paperBlueprintVersionId, setPaperBlueprintVersionId] = useState("");
  const [paperSets, setPaperSets] = useState(2);
  const [bpType, setBpType] = useState<QuestionType>("mcq");
  const [bpCount, setBpCount] = useState(10);
  const [bpMarks, setBpMarks] = useState(1);
  const [bpDuration, setBpDuration] = useState(60);
  const [bpClassId, setBpClassId] = useState(directory.classes[0]?.id ?? "");
  const [bpSubjectId, setBpSubjectId] = useState(directory.subjects[0]?.id ?? "");
  const [bpStage, setBpStage] = useState<"none" | "draft" | "submitted" | "approved">("none");
  const [scheduleOptions, setScheduleOptions] = useState<{ id: string; label: string }[]>([]);

  useEffect(() => {
    if (!directory.canManage) return;
    let live = true;
    (async () => {
      try {
        const terms = await examsApi.listTerms();
        const out: { id: string; label: string }[] = [];
        for (const t of terms.items) {
          const sch = await examsApi.listSchedules(t.id);
          for (const x of sch.items) {
            const subj = directory.subjects.find((y) => y.id === x.subject_id)?.name ?? "Subject";
            const cls = directory.classes.find((y) => y.id === x.class_id)?.name ?? "Class";
            out.push({ id: x.id, label: `${t.name} · ${cls} · ${subj}${x.exam_date ? ` · ${x.exam_date}` : ""}` });
          }
        }
        if (live) setScheduleOptions(out);
      } catch {
        if (live) setScheduleOptions([]);
      }
    })();
    return () => {
      live = false;
    };
  }, [directory.canManage, directory.subjects, directory.classes]);

  const subjectMap = useMemo(
    () => new Map(directory.subjects.map((s) => [s.id, s.name])),
    [directory.subjects],
  );
  const classMap = useMemo(
    () => new Map(directory.classes.map((c) => [c.id, c.name])),
    [directory.classes],
  );

  useEffect(() => {
    let active = true;
    examsApi
      .searchQuestions({
        subject_id: subjectFilter || undefined,
        class_id: classFilter || undefined,
        difficulty: difficultyFilter || undefined,
        text: searchText.trim() || undefined,
      })
      .then((res) => {
        if (!active) return;
        const arr = Array.isArray(res)
          ? (res as QuestionBankItem[])
          : Array.isArray((res as { items?: unknown }).items)
            ? ((res as { items: QuestionBankItem[] }).items)
            : [];
        setQuestions(arr);
        setError(null);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Failed to load question bank.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [subjectFilter, classFilter, difficultyFilter, searchText]);

  async function handleCreateQuestion(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if ((qType === "mcq" || qType === "msq") && [qOptionA, qOptionB, qOptionC, qOptionD].some((o) => o.trim() === "")) {
        setError("Fill in all four answer options (A to D).");
        return;
      }
      const options =
        qType === "mcq" || qType === "msq"
          ? [
              { key: "A", text: qOptionA.trim() },
              { key: "B", text: qOptionB.trim() },
              { key: "C", text: qOptionC.trim() },
              { key: "D", text: qOptionD.trim() },
            ]
          : null;
      const built = buildQuestionAnswer(qType, qCorrectKey, qAnswerText);
      if (!built.ok) {
        setError(built.error);
        return;
      }
      const answer = built.answer;

      await examsApi.createQuestion({
        subject_id: qSubjectId,
        class_id: qClassId,
        question_type: qType,
        body: { text: qText.trim() },
        options,
        answer,
        marks: qMarks,
        difficulty: qDifficulty,
        bloom_level: qBloom,
      });
      setModalOpen(false);
      setQText("");
      setNotice("Versioned question created in draft status.");
      const res = await examsApi.searchQuestions({});
      const arr = Array.isArray(res)
        ? (res as QuestionBankItem[])
        : Array.isArray((res as { items?: unknown }).items)
          ? ((res as { items: QuestionBankItem[] }).items)
          : [];
      setQuestions(arr);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create question.");
    } finally {
      setSaving(false);
    }
  }

  async function handleVersionAction(versionId: string, action: "submit" | "approve") {
    setError(null);
    setNotice(null);
    try {
      if (action === "submit") {
        await examsApi.submitQuestionVersion(versionId);
        setNotice("Question version submitted for review.");
      } else {
        await examsApi.decideQuestionVersion(versionId, {
          decision: "approve",
          note: "Approved via M9 Question Bank console",
        });
        setNotice("Question version approved for paper generation.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Question lifecycle action failed.");
    }
  }

  async function handleCreateBlueprint(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const built = buildBlueprintConfig({ questionType: bpType, count: bpCount, marksEach: bpMarks, durationMinutes: bpDuration });
      if (!built.ok) {
        setError(built.error);
        return;
      }
      const res = await examsApi.createBlueprint({
        code: bpCode.trim(),
        name: bpName.trim(),
        subject_id: bpSubjectId,
        class_id: bpClassId,
        config: built.config,
      });
      const verId = typeof res.version_id === "string" ? res.version_id : "";
      setPaperBlueprintVersionId(verId);
      setBpStage(verId ? "draft" : "none");
      setBpCode("");
      setBpName("");
      setNotice(`Blueprint saved as a draft (${built.totalMarks} marks). Submit it for approval below, then approve it to generate papers.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create blueprint.");
    } finally {
      setSaving(false);
    }
  }

  async function advanceBlueprint(step: "submit" | "approve") {
    if (!paperBlueprintVersionId) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (step === "submit") {
        const res = await examsApi.submitBlueprintVersion(paperBlueprintVersionId);
        if (res.errors && res.errors.length > 0) {
          setError(`The blueprint needs fixing: ${res.errors.map((x) => x.message).join("; ")}`);
          return;
        }
        setBpStage("submitted");
        setNotice("Blueprint submitted. A different approver must approve it: the person who wrote a blueprint cannot approve it.");
      } else {
        await examsApi.decideBlueprintVersion(paperBlueprintVersionId, { decision: "approve", note: "Approved from the question bank" });
        setBpStage("approved");
        setNotice("Blueprint approved. You can generate papers from it now.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the blueprint.");
    } finally {
      setSaving(false);
    }
  }

  async function handleGeneratePaper(e: React.FormEvent) {
    e.preventDefault();
    if (!paperScheduleId.trim() || !paperBlueprintVersionId.trim()) return;
    if (bpStage !== "approved") {
      setError("Approve the blueprint first, then generate the papers.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await examsApi.generatePaper({
        schedule_id: paperScheduleId.trim(),
        blueprint_version_id: paperBlueprintVersionId.trim(),
        sets: paperSets,
        idempotency_key: generateIdempotencyKey("paper"),
      });
      setNotice(`Deterministic exam paper generated (${paperSets} set${paperSets === 1 ? "" : "s"}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate exam paper.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="ex-hero">
        <div className="ex-hero-inner">
          <div>
            <div className="ex-eyebrow">Versioned Bank · Blueprints · Deterministic Paper Builder</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Question Bank &amp; Paper Generation
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-200">
              Author Bloom-tagged questions, manage review and approval workflows, configure exam
              blueprints, and generate multi-set question papers.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="ex-btn ex-btn-gold ex-no-print"
          >
            + Add Question
          </button>
        </div>
      </header>

      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <InlineBanner tone="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      {/* Filter Bar */}
      <ExamCard className="p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Class
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="ex-select"
            >
              <option value="">All Classes</option>
              {directory.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Subject
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="ex-select"
            >
              <option value="">All Subjects</option>
              {directory.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Difficulty
            <select
              value={difficultyFilter}
              onChange={(e) => setDifficultyFilter(e.target.value)}
              className="ex-select"
            >
              <option value="">All Levels</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Search Text
            <input
              type="search"
              placeholder="Keyword in question stem…"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="ex-input"
            />
          </label>
        </div>
      </ExamCard>

      {/* Question Bank List */}
      <ExamCard className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#0f1e3c]">
            Question Bank ({questions.length})
          </h2>
        </div>

        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">Searching question bank…</p>
        ) : questions.length === 0 ? (
          <EmptyState
            title="No questions matched"
            description="Author questions tagged with difficulty, Bloom taxonomy level, and marks to populate blueprints."
            action={
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="ex-btn ex-btn-primary"
              >
                Create First Question
              </button>
            }
          />
        ) : (
          <div className="flex flex-col gap-3">
            {questions.map((q, idx) => {
              const vid = q.version_id || q.current_version_id || "";
              const stem = q.body?.text || q.text || "Question stem";
              return (
                <div
                  key={q.id || q.question_id || idx}
                  className="rounded-xl border border-slate-200 bg-white/90 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge tone="navy">{q.question_type || "item"}</StatusBadge>
                      {q.difficulty ? (
                        <StatusBadge
                          tone={
                            q.difficulty === "hard"
                              ? "rose"
                              : q.difficulty === "medium"
                                ? "amber"
                                : "emerald"
                          }
                        >
                          {q.difficulty}
                        </StatusBadge>
                      ) : null}
                      {q.bloom_level ? <StatusBadge tone="sky">{q.bloom_level}</StatusBadge> : null}
                      {q.marks != null ? <StatusBadge tone="gold">{q.marks}m</StatusBadge> : null}
                      {q.status ? <StatusBadge tone="slate">{q.status}</StatusBadge> : null}
                    </div>
                    {vid ? (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleVersionAction(vid, "submit")}
                          className="ex-btn ex-btn-secondary py-1 text-xs"
                        >
                          Submit
                        </button>
                        {directory.canManage ? (
                          <button
                            type="button"
                            onClick={() => void handleVersionAction(vid, "approve")}
                            className="ex-btn ex-btn-primary py-1 text-xs"
                          >
                            Approve
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  <p className="mt-2 text-sm text-[#0f1e3c]">{stem}</p>
                  <div className="mt-1.5 text-xs text-slate-500">
                    {q.class_id ? classMap.get(q.class_id) : ""}{" "}
                    {q.subject_id ? `· ${subjectMap.get(q.subject_id)}` : ""}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </ExamCard>

      {/* Blueprint & Paper Generator */}
      {directory.canManage ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <ExamCard className="p-5">
            <h2 className="text-base font-bold text-[#0f1e3c]">Create Paper Blueprint</h2>
            <form onSubmit={handleCreateBlueprint} className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Blueprint Code
                <input
                  type="text"
                  required
                  placeholder="e.g. BP-MATH-10"
                  value={bpCode}
                  onChange={(e) => setBpCode(e.target.value)}
                  className="ex-input"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Blueprint Name
                <input
                  type="text"
                  required
                  placeholder="e.g. Class 10 Standard Blueprint"
                  value={bpName}
                  onChange={(e) => setBpName(e.target.value)}
                  className="ex-input"
                />
              </label>
              <label htmlFor="bp-class" className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Class
                <select id="bp-class" value={bpClassId} onChange={(e) => setBpClassId(e.target.value)} className="ex-input">
                  {directory.classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
              <label htmlFor="bp-subject" className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Subject
                <select id="bp-subject" value={bpSubjectId} onChange={(e) => setBpSubjectId(e.target.value)} className="ex-input">
                  {directory.subjects.map((x) => (
                    <option key={x.id} value={x.id}>{x.name}</option>
                  ))}
                </select>
              </label>
              <label htmlFor="bp-type" className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Question type
                <select id="bp-type" value={bpType} onChange={(e) => setBpType(e.target.value as QuestionType)} className="ex-input">
                  <option value="mcq">Multiple choice</option>
                  <option value="msq">Multiple select</option>
                  <option value="true_false">True / False</option>
                  <option value="numerical">Numerical</option>
                  <option value="short_answer">Short answer</option>
                  <option value="long_answer">Long answer</option>
                </select>
              </label>
              <label htmlFor="bp-count" className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Number of questions
                <input id="bp-count" type="number" min={1} max={100} step={1} value={bpCount} onChange={(e) => setBpCount(Number(e.target.value))} className="ex-input" />
              </label>
              <label htmlFor="bp-marks" className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Marks for each question
                <input id="bp-marks" type="number" min={0.5} max={100} step={0.5} value={bpMarks} onChange={(e) => setBpMarks(Number(e.target.value))} className="ex-input" />
              </label>
              <label htmlFor="bp-duration" className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Duration (minutes)
                <input id="bp-duration" type="number" min={1} max={480} step={1} value={bpDuration} onChange={(e) => setBpDuration(Number(e.target.value))} className="ex-input" />
              </label>
              <div className="sm:col-span-2 text-xs text-slate-600">
                Paper total: {Math.round(bpCount * bpMarks * 100) / 100} marks
              </div>
              <div className="sm:col-span-2">
                <button type="submit" disabled={saving} className="ex-btn ex-btn-primary">
                  Save Blueprint Draft
                </button>
              </div>
            </form>
            {bpStage !== "none" ? (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 text-xs text-slate-700">
                <span className="font-semibold">Latest blueprint:</span>
                <span>{bpStage === "draft" ? "draft" : bpStage === "submitted" ? "waiting for a different approver" : "approved"}</span>
                {bpStage === "draft" ? (
                  <button type="button" disabled={saving} onClick={() => advanceBlueprint("submit")} className="ex-btn ex-btn-primary">
                    Submit for approval
                  </button>
                ) : null}
                {bpStage === "submitted" ? (
                  <button type="button" disabled={saving} onClick={() => advanceBlueprint("approve")} className="ex-btn ex-btn-gold">
                    Approve blueprint
                  </button>
                ) : null}
              </div>
            ) : null}
          </ExamCard>

          <ExamCard className="p-5">
            <h2 className="text-base font-bold text-[#0f1e3c]">Deterministic Paper Generator</h2>
            <form onSubmit={handleGeneratePaper} className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Exam schedule
                <select
                  required
                  value={paperScheduleId}
                  onChange={(e) => setPaperScheduleId(e.target.value)}
                  className="ex-input"
                >
                  <option value="">{scheduleOptions.length === 0 ? "No exam schedules yet" : "Choose a schedule"}</option>
                  {scheduleOptions.map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Blueprint
                <input
                  type="text"
                  readOnly
                  required
                  placeholder="Save and approve a blueprint first"
                  value={bpStage === "approved" ? "Approved blueprint ready" : paperBlueprintVersionId ? "Approve the blueprint to use it" : ""}
                  className="ex-input"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Number of Sets (1–6)
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={paperSets}
                  onChange={(e) => setPaperSets(Number(e.target.value) || 1)}
                  className="ex-input"
                />
              </label>
              <div className="flex items-end">
                <button type="submit" disabled={saving} className="ex-btn ex-btn-gold w-full">
                  Generate Sets
                </button>
              </div>
            </form>
          </ExamCard>
        </div>
      ) : null}

      {/* Create Question Modal */}
      <ModalDialog
        open={modalOpen}
        title="Add Question to Bank"
        subtitle="Questions start in draft and follow submit → review → approve before paper assembly."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleCreateQuestion} className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Class
              <select
                value={qClassId}
                onChange={(e) => setQClassId(e.target.value)}
                className="ex-select"
              >
                {directory.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Subject
              <select
                value={qSubjectId}
                onChange={(e) => setQSubjectId(e.target.value)}
                className="ex-select"
              >
                {directory.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Question Type
              <select
                value={qType}
                onChange={(e) => setQType(e.target.value as QuestionType)}
                className="ex-select"
              >
                <option value="mcq">Multiple Choice (MCQ)</option>
                <option value="msq">Multi-Select (MSQ)</option>
                <option value="true_false">True / False</option>
                <option value="short_answer">Short Answer</option>
                <option value="long_answer">Long Answer</option>
                <option value="numerical">Numerical</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Marks
              <input
                type="number"
                min={0.5}
                max={100}
                step={0.5}
                value={qMarks}
                onChange={(e) => setQMarks(Number(e.target.value) || 1)}
                className="ex-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Difficulty
              <select
                value={qDifficulty}
                onChange={(e) => setQDifficulty(e.target.value as QuestionDifficulty)}
                className="ex-select"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Bloom Level
              <select
                value={qBloom}
                onChange={(e) => setQBloom(e.target.value as BloomLevel)}
                className="ex-select"
              >
                <option value="remember">Remember</option>
                <option value="understand">Understand</option>
                <option value="apply">Apply</option>
                <option value="analyze">Analyze</option>
                <option value="evaluate">Evaluate</option>
                <option value="create">Create</option>
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Question Text
            <textarea
              required
              rows={3}
              value={qText}
              onChange={(e) => setQText(e.target.value)}
              placeholder="Write the question stem…"
              className="ex-textarea"
            />
          </label>

          {qType === "mcq" || qType === "msq" ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                placeholder="Option A"
                aria-label="Option A"
                value={qOptionA}
                onChange={(e) => setQOptionA(e.target.value)}
                className="ex-input"
              />
              <input
                type="text"
                placeholder="Option B"
                aria-label="Option B"
                value={qOptionB}
                onChange={(e) => setQOptionB(e.target.value)}
                className="ex-input"
              />
              <input
                type="text"
                placeholder="Option C"
                aria-label="Option C"
                value={qOptionC}
                onChange={(e) => setQOptionC(e.target.value)}
                className="ex-input"
              />
              <input
                type="text"
                placeholder="Option D"
                aria-label="Option D"
                value={qOptionD}
                onChange={(e) => setQOptionD(e.target.value)}
                className="ex-input"
              />
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
                Correct Option Key
                <select
                  value={qCorrectKey}
                  onChange={(e) => setQCorrectKey(e.target.value)}
                  className="ex-select"
                >
                  <option value="A">A</option>
                  <option value="B">B</option>
                  <option value="C">C</option>
                  <option value="D">D</option>
                </select>
              </label>
            </div>
          ) : (
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Model Answer / Key
              <input
                type="text"
                placeholder={qType === "numerical" ? "A number, for example 56" : qType === "short_answer" ? "Accepted answer (use | between several)" : "Model answer for the marker"}
                value={qAnswerText}
                onChange={(e) => setQAnswerText(e.target.value)}
                className="ex-input"
              />
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="ex-btn ex-btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving || !qText.trim()} className="ex-btn ex-btn-primary">
              {saving ? "Saving…" : "Save Question"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
