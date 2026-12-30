"use client";

import { useEffect, useMemo, useState } from "react";
import type { ResultsDirectory } from "../_lib/directory";
import {
  formatResultStatusLabel,
  resultsApi,
  type ReportCardVersion,
} from "../_lib/api";
import {
  EmptyState,
  InlineBanner,
  KpiTile,
  ResultCard,
  StatusBadge,
} from "../_components/ResultsUI";
import { PrintableReportCard } from "../_components/PrintableReportCard";

export function ResultsPortalConsole({ directory }: { directory: ResultsDirectory }) {
  const [selectedStudentId, setSelectedStudentId] = useState(directory.students[0]?.id ?? "");
  const [cards, setCards] = useState<ReportCardVersion[]>([]);
  const [activeCardId, setActiveCardId] = useState("");
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);

  const studentMap = useMemo(
    () => new Map(directory.students.map((s) => [s.id, s])),
    [directory.students],
  );
  const subjectMap = useMemo(
    () => new Map(directory.subjects.map((s) => [s.id, s.name])),
    [directory.subjects],
  );

  useEffect(() => {
    let active = true;
    resultsApi
      .listReportCardVersions({
        student_id: selectedStudentId || undefined,
      })
      .then((res) => {
        if (!active) return;
        const items = res.items ?? [];
        setCards(items);
        setActiveCardId(items[0]?.id ?? "");
      })
      .catch((err: unknown) => {
        if (!active) return;
        setBanner({
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to load student results history.",
        });
      });
    return () => {
      active = false;
    };
  }, [selectedStudentId]);

  const activeCard = useMemo(
    () => cards.find((c) => c.id === activeCardId) ?? cards[0] ?? null,
    [cards, activeCardId],
  );

  const latestPct = activeCard?.result_snapshot_json?.overall_pct ?? null;
  const latestGrade = activeCard?.result_snapshot_json?.overall_grade ?? "—";
  const publishedCount = cards.filter((c) => c.status === "published").length;

  return (
    <div className="space-y-6">
      {banner ? (
        <div className="res-no-print">
          <InlineBanner
            tone={banner.tone}
            message={banner.message}
            onDismiss={() => setBanner(null)}
          />
        </div>
      ) : null}

      {/* Student Selector (Admins / Teachers can preview any student; Parents/Students see scoped wards) */}
      <ResultCard className="res-no-print p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-[240px] flex-1">
            <label htmlFor="portal-student" className="mb-1 block text-xs font-semibold text-slate-600">
              Student Profile (Role-Scoped Results View)
            </label>
            <select
              id="portal-student"
              className="res-select"
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
            >
              <option value="">All Accessible Students</option>
              {directory.students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name}
                  {s.admission_number ? ` · ${s.admission_number}` : ""}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={!activeCard}
            onClick={() => window.print()}
            className="res-btn-gold"
          >
            Download / Print Report Card
          </button>
        </div>
      </ResultCard>

      {/* Personal Academic Progress KPIs */}
      <div className="res-no-print grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiTile
          label="Published Terms"
          value={publishedCount}
          hint={`${cards.length} total report-card version(s)`}
        />
        <KpiTile
          label="Latest Overall %"
          value={latestPct != null ? `${latestPct}%` : "—"}
          hint={activeCard?.academic_snapshot_json?.term_name ?? "Most recent exam"}
          tone="emerald"
        />
        <KpiTile
          label="Latest Grade"
          value={latestGrade}
          hint={
            activeCard?.status === "published"
              ? "Officially published"
              : (activeCard?.status ?? "No record")
          }
          tone="gold"
        />
      </div>

      {/* Examination History Timeline */}
      <ResultCard className="res-no-print p-5">
        <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">
          Examination History & Academic Progression
        </h2>
        {cards.length === 0 ? (
          <EmptyState
            title="No published results yet"
            description="Published term results and downloadable report cards will appear here as soon as the Principal releases them."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {cards.map((c) => {
              const st = formatResultStatusLabel(c.result_snapshot_json?.result_status ?? c.status);
              const isSelected = activeCard?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveCardId(c.id)}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    isSelected
                      ? "border-[#c8a24a] bg-[#c8a24a]/10 shadow-sm"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-[#0f1e3c]">
                        {c.academic_snapshot_json?.term_name ?? "Examination Term"}
                      </div>
                      <div className="text-xs text-slate-500">
                        {c.academic_snapshot_json?.academic_session ?? "Session"} · v
                        {c.version_number ?? 1}
                      </div>
                    </div>
                    <StatusBadge tone={c.status === "revoked" ? "rose" : st.tone}>
                      {c.status === "revoked" ? "Withdrawn" : st.label}
                    </StatusBadge>
                  </div>
                  <div className="mt-3 flex items-baseline justify-between">
                    <span className="text-lg font-extrabold text-[#0f1e3c]">
                      {c.result_snapshot_json?.overall_pct != null
                        ? `${c.result_snapshot_json.overall_pct}%`
                        : "—"}
                    </span>
                    <span className="text-xs font-semibold text-[#9c7216]">
                      Grade {c.result_snapshot_json?.overall_grade ?? "—"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </ResultCard>

      {/* Active Report Card Sheet */}
      {activeCard ? (
        <PrintableReportCard
          card={activeCard}
          studentName={
            studentMap.get(activeCard.student_id)?.full_name ??
            `Student ${activeCard.student_id.slice(0, 8)}`
          }
          admissionNumber={studentMap.get(activeCard.student_id)?.admission_number}
          rollNumber={studentMap.get(activeCard.student_id)?.roll_number}
          fallbackSchoolName={directory.tenantName}
          subjectNameMap={subjectMap}
        />
      ) : null}
    </div>
  );
}
