"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { ResultsDirectory } from "./_lib/directory";
import {
  buildResultsCsv,
  computeClassAnalytics,
  downloadCsv,
  formatResultStatusLabel,
  resultsApi,
  type ResultBatch,
} from "./_lib/api";
import {
  EmptyState,
  GradeDistributionBar,
  InlineBanner,
  KpiTile,
  ResultCard,
  StatusBadge,
} from "./_components/ResultsUI";

export function ResultsOverviewConsole({ directory }: { directory: ResultsDirectory }) {
  const [termFilter, setTermFilter] = useState(directory.terms[0]?.id ?? "");
  const [sectionFilter, setSectionFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [batches, setBatches] = useState<ResultBatch[]>([]);
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);

  const termMap = useMemo(
    () => new Map(directory.terms.map((t) => [t.id, t])),
    [directory.terms],
  );
  const sectionMap = useMemo(
    () => new Map(directory.sections.map((s) => [s.id, s.display_label])),
    [directory.sections],
  );
  const studentMap = useMemo(
    () => new Map(directory.students.map((s) => [s.id, s])),
    [directory.students],
  );

  useEffect(() => {
    let active = true;
    resultsApi
      .listBatches({
        exam_term_id: termFilter || undefined,
        section_id: sectionFilter || undefined,
      })
      .then((res) => {
        if (!active) return;
        setBatches(res.items ?? []);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setBanner({
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to load result batches.",
        });
      });
    return () => {
      active = false;
    };
  }, [termFilter, sectionFilter]);

  const batchIds = useMemo(() => new Set(batches.map((b) => b.id)), [batches]);

  const scopedRecords = useMemo(() => {
    const base =
      batches.length > 0
        ? directory.studentResults.filter((r) => batchIds.has(r.batch_id))
        : directory.studentResults;
    return base.map((r) => ({
      ...r,
      student_name: studentMap.get(r.student_id)?.full_name ?? `Student ${r.student_id.slice(0, 8)}`,
    }));
  }, [batches.length, batchIds, directory.studentResults, studentMap]);

  const analytics = useMemo(() => computeClassAnalytics(scopedRecords), [scopedRecords]);

  const attentionRecords = useMemo(() => {
    return scopedRecords.filter((r) => {
      if (statusFilter === "all") {
        return r.result_status !== "pass" && r.result_status !== "exempt";
      }
      return r.result_status === statusFilter;
    });
  }, [scopedRecords, statusFilter]);

  const publishedBatchCount = batches.filter((b) => b.status === "published").length;
  const pendingApprovalCount = batches.filter(
    (b) => b.status === "in_review" || b.status === "moderation_requested",
  ).length;

  const handleExportMeritCsv = () => {
    if (analytics.meritList.length === 0) return;
    const csv = buildResultsCsv(
      ["Rank", "Student", "Admission No.", "Marks Obtained", "Max Marks", "Percentage", "Grade"],
      analytics.meritList.map((m) => {
        const stu = studentMap.get(m.student_id);
        return [
          m.rank,
          m.student_name ?? m.student_id,
          stu?.admission_number ?? "",
          m.total_obtained ?? "",
          m.total_max ?? "",
          m.overall_pct != null ? `${m.overall_pct}%` : "",
          m.overall_grade ?? "",
        ];
      }),
    );
    downloadCsv("class-merit-list.csv", csv);
  };

  return (
    <div className="space-y-6">
      {banner ? (
        <InlineBanner
          tone={banner.tone}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      ) : null}

      {/* Filter Bar */}
      <ResultCard className="p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ov-term" className="mb-1 block text-xs font-semibold text-slate-600">
                Examination Term
              </label>
              <select
                id="ov-term"
                className="res-select"
                value={termFilter}
                onChange={(e) => setTermFilter(e.target.value)}
              >
                <option value="">All Terms</option>
                {directory.terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.term_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ov-section" className="mb-1 block text-xs font-semibold text-slate-600">
                Class & Section
              </label>
              <select
                id="ov-section"
                className="res-select"
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
              >
                <option value="">All Sections</option>
                {directory.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.display_label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportMeritCsv}
              disabled={analytics.meritList.length === 0}
              className="res-btn-ghost"
            >
              Export Merit List CSV
            </button>
            <Link href="/admin/results/batches" className="res-btn-primary">
              Process / Approve Batches
            </Link>
          </div>
        </div>
      </ResultCard>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <KpiTile
          label="Result Batches"
          value={batches.length}
          hint={`${publishedBatchCount} published · ${pendingApprovalCount} in review`}
        />
        <KpiTile
          label="Students Evaluated"
          value={analytics.total}
          hint={`${analytics.passed} passed`}
          tone="navy"
        />
        <KpiTile
          label="Overall Pass %"
          value={analytics.passPct != null ? `${analytics.passPct}%` : "—"}
          hint={analytics.avgPct != null ? `Class avg: ${analytics.avgPct}%` : "No scores yet"}
          tone={
            analytics.passPct == null
              ? "navy"
              : analytics.passPct >= 80
                ? "emerald"
                : "amber"
          }
        />
        <KpiTile
          label="Highest Score"
          value={analytics.highestPct != null ? `${analytics.highestPct}%` : "—"}
          hint={analytics.meritList[0]?.student_name ?? "Top performer"}
          tone="gold"
        />
        <KpiTile
          label="Compartment / Fail"
          value={analytics.compartment + analytics.failed}
          hint={`${analytics.compartment} compartment · ${analytics.incompleteOrWithheld} withheld/inc`}
          tone={analytics.compartment + analytics.failed > 0 ? "rose" : "emerald"}
        />
      </div>

      {/* Grade Distribution + Batch Overview */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ResultCard className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#0f1e3c]">Grade Distribution</h2>
              <p className="text-xs text-slate-600">
                Overall grade breakdown across filtered result records
              </p>
            </div>
            <StatusBadge tone="gold">{analytics.total} students</StatusBadge>
          </div>
          <GradeDistributionBar items={analytics.gradeDistribution} />
        </ResultCard>

        <ResultCard className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#0f1e3c]">Class-wise Result Batches</h2>
              <p className="text-xs text-slate-600">
                Current processing, approval, and publication pipeline
              </p>
            </div>
            <Link
              href="/admin/results/batches"
              className="text-xs font-semibold text-[#0f1e3c] underline underline-offset-4 hover:text-[#9c7216]"
            >
              Manage all →
            </Link>
          </div>
          {batches.length === 0 ? (
            <EmptyState
              title="No result batches yet"
              description="Ingest verified M9 marks handoffs and create a result batch in Processing & Approvals."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="res-table">
                <thead>
                  <tr>
                    <th>Term</th>
                    <th>Section</th>
                    <th>Ver.</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.slice(0, 8).map((b) => (
                    <tr key={b.id}>
                      <td className="font-medium text-[#0f1e3c]">
                        {termMap.get(b.exam_term_id)?.name ?? b.exam_term_id.slice(0, 8)}
                      </td>
                      <td className="text-xs text-slate-600">
                        {sectionMap.get(b.section_id) ?? b.section_id.slice(0, 8)}
                      </td>
                      <td className="font-mono text-xs text-slate-600">v{b.batch_version}</td>
                      <td>
                        <StatusBadge
                          tone={
                            b.status === "published"
                              ? "emerald"
                              : b.status === "approved"
                                ? "sky"
                                : b.status === "rejected"
                                  ? "rose"
                                  : "amber"
                          }
                        >
                          {b.status.replace(/_/g, " ")}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ResultCard>
      </div>

      {/* Class Merit List + Compartment / Fail / Withheld Tracker */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ResultCard className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#0f1e3c]">Class Ranks & Merit List</h2>
              <p className="text-xs text-slate-600">
                Top performers ranked by verified overall percentage (tie-aware)
              </p>
            </div>
            <StatusBadge tone="emerald">Top {Math.min(analytics.meritList.length, 15)}</StatusBadge>
          </div>
          {analytics.meritList.length === 0 ? (
            <EmptyState
              title="No ranked students yet"
              description="Once a result batch is calculated, merit ranks will appear here automatically."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="res-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Student</th>
                    <th>Score</th>
                    <th>%</th>
                    <th>Grade</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.meritList.slice(0, 15).map((m) => (
                    <tr key={m.student_id}>
                      <td className="font-extrabold text-[#9c7216]">#{m.rank}</td>
                      <td className="font-semibold text-[#0f1e3c]">{m.student_name}</td>
                      <td className="text-xs text-slate-600">
                        {m.total_obtained ?? "—"} / {m.total_max ?? "—"}
                      </td>
                      <td className="font-bold text-emerald-700">{m.overall_pct}%</td>
                      <td>
                        <StatusBadge tone="gold">{m.overall_grade ?? "—"}</StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ResultCard>

        <ResultCard className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0f1e3c]">
                Compartment, Failed & Withheld Tracking
              </h2>
              <p className="text-xs text-slate-600">
                Students requiring moderation, re-evaluation, or compartment exams
              </p>
            </div>
            <select
              aria-label="Filter attention status"
              className="res-select !w-auto !py-1.5 text-xs"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Non-Pass</option>
              <option value="compartment">Compartment</option>
              <option value="fail">Fail</option>
              <option value="withheld">Withheld</option>
              <option value="incomplete">Incomplete</option>
            </select>
          </div>
          {attentionRecords.length === 0 ? (
            <EmptyState
              title="No students flagged in this category"
              description="All evaluated students in the current filter are passing or no records exist yet."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="res-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Overall %</th>
                    <th>Status</th>
                    <th>Eligibility</th>
                  </tr>
                </thead>
                <tbody>
                  {attentionRecords.slice(0, 15).map((r) => {
                    const st = formatResultStatusLabel(r.result_status);
                    return (
                      <tr key={r.id}>
                        <td className="font-semibold text-[#0f1e3c]">{r.student_name}</td>
                        <td className="text-xs text-slate-700">
                          {r.overall_pct != null ? `${r.overall_pct}%` : "—"}
                        </td>
                        <td>
                          <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                        </td>
                        <td className="text-xs text-slate-600">
                          {r.eligibility_status ?? "standard"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </ResultCard>
      </div>
    </div>
  );
}
