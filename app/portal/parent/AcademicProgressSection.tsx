import Link from "next/link";
import { Award, GraduationCap, Printer } from "lucide-react";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { SectionCard } from "@/components/portal/SectionCard";
import { StatusBadge } from "@/components/portal/StatusBadge";
import { formatIstDate, formatPct } from "@/lib/portal/format";
import type { ExamTermItem } from "@/lib/portal/types";
import type {
  ParentChildLatestReportCard,
  ParentReportCardItem,
} from "./types";

export interface AcademicProgressSectionProps {
  childName: string;
  latestReportCard: ParentChildLatestReportCard | null;
  reportCards: readonly ParentReportCardItem[];
  examTerms: readonly ExamTermItem[];
}

export function AcademicProgressSection({
  childName,
  latestReportCard,
  reportCards,
  examTerms,
}: AcademicProgressSectionProps) {
  const termById = new Map(examTerms.map((t) => [t.id, t.name]));

  const records: Array<{
    id: string;
    termName: string;
    overall_pct: number | null;
    overall_grade: string | null;
    result_status: string | null;
    published_at: string | null;
    verification_code: string | null;
  }> = [];

  if (reportCards.length > 0) {
    for (const rc of reportCards) {
      records.push({
        id: rc.id,
        termName: termById.get(rc.exam_term_id) ?? "Published Examination",
        overall_pct: rc.overall_pct,
        overall_grade: rc.overall_grade,
        result_status: rc.result_status,
        published_at: rc.published_at,
        verification_code: rc.verification_code,
      });
    }
  } else if (latestReportCard) {
    records.push({
      id: latestReportCard.id,
      termName: termById.get(latestReportCard.exam_term_id) ?? "Latest Published Term",
      overall_pct: latestReportCard.overall_pct,
      overall_grade: latestReportCard.overall_grade,
      result_status: latestReportCard.result_status,
      published_at: latestReportCard.published_at,
      verification_code: null,
    });
  }

  return (
    <SectionCard
      id="academics"
      title="Academic Progress & Published Report Cards"
      description={`Official published report cards for ${childName}`}
      action={
        records.length > 0 ? (
          <span className="inline-flex items-center rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-xs font-semibold text-[#1648C7] tabular-nums">
            {records.length} published
          </span>
        ) : undefined
      }
      empty={{
        isEmpty: records.length === 0,
        content: (
          <PortalEmptyState
            icon={<GraduationCap className="h-5 w-5 text-[#2563D9]" />}
            title="No published report cards yet"
            message={`Published report cards for ${childName} will appear here once released by the school.`}
          />
        ),
      }}
      className="rounded-[20px] border-[#E4E8F1]"
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {records.map((rc) => (
          <article
            key={rc.id}
            className="flex flex-col justify-between rounded-[16px] border border-[#E4E8F1] bg-[#F5F6FA]/60 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#1648C7]">
                  <Award className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-sans text-sm font-semibold text-[#17243D]">
                    {rc.termName}
                  </h3>
                  {rc.published_at ? (
                    <p className="text-xs text-[#64748B]">
                      Published {formatIstDate(rc.published_at)}
                    </p>
                  ) : null}
                </div>
              </div>

              {rc.result_status ? (
                <StatusBadge
                  variant={
                    rc.result_status === "compartment"
                      ? "warning"
                      : rc.result_status === "detained"
                        ? "danger"
                        : "success"
                  }
                >
                  {rc.result_status}
                </StatusBadge>
              ) : null}
            </div>

            <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2 border-t border-[#E4E8F1] pt-3">
              <div className="flex items-baseline gap-2.5">
                <span className="font-sans text-2xl font-bold text-[#17243D] tabular-nums">
                  {rc.overall_pct !== null ? formatPct(rc.overall_pct) : "—"}
                </span>
                {rc.overall_grade ? (
                  <StatusBadge variant="info" showDot={false}>
                    Grade {rc.overall_grade}
                  </StatusBadge>
                ) : null}
              </div>

              {rc.verification_code ? (
                <span className="font-mono text-[11px] text-[#64748B]">
                  Ref {rc.verification_code}
                </span>
              ) : null}
            </div>
            <Link href={`/portal/print/report-card/${rc.id}`} target="_blank" className="mt-3 inline-flex items-center gap-1.5 self-start text-xs font-semibold text-[#1648C7] hover:underline">
              <Printer className="h-3.5 w-3.5" aria-hidden="true" /> Print report card
            </Link>
          </article>
        ))}
      </div>
    </SectionCard>
  );
}
