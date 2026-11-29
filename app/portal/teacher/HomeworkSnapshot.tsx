import { CalendarClock, ClipboardList } from "lucide-react";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { SectionCard } from "@/components/portal/SectionCard";
import { StatusBadge, type StatusBadgeVariant } from "@/components/portal/StatusBadge";
import { formatIstDate, formatIstDateTime } from "@/lib/portal/format";
import type {
  AcademicSubjectItem,
  TeacherAssignedSection,
  TeacherHomeworkItem,
} from "./types";

export interface HomeworkSnapshotProps {
  items: readonly TeacherHomeworkItem[];
  unavailableReason: string | null;
  awaitingGradingCount: number;
  assignedSections: readonly TeacherAssignedSection[];
  subjectsById: Record<string, AcademicSubjectItem>;
}

const HOMEWORK_STATUS_VARIANT: Record<TeacherHomeworkItem["status"], StatusBadgeVariant> = {
  published: "info",
  draft: "warning",
  closed: "neutral",
  archived: "neutral",
};

const HOMEWORK_STATUS_LABEL: Record<TeacherHomeworkItem["status"], string> = {
  published: "Published",
  draft: "Draft",
  closed: "Closed",
  archived: "Archived",
};

export function HomeworkSnapshot({
  items,
  unavailableReason,
  awaitingGradingCount,
  assignedSections,
  subjectsById,
}: HomeworkSnapshotProps) {
  const sectionLabels = new Map(assignedSections.map((s) => [s.section_id, s.label]));
  const visibleItems = items.slice(0, 6);

  return (
    <SectionCard
      id="homework"
      title="Homework & Classroom Snapshot"
      description="Assignments scoped to your assigned sections"
      action={
        <StatusBadge variant={awaitingGradingCount > 0 ? "warning" : "success"}>
          {awaitingGradingCount} awaiting review
        </StatusBadge>
      }
      empty={{
        isEmpty: Boolean(unavailableReason) || visibleItems.length === 0,
        content: unavailableReason ? (
          <PortalEmptyState
            icon={<ClipboardList className="h-5 w-5 text-[#F59A3A]" />}
            title="Homework snapshot unavailable"
            message={unavailableReason}
          />
        ) : (
          <PortalEmptyState
            icon={<ClipboardList className="h-5 w-5 text-[#2563D9]" />}
            title="No homework assignments available"
            message="Assignments published for your assigned sections will appear here."
          />
        ),
      }}
      footer={
        items.length > visibleItems.length ? (
          <span>Showing {visibleItems.length} of {items.length} recent assignments</span>
        ) : undefined
      }
      className="rounded-[18px] border-[#E4E8F1]"
    >
      <div className="space-y-2.5">
        {visibleItems.map((hw) => {
          const sectionLabel = sectionLabels.get(hw.section_id);
          const subjectName = subjectsById[hw.subject_id]?.name;

          return (
            <article
              key={hw.id}
              className="rounded-[14px] border border-[#E4E8F1] bg-white p-3.5 transition hover:border-[#D8E3FB]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-sans text-sm font-semibold text-[#17243D]">
                    {hw.localized_title || hw.title}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                    {subjectName ? (
                      <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 font-medium text-[#1648C7]">
                        {subjectName}
                      </span>
                    ) : null}
                    {sectionLabel ? (
                      <span className="font-medium text-[#17243D]">{sectionLabel}</span>
                    ) : null}
                    {typeof hw.max_marks === "number" ? (
                      <span className="tabular-nums">Max {hw.max_marks} marks</span>
                    ) : null}
                  </div>
                </div>

                <StatusBadge variant={HOMEWORK_STATUS_VARIANT[hw.status]}>
                  {HOMEWORK_STATUS_LABEL[hw.status]}
                </StatusBadge>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs text-[#64748B]">
                <span>Assigned {formatIstDate(hw.assigned_on)}</span>
                <span className="inline-flex items-center gap-1 font-medium text-[#17243D]">
                  <CalendarClock className="h-3.5 w-3.5 text-[#2563D9]" aria-hidden="true" />
                  <span>Due {formatIstDateTime(hw.due_at)}</span>
                </span>
              </div>
            </article>
          );
        })}
      </div>
    </SectionCard>
  );
}
