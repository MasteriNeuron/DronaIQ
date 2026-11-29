import { CalendarClock, ClipboardList, GraduationCap } from "lucide-react";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { SectionCard } from "@/components/portal/SectionCard";
import { StatusBadge, type StatusBadgeVariant } from "@/components/portal/StatusBadge";
import { formatIstDate, formatIstDateTime } from "@/lib/portal/format";
import type { ExamTermItem } from "@/lib/portal/types";
import type { ParentHomeworkItem } from "./types";

export interface HomeworkAndExamsSectionProps {
  childName: string;
  pendingHomeworkCount: number;
  childHomework: readonly ParentHomeworkItem[];
  homeworkUnavailableReason: string | null;
  examTerms: readonly ExamTermItem[];
}

const TERM_BADGE: Record<ExamTermItem["status"], { label: string; variant: StatusBadgeVariant }> = {
  scheduled: { label: "Upcoming", variant: "info" },
  marks_entry: { label: "In assessment", variant: "info" },
  moderated: { label: "Evaluating", variant: "info" },
  published: { label: "Published", variant: "success" },
  locked: { label: "Completed", variant: "neutral" },
  draft: { label: "Draft", variant: "neutral" },
};

export function HomeworkAndExamsSection({
  childName,
  pendingHomeworkCount,
  childHomework,
  homeworkUnavailableReason,
  examTerms,
}: HomeworkAndExamsSectionProps) {
  const visibleHomework = childHomework.slice(0, 5);
  const visibleTerms = examTerms.filter((t) => t.status !== "draft").slice(0, 5);

  return (
    <div id="homework-exams" className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Child's Homework */}
      <SectionCard
        title="Homework Assignments"
        description={`Active assignments for ${childName}'s section`}
        action={
          <StatusBadge variant={pendingHomeworkCount > 0 ? "warning" : "success"}>
            {pendingHomeworkCount} pending
          </StatusBadge>
        }
        empty={{
          isEmpty: Boolean(homeworkUnavailableReason) || visibleHomework.length === 0,
          content: homeworkUnavailableReason ? (
            <PortalEmptyState
              icon={<ClipboardList className="h-5 w-5 text-[#F59A3A]" />}
              title="Homework list unavailable"
              message={homeworkUnavailableReason}
            />
          ) : (
            <PortalEmptyState
              icon={<ClipboardList className="h-5 w-5 text-[#2563D9]" />}
              title="No active homework assignments"
              message={`Published homework assignments for ${childName} will appear here.`}
            />
          ),
        }}
        className="rounded-[20px] border-[#E4E8F1]"
      >
        <div className="space-y-2.5">
          {visibleHomework.map((hw) => (
            <article
              key={hw.id}
              className="rounded-[14px] border border-[#E4E8F1] bg-[#F5F6FA]/55 p-3.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-sans text-sm font-semibold text-[#17243D]">
                    {hw.localized_title || hw.title}
                  </h3>
                  <p className="mt-1 text-xs text-[#64748B]">
                    Assigned {formatIstDate(hw.assigned_on)}
                    {typeof hw.max_marks === "number" ? ` · Max ${hw.max_marks} marks` : ""}
                  </p>
                </div>
                <StatusBadge variant={hw.status === "published" ? "info" : "neutral"} showDot={false}>
                  {hw.status === "published" ? "Active" : "Closed"}
                </StatusBadge>
              </div>
              <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-[#1648C7]">
                <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Due {formatIstDateTime(hw.due_at)}</span>
              </div>
            </article>
          ))}
        </div>
      </SectionCard>

      {/* Examinations Schedule */}
      <SectionCard
        title="Upcoming & Recent Examinations"
        description="School examination terms and schedule dates (IST)"
        empty={{
          isEmpty: visibleTerms.length === 0,
          content: (
            <PortalEmptyState
              icon={<GraduationCap className="h-5 w-5 text-[#2563D9]" />}
              title="No examination terms scheduled"
              message="Examination terms will appear once published by the school."
            />
          ),
        }}
        className="rounded-[20px] border-[#E4E8F1]"
      >
        <ul className="space-y-2.5">
          {visibleTerms.map((term) => {
            const meta = TERM_BADGE[term.status];
            return (
              <li
                key={term.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#E4E8F1] bg-[#F5F6FA]/55 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="font-sans text-sm font-semibold text-[#17243D]">{term.name}</p>
                  <p className="mt-0.5 text-xs text-[#64748B]">
                    {term.starts_on
                      ? `${formatIstDate(term.starts_on)}${
                          term.ends_on ? ` – ${formatIstDate(term.ends_on)}` : ""
                        }`
                      : "Exam dates to be announced"}
                  </p>
                </div>
                <StatusBadge variant={meta.variant} showDot={false}>
                  {meta.label}
                </StatusBadge>
              </li>
            );
          })}
        </ul>
      </SectionCard>
    </div>
  );
}
