"use client";

import { formatIstDate, formatPct } from "@/lib/portal/format";
import { DocumentMetaGrid } from "./DocumentMetaGrid";
import { DocumentTitle } from "./DocumentTitle";
import { PrintDocumentShell } from "./PrintDocumentShell";
import styles from "./PrintDocumentShell.module.css";
import { PrintTable, type PrintTableColumn } from "./PrintTable";
import { SchoolLetterhead } from "./SchoolLetterhead";
import { SignatureBlock } from "./SignatureBlock";
import { StudentInfoPanel } from "./StudentInfoPanel";
import { VerificationBlock } from "./VerificationBlock";
import type {
  DocumentSignature,
  MetaFieldItem,
  ReportCardData,
  ReportCardResultStatus,
  ReportCardSubjectRow,
} from "./types";

export interface ReportCardTemplateProps {
  data: ReportCardData;
  standalone?: boolean;
  className?: string;
}

const RESULT_BADGE: Record<ReportCardResultStatus, { label: string; cls: string }> = {
  pass: { label: "Pass", cls: "border-[#15803D]/30 bg-[#DDF1E8] text-[#14283F]" },
  promoted: { label: "Promoted", cls: "border-[#15803D]/30 bg-[#DDF1E8] text-[#14283F]" },
  compartment: { label: "Compartment", cls: "border-[#CBD5E1] bg-[#FFF2CC] text-[#14283F]" },
  needs_improvement: {
    label: "Needs Improvement",
    cls: "border-[#CBD5E1] bg-[#FFF2CC] text-[#14283F]",
  },
  withheld: { label: "Withheld", cls: "border-[#ED7775]/40 bg-[#FCE9E8] text-[#9A3412]" },
};

/**
 * Academic Report Card A4 template blending crisp WellCare blue-and-white structure
 * with subtle pastel scholastic/co-scholastic accents and multi-page subject table flow.
 */
export function ReportCardTemplate({
  data,
  standalone = true,
  className = "",
}: ReportCardTemplateProps) {
  const resultMeta = data.overall.resultStatus
    ? RESULT_BADGE[data.overall.resultStatus]
    : null;

  const extraProfileMeta: MetaFieldItem[] = [];
  if (data.attendance?.workingDays != null && data.attendance?.daysPresent != null) {
    extraProfileMeta.push({
      label: "Attendance",
      value: `${data.attendance.daysPresent} / ${data.attendance.workingDays} days`,
    });
  } else if (data.attendance?.attendancePct != null) {
    extraProfileMeta.push({
      label: "Attendance",
      value: formatPct(data.attendance.attendancePct),
    });
  }
  if (data.publishedAtIso) {
    extraProfileMeta.push({
      label: "Published On",
      value: formatIstDate(data.publishedAtIso),
    });
  }

  const hasMaxMarks = data.subjects.some((s) => s.maxMarks !== null && s.maxMarks !== undefined);
  const hasObtained = data.subjects.some(
    (s) => s.marksObtained !== null && s.marksObtained !== undefined || Boolean(s.attendanceFlag && s.attendanceFlag !== "present"),
  );
  const hasGrade = data.subjects.some((s) => Boolean(s.grade?.trim()));
  const hasRemarks = data.subjects.some((s) => Boolean(s.remarks?.trim()));

  const columns: PrintTableColumn<ReportCardSubjectRow>[] = [
    {
      key: "subject",
      header: "Subject",
      render: (row) => <span className="font-semibold text-[#14283F]">{row.subjectName}</span>,
    },
  ];

  if (hasMaxMarks) {
    columns.push({
      key: "maxMarks",
      header: "Max Marks",
      align: "right",
      widthClass: "w-24",
      render: (row) => (row.maxMarks != null ? row.maxMarks : "—"),
    });
  }

  if (hasObtained) {
    columns.push({
      key: "obtained",
      header: "Marks Obtained",
      align: "right",
      widthClass: "w-28",
      render: (row) => {
        if (row.attendanceFlag === "absent") return <span className="text-[#9A3412]">Absent</span>;
        if (row.attendanceFlag === "medical_exempt") {
          return <span className="text-[#64748B]">Med. Exempt</span>;
        }
        return row.marksObtained != null ? (
          <span className="font-semibold text-[#111827]">{row.marksObtained}</span>
        ) : (
          "—"
        );
      },
    });
  }

  if (hasGrade) {
    columns.push({
      key: "grade",
      header: "Grade",
      align: "center",
      widthClass: "w-20",
      render: (row) =>
        row.grade?.trim() ? (
          <span className="inline-flex rounded-md border border-[#DDF0F7] bg-[#EAF4FC] px-2 py-0.5 text-[11px] font-bold text-[#14283F]">
            {row.grade.trim()}
          </span>
        ) : (
          "—"
        ),
    });
  }

  if (hasRemarks) {
    columns.push({
      key: "remarks",
      header: "Remarks",
      render: (row) => <span className="text-[#64748B]">{row.remarks?.trim() || "—"}</span>,
    });
  }

  const overallSummaryItems: MetaFieldItem[] = [
    {
      label: "Total Marks Obtained",
      value:
        data.overall.totalObtained != null && data.overall.totalMax != null
          ? `${data.overall.totalObtained} / ${data.overall.totalMax}`
          : data.overall.totalObtained != null
            ? data.overall.totalObtained
            : null,
      tone: "blue",
    },
    {
      label: "Maximum Marks",
      value:
        data.overall.totalObtained == null && data.overall.totalMax != null
          ? data.overall.totalMax
          : null,
    },
    {
      label: "Overall Percentage",
      value: data.overall.percentage != null ? formatPct(data.overall.percentage) : null,
      tone: "mint",
    },
    {
      label: "Overall Grade",
      value: data.overall.overallGrade,
      tone: "blue",
    },
  ];

  const signatures: DocumentSignature[] = [
    { roleLabel: data.signatures?.classTeacherLabel ?? "Class Teacher" },
    { roleLabel: data.signatures?.parentLabel ?? "Parent / Guardian" },
    { roleLabel: data.signatures?.principalLabel ?? "Principal" },
  ];

  const title = data.documentTitle?.trim() || "ACADEMIC PROGRESS REPORT CARD";
  const subtitleParts = [
    data.examTermName,
    data.academicSession ? `Session ${data.academicSession}` : null,
    data.boardLabel,
  ].filter(Boolean);

  const body = (
    <div className="space-y-4">
      <SchoolLetterhead {...data.institution} />

      <DocumentTitle
        title={title}
        subtitle={subtitleParts.join(" · ")}
        accent="pastel"
        badge={
          resultMeta ? (
            <span
              className={`rounded-md border px-3 py-0.5 text-xs font-semibold ${resultMeta.cls}`}
            >
              Result: {resultMeta.label}
            </span>
          ) : undefined
        }
      />

      <StudentInfoPanel
        title="Learner Profile"
        studentName={data.student.studentName}
        admissionNo={data.student.admissionNo}
        className={data.student.className}
        section={data.student.section}
        rollNo={data.student.rollNo}
        extraItems={extraProfileMeta}
      />

      <DocumentMetaGrid
        title="Overall Academic Summary"
        items={overallSummaryItems}
        columns={3}
        variant="plain"
      />

      <section aria-label="Scholastic performance" className="space-y-2">
        <h3 className="text-xs font-bold tracking-wider text-[#1648C7] uppercase">
          Scholastic Assessment
        </h3>
        <PrintTable
          caption="Scholastic subjects assessment"
          columns={columns}
          rows={data.subjects}
          rowKey={(row, idx) => row.id ?? `${row.subjectName}-${idx}`}
          emptyMessage="No scholastic subject assessment records supplied."
        />
      </section>

      {data.coScholastic && data.coScholastic.length > 0 ? (
        <section aria-label="Co-scholastic development" className="space-y-2">
          <h3 className="text-xs font-bold tracking-wider text-[#1648C7] uppercase">
            Co-Scholastic &amp; Holistic Development
          </h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {data.coScholastic.map((item, idx) => (
              <div
                key={item.id ?? `${item.area}-${idx}`}
                className={`${styles.avoidBreak} rounded-xl border border-[#CBD5E1] bg-[#DDF1E8]/35 p-3`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-semibold text-[#14283F]">{item.area}</p>
                  {item.ratingOrGrade?.trim() ? (
                    <span className="shrink-0 rounded-md border border-[#CBD5E1] bg-[#FFF2CC] px-2 py-0.5 text-[11px] font-bold text-[#14283F]">
                      {item.ratingOrGrade.trim()}
                    </span>
                  ) : null}
                </div>
                {item.observation?.trim() ? (
                  <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                    {item.observation.trim()}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {data.teacherRemarks?.trim() ? (
        <section
          aria-label="Class teacher remarks"
          className={`${styles.avoidBreak} rounded-xl border border-[#ED7775]/30 bg-[#FCE9E8]/40 p-3.5`}
        >
          <p className="text-[11px] font-bold tracking-wider text-[#14283F] uppercase">
            Class Teacher&apos;s Remarks
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#111827]">
            {data.teacherRemarks.trim()}
          </p>
        </section>
      ) : null}

      <SignatureBlock signatures={signatures} />

      <VerificationBlock verification={data.verification} />
    </div>
  );

  if (!standalone) {
    return <div className={className}>{body}</div>;
  }

  return (
    <PrintDocumentShell
      documentLabel={`Report Card · ${data.student.studentName}`}
      helperText="A4 Report Card layout supports multi-page scholastic subject tables."
      className={className}
    >
      {body}
    </PrintDocumentShell>
  );
}
