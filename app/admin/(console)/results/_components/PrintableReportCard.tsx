"use client";

import type { ReportCardVersion } from "../_lib/api";
import { formatResultStatusLabel } from "../_lib/api";
import { StatusBadge } from "./ResultsUI";

export function PrintableReportCard({
  card,
  studentName,
  admissionNumber,
  rollNumber,
  fallbackSchoolName,
  subjectNameMap,
}: {
  card: ReportCardVersion;
  studentName: string;
  admissionNumber?: string | null;
  rollNumber?: string | null;
  fallbackSchoolName: string;
  subjectNameMap: ReadonlyMap<string, string>;
}) {
  const schoolName = card.school_snapshot_json?.name || fallbackSchoolName;
  const board = card.school_snapshot_json?.board || "Affiliated Senior Secondary School";
  const academic = card.academic_snapshot_json;
  const result = card.result_snapshot_json;
  const attendance = card.attendance_snapshot_json;
  const subjects = result?.subjects ?? [];
  const statusMeta = formatResultStatusLabel(result?.result_status ?? card.status);

  return (
    <article className="res-report-sheet">
      <div className="res-report-sheet-inner space-y-5">
        {/* School Crest & Title */}
        <header className="border-b-2 border-[#0f1e3c] pb-4 text-center">
          <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#c8a24a] bg-[#0f1e3c] text-sm font-black tracking-wider text-[#f3dca0]">
            {schoolName.slice(0, 2).toUpperCase()}
          </div>
          <h2 className="text-xl font-extrabold uppercase tracking-wide text-[#0f1e3c]">
            {schoolName}
          </h2>
          <p className="text-xs font-medium uppercase tracking-widest text-slate-600">{board}</p>
          <div className="mt-2 inline-flex items-center gap-2 rounded-full border border-[#c8a24a]/50 bg-[#c8a24a]/10 px-4 py-1 text-xs font-bold uppercase tracking-wider text-[#0f1e3c]">
            <span>Progress Report Card</span>
            {academic?.academic_session ? <span>· {academic.academic_session}</span> : null}
          </div>
        </header>

        {/* Revoked Watermark Banner if applicable */}
        {card.status === "revoked" ? (
          <div className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-2.5 text-center text-xs font-bold uppercase tracking-wider text-rose-800">
            REVOKED / WITHDRAWN VERSION — {card.revocation_reason || "Superseded by official office"}
          </div>
        ) : null}

        {/* Student & Term Metadata Grid */}
        <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs sm:grid-cols-3">
          <div>
            <span className="block text-[10px] font-semibold uppercase text-slate-500">
              Student Name
            </span>
            <strong className="text-sm text-[#0f1e3c]">{studentName}</strong>
          </div>
          <div>
            <span className="block text-[10px] font-semibold uppercase text-slate-500">
              Class & Section
            </span>
            <strong className="text-[#0f1e3c]">
              {academic?.class_name ?? "Class"} {academic?.section_name ? `— ${academic.section_name}` : ""}
            </strong>
          </div>
          <div>
            <span className="block text-[10px] font-semibold uppercase text-slate-500">
              Examination Term
            </span>
            <strong className="text-[#0f1e3c]">
              {academic?.term_name ?? "Examination Term"}
              {academic?.term_code ? ` (${academic.term_code})` : ""}
            </strong>
          </div>
          <div>
            <span className="block text-[10px] font-semibold uppercase text-slate-500">
              Admission No.
            </span>
            <span className="font-mono font-semibold text-slate-800">
              {admissionNumber || "—"}
            </span>
          </div>
          <div>
            <span className="block text-[10px] font-semibold uppercase text-slate-500">
              Roll Number
            </span>
            <span className="font-mono font-semibold text-slate-800">{rollNumber || "—"}</span>
          </div>
          <div>
            <span className="block text-[10px] font-semibold uppercase text-slate-500">
              Version & Authority
            </span>
            <span className="font-mono font-semibold text-slate-800">
              v{card.version_number ?? 1} · {card.authority_source === "legacy_026" ? "Legacy" : "M10 Official"}
            </span>
          </div>
        </div>

        {/* Scholastic Performance Table */}
        <div className="overflow-x-auto">
          <table className="res-table border border-slate-200">
            <thead>
              <tr>
                <th>Subject</th>
                <th>Theory</th>
                <th>Internal</th>
                <th>Obtained</th>
                <th>Max</th>
                <th>%</th>
                <th>Grade</th>
              </tr>
            </thead>
            <tbody>
              {subjects.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-xs text-slate-500">
                    Subject-wise scholastic rows not present in this snapshot.
                  </td>
                </tr>
              ) : (
                subjects.map((sub, idx) => (
                  <tr key={sub.subject_id ?? idx}>
                    <td className="font-semibold text-[#0f1e3c]">
                      {sub.subject_name ||
                        (sub.subject_id ? subjectNameMap.get(sub.subject_id) : undefined) ||
                        `Subject ${idx + 1}`}
                    </td>
                    <td>{sub.theory_marks ?? "—"}</td>
                    <td>{sub.internal_marks ?? "—"}</td>
                    <td className="font-bold text-[#0f1e3c]">{sub.total_obtained ?? "—"}</td>
                    <td>{sub.total_max ?? "—"}</td>
                    <td>{sub.percentage != null ? `${sub.percentage}%` : "—"}</td>
                    <td>
                      <StatusBadge tone="gold">{sub.grade ?? "—"}</StatusBadge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Overall Summary + M8 Attendance */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-[#0f1e3c]/15 bg-[#0f1e3c]/[0.03] p-3.5 text-xs">
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#0f1e3c]">
              Overall Scholastic Summary
            </h3>
            <div className="grid grid-cols-2 gap-y-1.5">
              <span className="text-slate-600">Grand Total:</span>
              <strong className="text-right text-[#0f1e3c]">
                {result?.total_obtained ?? "—"} / {result?.total_max ?? "—"}
              </strong>
              <span className="text-slate-600">Overall Percentage:</span>
              <strong className="text-right text-[#0f1e3c]">
                {result?.overall_pct != null ? `${result.overall_pct}%` : "—"}
              </strong>
              <span className="text-slate-600">Overall Grade / GPA:</span>
              <strong className="text-right text-[#9c7216]">
                {result?.overall_grade ?? "—"}
                {result?.gpa != null ? ` (${result.gpa} GPA)` : ""}
              </strong>
              <span className="text-slate-600">Final Result:</span>
              <div className="text-right">
                <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#0f1e3c]">
              Attendance & Eligibility (M8)
            </h3>
            <div className="grid grid-cols-2 gap-y-1.5">
              <span className="text-slate-600">Days Present:</span>
              <strong className="text-right text-[#0f1e3c]">
                {attendance?.present_days ?? "—"} / {attendance?.total_days ?? "—"}
              </strong>
              <span className="text-slate-600">Attendance %:</span>
              <strong className="text-right text-[#0f1e3c]">
                {attendance?.percentage != null ? `${attendance.percentage}%` : "—"}
              </strong>
              <span className="text-slate-600">Eligibility Status:</span>
              <strong className="text-right capitalize text-[#0f1e3c]">
                {result?.eligibility_status ?? "Eligible"}
              </strong>
              <span className="text-slate-600">Document Vault (M25):</span>
              <span className="text-right font-mono text-[11px] text-slate-600">
                {card.document_handoff_status ?? "print_ready"}
              </span>
            </div>
          </div>
        </div>

        {/* Remarks */}
        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 p-3">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Class Teacher&apos;s Remarks
            </span>
            <p className="mt-1 text-slate-800">
              {card.teacher_remarks || "Consistent effort throughout the term."}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Principal&apos;s Remarks
            </span>
            <p className="mt-1 text-slate-800">
              {card.principal_remarks || "Best wishes for continued academic excellence."}
            </p>
          </div>
        </div>

        {/* Official Signature Lines */}
        <div className="grid grid-cols-3 gap-6 pt-8 text-center text-[11px] font-semibold text-slate-700">
          <div className="border-t border-slate-400 pt-1.5">Class Teacher</div>
          <div className="border-t border-slate-400 pt-1.5">Controller of Examinations</div>
          <div className="border-t border-slate-400 pt-1.5">Principal</div>
        </div>

        {/* Tamper-Evident Verification Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 font-mono text-[10px] text-slate-500">
          <span>Verification Code: {card.verification_code || "UNASSIGNED"}</span>
          <span>
            SHA-256: {card.payload_sha256 ? `${card.payload_sha256.slice(0, 20)}…` : "N/A"}
          </span>
          <span>
            Published: {card.published_at ? card.published_at.slice(0, 10) : "Unpublished"}
          </span>
        </footer>
      </div>
    </article>
  );
}
