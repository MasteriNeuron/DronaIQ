import { AlertCircle, BookOpen, CheckCircle2, GraduationCap } from "lucide-react";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { SectionCard } from "@/components/portal/SectionCard";
import { StatusBadge } from "@/components/portal/StatusBadge";
import type { TeacherAssignedSection, UnmarkedTeacherSection } from "./types";

export interface AssignedSectionsProps {
  sections: readonly TeacherAssignedSection[];
  unmarkedSections: readonly UnmarkedTeacherSection[];
}

export function AssignedSections({
  sections,
  unmarkedSections,
}: AssignedSectionsProps) {
  const unmarkedIds = new Set(unmarkedSections.map((s) => s.section_id));

  return (
    <SectionCard
      id="sections"
      title="Assigned Classes & Sections"
      description="Your active academic-session teaching allocations"
      action={
        sections.length > 0 ? (
          <span className="inline-flex items-center rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-xs font-semibold text-[#1648C7] tabular-nums">
            {sections.length} {sections.length === 1 ? "section" : "sections"}
          </span>
        ) : undefined
      }
      empty={{
        isEmpty: sections.length === 0,
        content: (
          <PortalEmptyState
            icon={<GraduationCap className="h-5 w-5 text-[#2563D9]" />}
            title="No sections assigned"
            message="No class or subject teaching assignments are active for your profile in the current session."
          />
        ),
      }}
      className="rounded-[18px] border-[#E4E8F1]"
    >
      {unmarkedSections.length > 0 ? (
        <div
          role="status"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-[#F59A3A]/40 bg-[#FFF3E8] px-3.5 py-2.5 text-xs text-[#92600A]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59A3A]" aria-hidden="true" />
          <div>
            <p className="font-semibold text-[#17243D]">
              Daily attendance roll-call pending ({unmarkedSections.length})
            </p>
            <p className="mt-0.5 text-[#64748B]">
              Pending for:{" "}
              {unmarkedSections.map((s) => s.label).join(", ")}
            </p>
          </div>
        </div>
      ) : null}

      <ul className="space-y-2.5">
        {sections.map((section) => {
          const isUnmarked = unmarkedIds.has(section.section_id);

          return (
            <li
              key={section.section_id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#E4E8F1] bg-white px-3.5 py-3 transition hover:border-[#D8E3FB]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#1648C7]">
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="truncate font-sans text-sm font-semibold text-[#17243D]">
                    {section.label}
                  </p>
                  <p className="text-xs text-[#64748B]">
                    {section.is_class_teacher ? "Class Teacher" : "Subject Teacher"}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {section.is_class_teacher ? (
                  <span className="inline-flex items-center rounded-md border border-[#D8E3FB] bg-[#E7F6FC] px-2 py-0.5 text-[11px] font-semibold text-[#1648C7]">
                    Class Teacher
                  </span>
                ) : (
                  <StatusBadge variant="neutral" showDot={false}>
                    Subject
                  </StatusBadge>
                )}

                {isUnmarked ? (
                  <StatusBadge variant="warning">Roll-call open</StatusBadge>
                ) : section.is_class_teacher ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-[#18866B]">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    <span>Marked</span>
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}
